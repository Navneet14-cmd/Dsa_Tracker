<#
.SYNOPSIS
  Registers two Task Scheduler tasks:
    "DSA Tracker API"     starts the API at system startup, before anyone logs in
                          (boot.ps1: waits for Postgres, then pm2 resurrect)
    "DSA Tracker Backup"  backs up the database every day at 03:00, or as soon as the laptop
                          is next on (backup.ps1)
  Run from an elevated (Administrator) PowerShell. Re-running replaces both tasks.

.DESCRIPTION
  Runs as the current user with S4U logon ("run whether the user is logged on or not", no stored
  password), so pm2 uses this user's profile (~\.pm2) exactly as when run by hand.
  Also removes the "DSA Tracker Ollama" task that older versions registered.

.EXAMPLE
  .\scripts\windows\install-startup-task.ps1
#>

. "$PSScriptRoot\common.ps1"

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$isAdmin = (New-Object Security.Principal.WindowsPrincipal $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw 'Run this from an Administrator PowerShell (right-click Start > Terminal (Admin)).' }

$user = $identity.Name  # DOMAIN\user or MACHINE\user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited

function New-BootSettings {
    # Priority 4 = normal. The Task Scheduler default (7) is below normal CPU and I/O priority.
    New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Seconds 0) `
        -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) `
        -MultipleInstances IgnoreNew -Priority 4
}

function New-PowerShellAction([string]$Script, [string]$ExtraArgs) {
    $arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Script`""
    if ($ExtraArgs) { $arguments = "$arguments $ExtraArgs" }
    New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments -WorkingDirectory $RepoRoot
}

# Tasks registered by older versions of this script.
foreach ($old in @('DSA Tracker', 'DSA Tracker Ollama')) {
    if (Get-ScheduledTask -TaskName $old -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $old -Confirm:$false
        Write-Host "Removed the old '$old' task."
    }
}

Disable-OllamaProvider

# --- API --------------------------------------------------------------------
$apiTask = 'DSA Tracker API'
$trigger = New-ScheduledTaskTrigger -AtStartup
$trigger.Delay = 'PT45S'  # after networking and the Postgres service
$action = New-PowerShellAction (Join-Path $PSScriptRoot 'boot.ps1') ''
Register-ScheduledTask -TaskName $apiTask -Action $action -Trigger $trigger -Principal $principal `
    -Settings (New-BootSettings) -Description 'Starts the DSA Tracker API (pm2 resurrect) at boot.' -Force | Out-Null
Write-Host "Registered '$apiTask' (at startup + 45s, runs as $user)." -ForegroundColor Green

# --- Daily backup -----------------------------------------------------------
$backupTask = 'DSA Tracker Backup'
$trigger = New-ScheduledTaskTrigger -Daily -At '03:00'
$action = New-PowerShellAction (Join-Path $PSScriptRoot 'backup.ps1') ''
Register-ScheduledTask -TaskName $backupTask -Action $action -Trigger $trigger -Principal $principal `
    -Settings (New-BootSettings) -Description 'Daily Postgres backup for the DSA Tracker, keeping the newest 14.' -Force | Out-Null
Write-Host "Registered '$backupTask' (daily at 03:00)." -ForegroundColor Green

Write-Host ''
Write-Host 'Test without rebooting:'
Write-Host "  Start-ScheduledTask -TaskName '$apiTask'"
Write-Host '  Start-Sleep 30; .\scripts\windows\check.ps1'
