param([string]$TestRoot)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../src/workbook.ps1')
. (Join-Path $PSScriptRoot '../src/state.ps1')
$passed=0
function Check([bool]$Condition,[string]$Name){if(!$Condition){throw ('FAIL: '+$Name)};$script:passed++;Write-Output ('PASS: '+$Name)}
function MustThrow([scriptblock]$Action,[string]$Code){try{&$Action;throw 'DID_NOT_THROW'}catch{Check ($_.Exception.Message -like ('*'+$Code+'*')) $Code}}
if(!$TestRoot){$TestRoot=Join-Path ([IO.Path]::GetTempPath()) ('pg-test-'+[Guid]::NewGuid().ToString('N'))}
[void][IO.Directory]::CreateDirectory($TestRoot)
try{
 $workbook=(Resolve-Path (Join-Path $PSScriptRoot '../templates/SyntheticPermissionGroups.xlsx')).Path
 $q=Read-PGWorkbook $workbook 'Permission Groups';Check ($q.Count -eq 3) 'Three synthetic workbook rows';Check ($q[0].category -eq 'User') 'Username maps to User';Check ($q[1].members.Count -eq 2) 'Repeated tokens deduplicated';Check ($q[0].errors.Count -eq 0) 'Valid workbook accepts eight exact headers'
 MustThrow {Read-PGWorkbook $workbook 'Missing'} 'VISIBLE_SHEET_REQUIRED'
 MustThrow {Read-PGWorkbook ($workbook+'.xls') 'Permission Groups'} 'XLSX_REQUIRED'
 $config=[pscustomobject]@{expectedOrigin='https://dev.invalid';workbookPath=$workbook;sheetName='Permission Groups';mode='Execute';referenceGroupId='1';exclusionReferenceGroupId='2';exclusionReferenceUserIds=@('DEMO_EXCLUDED');devValidated=$true;exclusiveWriter=$true;reportsRoot=$TestRoot;resumeCheckpoint='';priorWorkerStopped=$false}
 $boot=Invoke-PGBootstrap $config;Check ($boot.status -eq 'READY') 'Bootstrap ready';$f=ConvertFrom-PGB64 $boot.frameB64
 Check (Test-Path -LiteralPath $f.lockPath) 'Tenant lock exists'
 Check (Test-Path -LiteralPath (Join-Path $f.runDir 'execution.csv')) 'Execution report exists at bootstrap'
 MustThrow {Invoke-PGBootstrap $config} 'TENANT_LOCK_HELD'
 $tick=@{kind='REQUEST';frame=$f;request=@{tag='metadata';path='$metadata';method='GET';write=$false;body=$null}}
 $control=Invoke-PGTick $boot.frameB64 (ConvertTo-PGB64 $tick);Check ($control.status -eq 'REQUEST') 'Read checkpoint committed before dispatch';$after=ConvertFrom-PGB64 $control.frameB64;$pending=ConvertFrom-PGB64 $control.requestB64
 MustThrow {Invoke-PGTick $boot.frameB64 (ConvertTo-PGB64 $tick)} 'STALE_CHECKPOINT'
 MustThrow {Invoke-PGTick $control.frameB64 (ConvertTo-PGB64 @{kind='RECEIPT';nonce='wrong';response=@{status=200;body=@{validated=$true}}})} 'STALE_RECEIPT'
 $receipt=@{kind='RECEIPT';nonce=$pending.nonce;response=@{status=200;body=@{validated=$true}}}
 $control=Invoke-PGTick $control.frameB64 (ConvertTo-PGB64 $receipt);$f=ConvertFrom-PGB64 $control.frameB64;Check ($f.trace.Count -eq 1 -and !$f.pending) 'Receipt consumed once'
 MustThrow {Invoke-PGTick $control.frameB64 (ConvertTo-PGB64 $receipt)} 'STALE_RECEIPT'
 Set-PG $f 'readbackEvidence' @{version='1.0.1';origin='https://dev.invalid';groupId='2';excludedIds=@('DEMO_EXCLUDED')}
 $f.phase='GROUPS';$f.trace=@();Set-PG $f.queue[0] 'ids' @('DEMO_001','DEMO_002')
 $payload=[pscustomobject]@{__metadata=@{uri='DynamicGroup'};groupName=$f.queue[0].groupName;groupType='permission';dgIncludePools=@();dgExcludePools=@()}
 $tick=@{kind='REQUEST';frame=$f;request=@{tag='create';path='upsert';method='POST';write=$true;body=$payload}}
 $qualified=$f.readbackEvidence;Set-PG $f 'readbackEvidence' $null
 MustThrow {Invoke-PGTick $control.frameB64 (ConvertTo-PGB64 $tick)} 'EXCLUSION_CONTROL_REQUIRED'
 Set-PG $f 'readbackEvidence' $qualified
 $control=Invoke-PGTick $control.frameB64 (ConvertTo-PGB64 $tick);$f=ConvertFrom-PGB64 $control.frameB64
 Check (Test-Path -LiteralPath (Join-Path $f.runDir '0.intent.json')) 'Durable intent precedes POST';Check ($f.queue[0].intent) 'Checkpoint marks unresolved intent'
 $oldFrame=$control.frameB64;$checkpoint=Join-Path $f.runDir 'checkpoint.json'
 $config.resumeCheckpoint=$checkpoint;MustThrow {Invoke-PGBootstrap $config} 'STOP_OLD_PAD'
 $config.priorWorkerStopped=$true;$resumed=Invoke-PGBootstrap $config;$r=ConvertFrom-PGB64 $resumed.frameB64
 Check ($r.queue[0].intent -and $r.queue[0].ids.Count -eq 2 -and !$r.pending -and !$r.trace.Count) 'Resume restores frozen IDs and discards pending dispatch'
 Check (!$r.readbackEvidence -and $r.phase -eq 'PREFLIGHT') 'Resume discards exclusion qualification and requires fresh preflight'
 Check ($r.config.exclusionReferenceGroupId -eq '2' -and $r.config.exclusionReferenceUserIds[0] -eq 'DEMO_EXCLUDED') 'Resume accepts local positive-control configuration without changing intent'
 MustThrow {Invoke-PGTick $oldFrame (ConvertTo-PGB64 @{kind='RECEIPT';nonce=$f.pending.nonce;response=@{status=200}})} 'WORKER_FENCED'
 # Model crash between the durable intent and checkpoint save: drop intent flag/IDs from checkpoint only.
 $r.queue[0].PSObject.Properties.Remove('intent');$r.queue[0].PSObject.Properties.Remove('ids');Write-PGJson $checkpoint $r
 $resumed=Invoke-PGBootstrap $config;$r=ConvertFrom-PGB64 $resumed.frameB64
 Check ($r.queue[0].intent -and $r.queue[0].ids.Count -eq 2) 'Intent survives crash before checkpoint save'
 $r.queue[0].groupName='=SYNTHETIC()';$tick=@{kind='OUTCOME';frame=$r;outcome=@{status='WRITE_UNCONFIRMED';code='<script>synthetic</script>';halt=$true}}
 $control=Invoke-PGTick $resumed.frameB64 (ConvertTo-PGB64 $tick);$r=ConvertFrom-PGB64 $control.frameB64
 Check ($control.status -eq 'HALTED' -and (Test-Path -LiteralPath $r.lockPath)) 'Uncertain write keeps tenant reservation'
 $csv=Get-Content -LiteralPath (Join-Path $r.runDir 'failures.csv') -Raw;Check ($csv.Contains("'=SYNTHETIC()")) 'CSV formula injection escaped'
 $html=Get-Content -LiteralPath (Join-Path $r.runDir 'execution.html') -Raw;Check (!$html.Contains('<script>') -and $html.Contains('&lt;script&gt;')) 'HTML report escapes markup'
 $json=Get-Content -LiteralPath (Join-Path $r.runDir 'execution.json') -Raw|ConvertFrom-Json;Check ($json.results.Count -eq 1) 'Failure appears in JSON report'
 Check ((Get-Content -LiteralPath (Join-Path $r.runDir 'journal.jsonl')).Count -ge 5) 'Audit journal records progress'
 Check ((ConvertFrom-PGB64 (ConvertTo-PGB64 @{text='Synthetïç 用户'})).text -ceq 'Synthetïç 用户') 'UTF8 Base64 roundtrip'
 Write-Output ('TOTAL_PASS='+$passed)
}finally{if(Test-Path -LiteralPath $TestRoot){Remove-Item -LiteralPath $TestRoot -Recurse -Force}}
