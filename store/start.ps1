# Starts the store side. -Local = test on this PC only (127.0.0.1), without Tailscale. -NoFakeDvr = real DVR in use.
param([switch]$Local,[switch]$NoFakeDvr)
$ErrorActionPreference='Stop'; Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force logs | Out-Null
& "$PSScriptRoot\stop.ps1"
if(Test-Path logs\go2rtc.err){ Start-Sleep 1; Move-Item logs\go2rtc.err logs\go2rtc.prev.err -Force }  # test measurements live in this log
'{"id":"idle","cams":["ch01"],"text":"idle"}' | Set-Content www\control.json -Encoding ascii
if(-not (Test-Path store.env)){
  $b=New-Object byte[] 15; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  [IO.File]::WriteAllText("$PSScriptRoot\store.env","STORE_PASS="+(([Convert]::ToBase64String($b)) -replace '[+/=]','x')) }
$env:STORE_PASS=((Get-Content store.env | Where-Object {$_ -like 'STORE_PASS=*'}) -split '=',2)[1]
if($Local){ $env:STORE_IP='127.0.0.1' } else {
  $ts='C:\Program Files\Tailscale\tailscale.exe'; $ip=$null
  for($i=0;$i -lt 60 -and -not $ip;$i++){ $ip=(& $ts ip -4 2>$null | Select-Object -First 1); if(-not $ip){Start-Sleep 2} }
  if(-not $ip){ throw 'No Tailscale address. Is Tailscale signed in?' }
  $env:STORE_IP=$ip.Trim() }
$ff=Get-Item "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Gyan.FFmpeg*\*\bin" -ErrorAction SilentlyContinue | Select-Object -Last 1
if($ff){ $env:PATH="$($ff.FullName);$env:PATH" }
$pids=@()
if(-not $NoFakeDvr){
  $p=Start-Process bin\mediamtx.exe mediamtx.yml -WindowStyle Hidden -PassThru -RedirectStandardOutput logs\mediamtx.log -RedirectStandardError logs\mediamtx.err; $pids+=$p.Id }
$p=Start-Process bin\go2rtc.exe '-config go2rtc.yaml' -WindowStyle Hidden -PassThru -RedirectStandardOutput logs\go2rtc.log -RedirectStandardError logs\go2rtc.err; $pids+=$p.Id
$pids | Set-Content logs\pids.txt
"Store page: http://$($env:STORE_IP):1984/   user: ops   password: in store.env   test mode: add ?test"
