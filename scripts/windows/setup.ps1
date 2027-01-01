<#
.SYNOPSIS
  First-time setup: .env, dependencies, Prisma client, migrations, seed data, build. No AI needed.

.DESCRIPTION
  Safe to re-run. An existing .env is kept; DATABASE_URL is only written when -DatabaseUrl is given.

.EXAMPLE
  .\scripts\windows\setup.ps1 -DatabaseUrl "postgresql://dsa:YOUR_PASSWORD@localhost:5432/dsatracker?schema=public"
#>
param([string]$DatabaseUrl)

. "$PSScriptRoot\common.ps1"

Write-Step 'Checking prerequisites'
Assert-Command git 'Install Git: winget install --id Git.Git -e'
Assert-Command node 'Install Node.js LTS: winget install --id OpenJS.NodeJS.LTS -e'
Assert-Command npm 'npm ships with Node.js.'
$nodeVersion = (& node -v)
$nodeMajor = [int]($nodeVersion.TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 20) { throw "Node.js 20 or newer is required (found $nodeVersion)." }
Write-Host "    node $nodeVersion"

Write-Step 'Preparing .env'
$envFile = Join-Path $RepoRoot '.env'
if (-not (Test-Path -LiteralPath $envFile)) {
    Copy-Item -LiteralPath (Join-Path $RepoRoot '.env.example') -Destination $envFile
    $bytes = New-Object byte[] 48
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    Set-EnvValue 'JWT_SECRET' (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
    Set-EnvValue 'NODE_ENV' 'production'
    Write-Host '    Created .env with a random JWT_SECRET and NODE_ENV=production.'
} else {
    Write-Host '    .env already exists; keeping its other settings.'
}

Disable-OllamaProvider

if ($DatabaseUrl) {
    Set-EnvValue 'DATABASE_URL' $DatabaseUrl
    Write-Host '    DATABASE_URL updated.'
}
$dbUrl = Get-EnvValue 'DATABASE_URL'
if (($dbUrl -like '*dsa:dsa@*') -and (-not (Test-PortOpen 5432))) {
    Write-Warning 'DATABASE_URL still has the example credentials and nothing is listening on port 5432.'
    Write-Warning 'Install Postgres, then re-run with -DatabaseUrl "postgresql://dsa:<password>@localhost:5432/dsatracker?schema=public".'
}

Write-Step 'Installing dependencies (npm ci)'
# Dev dependencies are needed to build (TypeScript) and to run the seed script.
Invoke-Native npm @('ci', '--include=dev', '--no-audit', '--no-fund')

Write-Step 'Generating the Prisma client'
Invoke-Native npx @('prisma', 'generate')

Write-Step 'Applying database migrations'
Invoke-Native npx @('prisma', 'migrate', 'deploy')

Write-Step 'Seeding topics, patterns and the NeetCode 150 (idempotent)'
Invoke-Native npx @('prisma', 'db', 'seed')

Write-Step 'Building'
Invoke-Native npm @('run', 'build')

Write-Host ''
Write-Host 'Setup complete. Next: .\scripts\windows\start.ps1' -ForegroundColor Green
