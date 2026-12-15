# Windows PowerShell 5.1 compatible. XLSX XML only; no Excel COM, macros or formulas executed.
$ErrorActionPreference='Stop'
function Read-PGXml($Zip,[string]$Part) {
 $entry=$Zip.GetEntry($Part);if(!$entry){throw 'WORKBOOK_PART_MISSING'}
 $stream=$entry.Open();$reader=$null
 try{$settings=New-Object Xml.XmlReaderSettings;$settings.DtdProcessing=[Xml.DtdProcessing]::Prohibit;$settings.XmlResolver=$null;$reader=[Xml.XmlReader]::Create($stream,$settings);$doc=New-Object Xml.XmlDocument;$doc.XmlResolver=$null;$doc.Load($reader);return ,$doc}finally{if($reader){$reader.Dispose()};$stream.Dispose()}
}
function Get-PGText($Node){return (@($Node.SelectNodes(".//*[local-name()='t' and not(ancestor::*[local-name()='rPh'])]"))|ForEach-Object{$_.InnerText}) -join ''}
function Read-PGWorkbook([string]$Path,[string]$SheetName){
 if([IO.Path]::GetExtension($Path) -ne '.xlsx'){throw 'XLSX_REQUIRED'}
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zip=[IO.Compression.ZipFile]::OpenRead($Path)
 try{
  if(($zip.Entries|Measure-Object Length -Sum).Sum -gt 67108864){throw 'EXPANDED_WORKBOOK_TOO_LARGE'}
  $wb=Read-PGXml $zip 'xl/workbook.xml';$rels=Read-PGXml $zip 'xl/_rels/workbook.xml.rels';$targets=@{}
  foreach($r in $rels.SelectNodes("//*[local-name()='Relationship']")){if($r.GetAttribute('TargetMode') -ne 'External'){$targets[$r.GetAttribute('Id')]=$r.GetAttribute('Target')}}
  $strings=New-Object 'System.Collections.Generic.List[string]';if($zip.GetEntry('xl/sharedStrings.xml')){foreach($s in (Read-PGXml $zip 'xl/sharedStrings.xml').SelectNodes("//*[local-name()='si']")){$strings.Add((Get-PGText $s))}}
  $sheets=@($wb.SelectNodes("//*[local-name()='sheets']/*[local-name()='sheet']")|Where-Object{$_.GetAttribute('name') -ceq $SheetName})
  if($sheets.Count -ne 1 -or $sheets[0].GetAttribute('state') -in @('hidden','veryHidden')){throw 'VISIBLE_SHEET_REQUIRED'}
  $id=($sheets[0].Attributes|Where-Object{$_.LocalName -eq 'id'}).Value;$target=$targets[$id]
  if(!$target){throw 'SHEET_RELATIONSHIP_MISSING'}
  $part=([Uri]::new([Uri]'https://local.invalid/xl/workbook.xml',$target)).AbsolutePath.TrimStart('/')
  if($part -notmatch '^xl/worksheets/[^/]+\.xml$'){throw 'INVALID_WORKSHEET_PART'}
  $doc=Read-PGXml $zip $part
  if($doc.SelectNodes("//*[local-name()='mergeCell']").Count){throw 'MERGED_PERMISSION_CELLS_UNSUPPORTED'}
  $headers=@('Group Name','Granted / Target','User Type','Static or Dynamic','Locked','Choose Group Members — People Pool','Member Values','Exclude these people from the group')
  $map=@{};$queue=New-Object 'System.Collections.Generic.List[object]';$headerFound=$false
  foreach($row in $doc.SelectNodes("//*[local-name()='sheetData']/*[local-name()='row']")){
   $cells=@{}
   foreach($c in $row.SelectNodes("./*[local-name()='c']")){
    if($c.SelectSingleNode("./*[local-name()='f']")){throw 'FORMULA_IN_PERMISSION_SHEET'}
    $ref=$c.GetAttribute('r');if($ref -notmatch '^([A-Z]+)[0-9]+$'){throw 'BAD_CELL_REFERENCE'};$col=$Matches[1]
    $v=$c.SelectSingleNode("./*[local-name()='v']");$value=if($v){$v.InnerText}else{''};$type=$c.GetAttribute('t')
    if($type -eq 's'){if($value -notmatch '^\d+$' -or [int]$value -ge $strings.Count){throw 'BAD_SHARED_STRING'};$value=$strings[[int]$value]}
    elseif($type -eq 'inlineStr'){$value=Get-PGText $c}
    elseif($type -eq 'str'){$value=[string]$value}
    elseif($value){throw 'TEXT_CELLS_REQUIRED'}
    $cells[$col]=[string]$value
   }
   if(-not (@($cells.Values|Where-Object{$_ -and $_.Trim()}).Count)){continue}
   if(!$headerFound){
    foreach($col in $cells.Keys){$name=$cells[$col].Trim();if($headers -ccontains $name){if($map.ContainsKey($name)){throw 'DUPLICATE_HEADER'};$map[$name]=$col}}
    if($map.Count -ne $headers.Count){throw 'EXACT_PERMISSION_HEADERS_REQUIRED'};$headerFound=$true;continue
   }
   $errors=New-Object 'System.Collections.Generic.List[string]';$values=@{}
   foreach($h in $headers){$values[$h]=([string]$cells[$map[$h]]).Trim()}
   if($row.GetAttribute('hidden') -in @('1','true')){$errors.Add('HIDDEN_ROW')}
   if(!$values['Group Name']){$errors.Add('GROUP_NAME_REQUIRED')}
   if($values['User Type'] -ine 'Employee'){$errors.Add('EMPLOYEE_ONLY')}
   if($values['Static or Dynamic'] -ine 'Dynamic'){$errors.Add('DYNAMIC_ONLY')}
   if($values['Locked'] -ine 'No'){$errors.Add('UNLOCKED_ONLY')}
   if($values['Choose Group Members — People Pool'] -notin @('Username','User')){$errors.Add('USER_CATEGORY_ONLY')}
   if($values['Exclude these people from the group']){$errors.Add('EXCLUSIONS_UNSUPPORTED')}
   if($values['Granted / Target'] -notin @('Granted','Target','Granted / Target')){$errors.Add('USAGE_INVALID')}
   $members=@($values['Member Values'] -split '[;\r\n]+'|ForEach-Object{$_.Trim()}|Where-Object{$_}|Select-Object -Unique)
   if(!$members.Count){$errors.Add('MEMBERS_REQUIRED')};if($members.Count -gt 500){$errors.Add('PHASE1_MEMBER_LIMIT_500')}
   if($values['Group Name'].Length -gt 100){$errors.Add('PHASE1_GROUP_NAME_LIMIT_100')}
   $queue.Add(@{row=[int]$row.GetAttribute('r');groupName=$values['Group Name'];usage=$values['Granted / Target'];category='User';members=$members;errors=@($errors.ToArray())})
  }
  if(!$headerFound -or !$queue.Count){throw 'EMPTY_PERMISSION_WORKBOOK'}
  $seen=@{};foreach($g in $queue){$k=$g.groupName.Normalize([Text.NormalizationForm]::FormKC).ToLowerInvariant();if(!$seen.ContainsKey($k)){$seen[$k]=0};$seen[$k]++}
  foreach($g in $queue){$k=$g.groupName.Normalize([Text.NormalizationForm]::FormKC).ToLowerInvariant();if($seen[$k] -gt 1){$g.errors+=@('DUPLICATE_WORKBOOK_GROUP')}}
  return ,@($queue.ToArray())
 }finally{$zip.Dispose()}
}
