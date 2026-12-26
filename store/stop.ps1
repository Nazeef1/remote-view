# Stops only the programs start.ps1 started (checked by path), including their ffmpeg children.
$f="$PSScriptRoot\logs\pids.txt"
if(Test-Path $f){
  foreach($id in Get-Content $f){
    $p=Get-Process -Id $id -ErrorAction SilentlyContinue
    if($p -and $p.Path -like "$PSScriptRoot\bin\*"){ taskkill /PID $id /T /F | Out-Null } }
  Remove-Item $f }
