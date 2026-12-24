# Makes the Planet X server start by itself when Windows starts (before anyone signs in).
# Right-click this file > "Run with PowerShell" as an administrator.
# It runs the same thing as "Start Planet X Server.bat". Use one or the other, and not the app's
# own "Host a game on this computer" at the same time.
# It runs as Windows' SYSTEM account, which can't see mapped network drives (like Z:), so keep
# media folders on this PC's own drives. Media folders are added in the app: the shield button > Books and music.
$Exe  = Join-Path $PSScriptRoot "PlanetXServer.exe"
$Args = '--server --edition open --listen 0.0.0.0:47902'
$Action  = New-ScheduledTaskAction -Execute $Exe -Argument $Args -WorkingDirectory $PSScriptRoot
$Trigger = New-ScheduledTaskTrigger -AtStartup
$Settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "Planet X Server" -Action $Action -Trigger $Trigger -Settings $Settings -User "SYSTEM" -RunLevel Highest -Force
New-NetFirewallRule -DisplayName "Planet X Server" -Direction Inbound -Protocol TCP -LocalPort 47902,3480 -Action Allow -Profile Private,Domain -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName "Planet X call relay" -Direction Inbound -Protocol UDP -LocalPort 3480 -Action Allow -Profile Private,Domain -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName "Planet X Server"
Write-Host "Done. Close any Planet X Server window you started with a .bat file first, or the two will clash."; Write-Host " Planet X Server now starts with Windows. To remove it: Unregister-ScheduledTask -TaskName 'Planet X Server'"
