# Blood Bank Provenance System - CSE464 Term Project
# scripts/migrate_billing.ps1
# Adds billing (CHARGE_RATES, PAYMENTS, the stock check and refunds) to an
# already installed database WITHOUT losing its data. A fresh install
# (reset_db.ps1) already includes billing and does not need this.
# Reads the BLOODBANK password from the project's .env file (never committed).
#
# Usage (from the project folder):
#   .\scripts\migrate_billing.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cfg = @{}
Get-Content (Join-Path $root '.env') | Where-Object { $_ -match '^\w+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    $cfg[$k] = $v
}
$connect = "bloodbank/$($cfg['BLOODBANK_PASSWORD'])@$($cfg['DB_CONNECT_STRING'])"
Push-Location (Join-Path $root 'database\migrations')
try {
    sqlplus -S -L $connect '@2026-12-09_billing.sql'
    if ($LASTEXITCODE -ne 0) { throw "migration failed (exit code $LASTEXITCODE)" }
}
finally { Pop-Location }
