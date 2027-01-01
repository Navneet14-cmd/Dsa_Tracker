<#
.SYNOPSIS
  Backs up the Postgres database to a compressed dump and deletes old backups.

.DESCRIPTION
  Writes dsatracker-<date>-<time>.dump (pg_dump custom format) using DATABASE_URL from .env, checks
  that the file is a readable archive, then keeps the newest -Keep backups. Old backups are only
  deleted after a good new one exists. The "DSA Tracker Backup" task runs this every day
  (install-startup-task.ps1); update.ps1 runs it before changing the database.

  The default folder is %USERPROFILE%\DSA-Tracker-Backups. Set BACKUP_DIR in .env to use another
  one, for example a OneDrive folder, so a dead disk doesn't take the backups with it.

.EXAMPLE
  .\scripts\windows\backup.ps1
#>
param(
    [string]$Directory,
    [ValidateRange(1, 1000)][int]$Keep = 14
)

. "$PSScriptRoot\common.ps1"

if (-not $Directory) { $Directory = Get-EnvValue 'BACKUP_DIR' }
if (-not $Directory) { $Directory = Join-Path $env:USERPROFILE 'DSA-Tracker-Backups' }
New-Item -ItemType Directory -Force -Path $Directory | Out-Null
$logDir = Join-Path $RepoRoot 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

try {
    $db = Get-DatabaseSettings
    $pgDump = Get-PostgresTool 'pg_dump'
    $pgRestore = Get-PostgresTool 'pg_restore'
    $name = 'dsatracker-{0}.dump' -f (Get-Date -Format 'yyyyMMdd-HHmmss')
    $target = Join-Path $Directory $name
    $partial = "$target.partial"

    Write-Step "Backing up '$($db.Database)' to $target"
    $env:PGPASSWORD = $db.Password
    try {
        $dump = Invoke-Capture $pgDump @('-w', '-h', $db.Server, '-p', "$($db.Port)", '-U', $db.User, '-d', $db.Database, '-F', 'c', '--no-owner', '--no-privileges', '-f', $partial)
    } finally {
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    }
    if ($dump.Code -ne 0) { throw "pg_dump failed: $($dump.Output)" }

    $check = Invoke-Capture $pgRestore @('--list', $partial)
    if (($check.Code -ne 0) -or ($check.Output -notmatch 'TABLE DATA')) { throw "The new backup could not be read back: $($check.Output)" }
    Move-Item -LiteralPath $partial -Destination $target -Force

    # Newest first by name (the name holds the time); only files this script made.
    $all = @(Get-ChildItem -LiteralPath $Directory -Filter 'dsatracker-*.dump' | Where-Object { $_.Name -match '^dsatracker-\d{8}-\d{6}\.dump$' } | Sort-Object Name -Descending)
    $old = @($all | Select-Object -Skip $Keep)
    foreach ($file in $old) { Remove-Item -LiteralPath $file.FullName -Force }

    $size = [math]::Round((Get-Item -LiteralPath $target).Length / 1KB)
    $message = "ok $name ($size KB), $($all.Count - $old.Count) kept, $($old.Count) removed"
    Add-Content -LiteralPath (Join-Path $logDir 'backup.log') -Value "$(Get-Date -Format s) $message"
    Write-Host "    Backup $message" -ForegroundColor Green
} catch {
    Add-Content -LiteralPath (Join-Path $logDir 'backup.log') -Value "$(Get-Date -Format s) FAILED $($_.Exception.Message)"
    throw
}
