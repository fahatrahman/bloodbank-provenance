# Blood Bank Provenance System - CSE464 Term Project
# scripts/reset_db.ps1
# Drops every project object and rebuilds the database from scratch:
#   database/uninstall.sql  then  database/install.sql
# Reads the BLOODBANK password from the project's .env file (never committed).
#
# Usage (from the project folder):
#   .\scripts\reset_db.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) { throw ".env not found. Create it with BLOODBANK_PASSWORD=... and DB_CONNECT_STRING=localhost:1521/freepdb1" }

$cfg = @{}
Get-Content $envFile | Where-Object { $_ -match '^\w+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    $cfg[$k] = $v
}
$connect = "bloodbank/$($cfg['BLOODBANK_PASSWORD'])@$($cfg['DB_CONNECT_STRING'])"

Push-Location (Join-Path $root 'database')
try {
    Write-Host '--- Removing old objects (uninstall.sql)'
    sqlplus -S -L $connect '@uninstall.sql'
    Write-Host '--- Installing (install.sql), log in database\install.log'
    sqlplus -S -L $connect '@install.sql'
    if ($LASTEXITCODE -ne 0) { throw "install.sql failed (exit code $LASTEXITCODE). See database\install.log" }
    Write-Host '--- Done'
}
finally {
    Pop-Location
}
