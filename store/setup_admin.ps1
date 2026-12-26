# Needs admin (one Windows prompt). Opens go2rtc's ports to Tailscale addresses only; with -Msi also installs Tailscale.
# Run again if this folder moves: the rules are tied to the path of go2rtc.exe.
param([string]$Msi)
$log="$PSScriptRoot\logs\setup_admin.log"; "started $(Get-Date -Format s)" | Set-Content $log
try{
  if($Msi){
    $sig=Get-AuthenticodeSignature $Msi
    if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike '*Tailscale*'){ throw "bad signature: $($sig.Status)" }
    $p=Start-Process msiexec.exe "/i `"$Msi`" /qn /norestart" -Wait -PassThru; "msiexec exit $($p.ExitCode)" | Add-Content $log }
  $exe="$PSScriptRoot\bin\go2rtc.exe"; if(-not (Test-Path $exe)){ throw "missing $exe" }
  Get-NetFirewallRule -Group 'arch2-store' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  # wide rules that Windows' own "allow this app" popup made for our copy of go2rtc
  $wide=@(Get-NetFirewallRule -DisplayName 'go2rtc' -ErrorAction SilentlyContinue | Where-Object { ($_ | Get-NetFirewallApplicationFilter).Program -like '*\sazko\*\go2rtc.exe' })
  $wide | Remove-NetFirewallRule; "wide rules removed: $($wide.Count)" | Add-Content $log
  $c=@{Group='arch2-store';Direction='Inbound';Action='Allow';Program=$exe;RemoteAddress='100.64.0.0/10';Profile='Any'}
  New-NetFirewallRule @c -DisplayName 'arch2 go2rtc page and video (TCP, Tailscale only)' -Protocol TCP -LocalPort 1984,8555 | Out-Null
  New-NetFirewallRule @c -DisplayName 'arch2 go2rtc video (UDP, Tailscale only)' -Protocol UDP -LocalPort 8555 | Out-Null
  Get-NetFirewallRule -Group 'arch2-store' | ForEach-Object { "$($_.DisplayName) -> $(($_ | Get-NetFirewallApplicationFilter).Program)" } | Add-Content $log
  "done" | Add-Content $log
}catch{ "ERROR $_" | Add-Content $log }
