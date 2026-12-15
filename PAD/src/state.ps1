# Durable state and reporting. All data remains in the configured local private run directory.
$ErrorActionPreference='Stop'
function ConvertTo-PGB64($Value){return [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Value -Depth 100 -Compress)))}
function ConvertFrom-PGB64([string]$Value){return ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Value))|ConvertFrom-Json)}
function ConvertTo-PGUtc($Value){if($Value -is [DateTime]){return $Value.ToUniversalTime()};if($Value -is [DateTimeOffset]){return $Value.UtcDateTime};return [DateTimeOffset]::Parse([string]$Value,[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::AssumeUniversal).UtcDateTime}
function Set-PG($Object,[string]$Name,$Value){if($Object -is [Collections.IDictionary]){$Object[$Name]=$Value}else{$Object|Add-Member -NotePropertyName $Name -NotePropertyValue $Value -Force}}
function Write-PGAtomic([string]$Path,[string]$Text){
 $temp=$Path+'.'+[Guid]::NewGuid().ToString('N')+'.tmp';$stream=$null
 try{$bytes=[Text.Encoding]::UTF8.GetBytes($Text);$stream=New-Object IO.FileStream($temp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None,4096,[IO.FileOptions]::WriteThrough);$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true);$stream.Dispose();$stream=$null
  if([IO.File]::Exists($Path)){[IO.File]::Replace($temp,$Path,[System.Management.Automation.Language.NullString]::Value)}else{[IO.File]::Move($temp,$Path)}
 }finally{if($stream){$stream.Dispose()};if([IO.File]::Exists($temp)){[IO.File]::Delete($temp)}}
}
function Write-PGJson($Path,$Value){Write-PGAtomic $Path (ConvertTo-Json -InputObject $Value -Depth 100 -Compress)}
function Get-PGHash([string]$Text){$sha=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}}
function Add-PGJournal($Frame,$Event){
 $Event.at=[DateTime]::UtcNow.ToString('o');$bytes=[Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Event -Depth 30 -Compress)+[Environment]::NewLine)
 $s=New-Object IO.FileStream((Join-Path $Frame.runDir 'journal.jsonl'),[IO.FileMode]::Append,[IO.FileAccess]::Write,[IO.FileShare]::Read,4096,[IO.FileOptions]::WriteThrough)
 try{$s.Write($bytes,0,$bytes.Length);$s.Flush($true)}finally{$s.Dispose()}
}
function Save-PG($Frame){Set-PG $Frame 'revision' ($Frame.revision+1);Write-PGJson (Join-Path $Frame.runDir 'checkpoint.json') $Frame}
function Assert-PGOwner($Frame){
 $owner=Get-Content -LiteralPath $Frame.lockPath -Raw -Encoding UTF8|ConvertFrom-Json
 if($owner.runId -ne $Frame.runId -or $owner.worker -ne $Frame.worker){throw 'WORKER_FENCED'}
}
function Enter-PGLock($Frame,[bool]$Resume,[bool]$PriorStopped){
 $guard=[IO.File]::Open($Frame.lockPath+'.guard',[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
 try{
  if(Test-Path -LiteralPath $Frame.lockPath){$owner=Get-Content -LiteralPath $Frame.lockPath -Raw -Encoding UTF8|ConvertFrom-Json;if(!$Resume -or !$PriorStopped -or $owner.runId -ne $Frame.runId){throw 'TENANT_LOCK_HELD_RESUME_OR_RECONCILE_EXISTING_RUN'}}
  Write-PGJson $Frame.lockPath @{runId=$Frame.runId;worker=$Frame.worker;checkpoint=(Join-Path $Frame.runDir 'checkpoint.json')}
 }finally{$guard.Dispose()}
}
function Exit-PGLock($Frame){Assert-PGOwner $Frame;[IO.File]::Delete($Frame.lockPath)}
function Protect-PGCsv([string]$Value){if($Value -match '^[\s]*[=+@-]' -or $Value -match '^[\t\r\n]'){return "'"+$Value};return $Value}
function Write-PGReports($Frame){
 $rows=@(foreach($r in $Frame.results){[pscustomobject][ordered]@{utc=$r.utc;runId=$Frame.runId;row=$r.row;groupName=(Protect-PGCsv $r.groupName);usage=(Protect-PGCsv $r.usage);status=$r.status;code=(Protect-PGCsv $r.code);groupId=$r.groupId;memberCount=$r.memberCount;elapsedMs=$r.elapsedMs}})
 $headers='"utc","runId","row","groupName","usage","status","code","groupId","memberCount","elapsedMs"'
 $csv=if($rows.Count){($rows|ConvertTo-Csv -NoTypeInformation) -join [Environment]::NewLine}else{$headers}
 Write-PGAtomic (Join-Path $Frame.runDir 'execution.csv') ($csv+[Environment]::NewLine)
 $bad=@($rows|Where-Object{$_.status -notin @('PLANNED','EXISTS_VERIFIED','CREATED_VERIFIED','RECONCILED_VERIFIED')})
 $csv=if($bad.Count){($bad|ConvertTo-Csv -NoTypeInformation) -join [Environment]::NewLine}else{$headers}
 Write-PGAtomic (Join-Path $Frame.runDir 'failures.csv') ($csv+[Environment]::NewLine)
 Write-PGJson (Join-Path $Frame.runDir 'execution.json') @{version=$Frame.version;runId=$Frame.runId;mode=$Frame.config.mode;phase=$Frame.phase;workbookSha256=$Frame.workbookSha256;startedUtc=$Frame.startedUtc;updatedUtc=[DateTime]::UtcNow.ToString('o');diagnostics=$Frame.diagnostics;results=@($Frame.results)}
 $html='<html><head><meta charset="utf-8"><title>Permission Group execution</title></head><body><h1>Permission Group execution</h1><p>Phase: '+[Net.WebUtility]::HtmlEncode([string]$Frame.phase)+'</p>'
 $html+=($rows|ConvertTo-Html -Fragment|Out-String);$html+='</body></html>'
 Write-PGAtomic (Join-Path $Frame.runDir 'execution.html') $html
}
function Invoke-PGBootstrap($Config){
 if($Config.mode -notin @('Plan','Execute')){throw 'MODE_REQUIRED'}
 $origin=[Uri]$Config.expectedOrigin;if($origin.Scheme -ne 'https' -or $origin.GetLeftPart([UriPartial]::Authority) -cne $Config.expectedOrigin -or $origin.UserInfo){throw 'EXACT_HTTPS_ORIGIN_REQUIRED'}
 if(!$Config.workbookPath){Add-Type -AssemblyName System.Windows.Forms;$picker=New-Object Windows.Forms.OpenFileDialog;$picker.Filter='Excel workbook (*.xlsx)|*.xlsx';try{if($picker.ShowDialog() -ne 'OK'){return @{status='CANCELLED'}};$Config.workbookPath=$picker.FileName}finally{$picker.Dispose()}}
 if(!$Config.sheetName){throw 'SHEET_NAME_REQUIRED'}
 if(!$Config.reportsRoot -or ![IO.Path]::IsPathRooted($Config.reportsRoot)){throw 'ABSOLUTE_PRIVATE_REPORTS_ROOT_REQUIRED'}
 [void][IO.Directory]::CreateDirectory($Config.reportsRoot)
 $hash=(Get-FileHash -LiteralPath $Config.workbookPath -Algorithm SHA256).Hash.ToLowerInvariant()
 $queue=Read-PGWorkbook $Config.workbookPath $Config.sheetName
 if((Get-FileHash -LiteralPath $Config.workbookPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $hash){throw 'WORKBOOK_CHANGED_DURING_READ'}
 $resume=!!$Config.resumeCheckpoint
 if($resume){
  if(!$Config.priorWorkerStopped){throw 'STOP_OLD_PAD_AND_ALL_PENDING_NETWORK_BEFORE_RESUME'}
  $f=Get-Content -LiteralPath $Config.resumeCheckpoint -Raw -Encoding UTF8|ConvertFrom-Json
  if($f.version -ne '1.0.0' -or $f.workbookSha256 -ne $hash -or $f.config.expectedOrigin -cne $Config.expectedOrigin -or $f.config.mode -ne $Config.mode -or $f.config.sheetName -cne $Config.sheetName){throw 'RESUME_CONTEXT_MISMATCH'}
  if($f.phase -eq 'COMPLETE'){throw 'RUN_ALREADY_COMPLETE'}
  if([IO.Path]::GetFullPath($Config.resumeCheckpoint) -ne (Join-Path $f.runDir 'checkpoint.json')){throw 'CHECKPOINT_PATH_MISMATCH'}
  # Requalify exclusion visibility on every resume, including baseline checkpoints.
  Set-PG $f 'readbackEvidence' $null
  Set-PG $f.config 'exclusionReferenceGroupId' $Config.exclusionReferenceGroupId
  Set-PG $f.config 'exclusionReferenceUserIds' @($Config.exclusionReferenceUserIds)
  $f.worker=[Guid]::NewGuid().ToString('N');$f.trace=@();$f.pending=$null;$f.phase='PREFLIGHT';$f.userCache=[pscustomobject]@{}
  foreach($file in Get-ChildItem -LiteralPath $f.runDir -Filter '*.intent.json'){
   $i=Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8|ConvertFrom-Json
   if($i.workbookSha256 -ne $hash -or $i.index -lt 0 -or $i.index -ge $f.queue.Count -or $f.queue[$i.index].groupName -cne $i.groupName -or $i.payloadHash -ne (Get-PGHash (ConvertTo-Json -InputObject $i.payload -Depth 100 -Compress))){throw 'INTENT_CONTEXT_MISMATCH'}
   Set-PG $f.queue[$i.index] 'intent' $true;Set-PG $f.queue[$i.index] 'ids' @($i.ids);Set-PG $f.queue[$i.index] 'payload' $i.payload
  }
 }else{
  $run=[Guid]::NewGuid().ToString('N');$dir=Join-Path $Config.reportsRoot $run;[void][IO.Directory]::CreateDirectory($dir)
  $f=@{version='1.0.0';runId=$run;worker=[Guid]::NewGuid().ToString('N');runDir=$dir;lockPath=(Join-Path $Config.reportsRoot ((Get-PGHash $Config.expectedOrigin)+'.active.json'));revision=0;config=$Config;workbookSha256=$hash;queue=@($queue);cursor=0;phase='PREFLIGHT';trace=@();pending=$null;results=@();userCache=@{};startedUtc=[DateTime]::UtcNow.ToString('o')}
 }
 Enter-PGLock $f $resume ([bool]$Config.priorWorkerStopped)
 Save-PG $f;Write-PGReports $f;Add-PGJournal $f @{event=if($resume){'RESUME_READ_ONLY_RECONCILIATION'}else{'START'}}
 return @{status='READY';frameB64=(ConvertTo-PGB64 $f);origin=$f.config.expectedOrigin;runDir=$f.runDir}
}
function Write-PGBootFailure($Config,[string]$Code){
 if(!$Config.reportsRoot -or ![IO.Path]::IsPathRooted($Config.reportsRoot)){return ''}
 $id='startup-'+[Guid]::NewGuid().ToString('N');$dir=Join-Path $Config.reportsRoot $id;[void][IO.Directory]::CreateDirectory($dir)
 $f=@{version='1.0.0';runId=$id;runDir=$dir;config=$Config;phase='BLOCKED';workbookSha256='';startedUtc=[DateTime]::UtcNow.ToString('o');results=@(@{utc=[DateTime]::UtcNow.ToString('o');row=0;groupName='';usage='';status='STARTUP_FAILED';code=$Code;groupId='';memberCount=0;elapsedMs=0})}
 Write-PGReports $f;return $dir
}
function Assert-PGExclusionEvidence($Frame){
 $e=$Frame.readbackEvidence;$expected=@($Frame.config.exclusionReferenceUserIds)
 if($Frame.config.exclusionReferenceGroupId -notmatch '^\d+$' -or $Frame.config.exclusionReferenceGroupId -ceq $Frame.config.referenceGroupId -or !$e -or $e.version -cne '1.0.1' -or $e.origin -cne $Frame.config.expectedOrigin -or $e.groupId -cne $Frame.config.exclusionReferenceGroupId -or !$expected.Count -or @($expected|Where-Object{$_ -isnot [string] -or !$_}).Count){throw 'EXCLUSION_CONTROL_REQUIRED'}
 $actual=@($e.excludedIds)
 if(@($actual|Where-Object{$_ -isnot [string] -or !$_}).Count -or $actual.Count -ne $expected.Count -or @($actual|Sort-Object -Unique -CaseSensitive).Count -ne $actual.Count -or @($expected|Sort-Object -Unique -CaseSensitive).Count -ne $expected.Count){throw 'EXCLUSION_CONTROL_REQUIRED'}
 if(@(Compare-Object -ReferenceObject $expected -DifferenceObject $actual -CaseSensitive).Count){throw 'EXCLUSION_CONTROL_REQUIRED'}
}
function Invoke-PGTick([string]$FrameB64,[string]$TickB64){
 $old=ConvertFrom-PGB64 $FrameB64;$tick=ConvertFrom-PGB64 $TickB64
 $guard=[IO.File]::Open((Join-Path $old.runDir 'checkpoint.guard'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
 try{
  $disk=Get-Content -LiteralPath (Join-Path $old.runDir 'checkpoint.json') -Raw -Encoding UTF8|ConvertFrom-Json
  Assert-PGOwner $old
  if($disk.revision -ne $old.revision -or $disk.worker -ne $old.worker){throw 'STALE_CHECKPOINT'}
  if($tick.kind -eq 'RECEIPT'){
   $f=$disk
   if(!$f.pending -or $tick.nonce -ne $f.pending.nonce){throw 'STALE_RECEIPT'}
   $r=$f.pending;$trace=@{tag=$r.request.tag;write=$r.request.write;response=$tick.response};$f.trace+=@($trace);$f.pending=$null
   Add-PGJournal $f @{event='RECEIPT';tag=$r.request.tag;write=$r.request.write;status=$tick.response.status;code=$tick.response.code}
  }else{
   $f=$tick.frame
   if(!$f -or $f.runId -ne $disk.runId -or $f.worker -ne $disk.worker -or $f.revision -ne $disk.revision -or $disk.pending){throw 'INVALID_ENGINE_FRAME'}
   switch($tick.kind){
    'REQUEST'{
     $r=$tick.request;$nonce=[Guid]::NewGuid().ToString('N')
     if($r.write){
      Assert-PGExclusionEvidence $f
      if($f.config.mode -ne 'Execute' -or !$f.config.devValidated -or !$f.config.exclusiveWriter -or $r.method -ne 'POST' -or $r.path -ne 'upsert' -or $r.body.groupID){throw 'DURABLE_WRITE_GUARD'}
      $g=$f.queue[$f.cursor];if(!$g.ids -or $g.errors.Count){throw 'INVALID_WRITE_GROUP'}
      $intentPath=Join-Path $f.runDir ($f.cursor.ToString()+'.intent.json');if(Test-Path -LiteralPath $intentPath){throw 'INTENT_EXISTS_NEVER_RESEND'}
      $intent=@{workbookSha256=$f.workbookSha256;index=$f.cursor;groupName=$g.groupName;ids=@($g.ids);payload=$r.body;payloadHash=(Get-PGHash (ConvertTo-Json -InputObject $r.body -Depth 100 -Compress));nonce=$nonce;utc=[DateTime]::UtcNow.ToString('o')}
      Write-PGJson $intentPath $intent;Set-PG $g 'intent' $true
      Add-PGJournal $f @{event='SAVE_INTENT';index=$f.cursor;nonce=$nonce;payloadHash=$intent.payloadHash}
     }
     $f.pending=@{nonce=$nonce;request=$r}
    }
    'OUTCOME'{
     $g=if($f.cursor -lt $f.queue.Count){$f.queue[$f.cursor]}else{$null};$out=$tick.outcome
     $record=@{utc=[DateTime]::UtcNow.ToString('o');row=if($g){$g.row}else{0};groupName=if($g){$g.groupName}else{''};usage=if($g){$g.usage}else{''};status=$out.status;code=$out.code;groupId=$out.groupId;memberCount=if($g -and $g.ids){@($g.ids).Count}else{0};elapsedMs=([DateTime]::UtcNow-(ConvertTo-PGUtc $f.startedUtc)).TotalMilliseconds}
     $f.results+=@($record);Add-PGJournal $f @{event='OUTCOME';row=$record.row;status=$out.status;code=$out.code}
     if($out.halt){$f.phase='HALTED'}else{$f.cursor++;$f.trace=@()}
    }
    'STATE'{}
    'COMPLETE'{$f.phase='COMPLETE'}
    default{throw 'UNKNOWN_TICK'}
   }
  }
  Save-PG $f;if($tick.kind -in @('STATE','OUTCOME','COMPLETE')){Write-PGReports $f}
  if($f.phase -eq 'COMPLETE'){Exit-PGLock $f;return @{status='COMPLETE';hasFailures=(@($f.results|Where-Object{$_.status -notin @('PLANNED','EXISTS_VERIFIED','CREATED_VERIFIED','RECONCILED_VERIFIED')}).Count -gt 0);runDir=$f.runDir;frameB64=(ConvertTo-PGB64 $f)}}
  if($f.phase -eq 'HALTED'){
   if(-not (@($f.queue|Where-Object{$_.intent}).Count)){Exit-PGLock $f}
   return @{status='HALTED';runDir=$f.runDir;frameB64=(ConvertTo-PGB64 $f)}
  }
  if($f.pending){return @{status='REQUEST';runDir=$f.runDir;frameB64=(ConvertTo-PGB64 $f);requestB64=(ConvertTo-PGB64 $f.pending)}}
  return @{status='CONTINUE';runDir=$f.runDir;frameB64=(ConvertTo-PGB64 $f)}
 }finally{$guard.Dispose()}
}
