# Blood Bank Provenance System - CSE464 Term Project
# scripts/migrate_give_bag.ps1
# Lets each bag of a request be issued on its own (PKG_BANK.GIVE_BAG),
# on an already installed database WITHOUT losing its data. A fresh install
# (reset_db.ps1) already includes this.
# Reads the BLOODBANK password from the project's .env file (never committed).
#
# Usage (from the project folder):
#   .\scripts\migrate_give_bag.ps1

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
    sqlplus -S -L $connect '@issue_bags_one_at_a_time.sql'
    if ($LASTEXITCODE -ne 0) { throw "migration failed (exit code $LASTEXITCODE)" }
}
finally { Pop-Location }
