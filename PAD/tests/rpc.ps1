$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../src/workbook.ps1')
. (Join-Path $PSScriptRoot '../src/state.ps1')
while($null -ne ($line=[Console]::ReadLine())){
 try{$p=$line|ConvertFrom-Json
  if($p.action -eq 'read'){$result=Read-PGWorkbook $p.path 'Permission Groups'}
  elseif($p.action -eq 'boot'){$result=Invoke-PGBootstrap $p.config}
  elseif($p.action -eq 'tick'){$result=Invoke-PGTick $p.frameB64 $p.tickB64}
  else{throw 'RPC_ACTION'}
  [Console]::WriteLine((ConvertTo-Json -InputObject @{ok=$true;result=$result} -Depth 100 -Compress))
 }catch{[Console]::WriteLine((ConvertTo-Json -InputObject @{ok=$false;error=$_.Exception.Message} -Compress))}
}
