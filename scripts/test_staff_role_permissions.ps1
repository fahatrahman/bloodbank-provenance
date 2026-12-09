# Blood Bank Provenance System - CSE464 Term Project
# scripts/test_staff_role_permissions.ps1
# Runs tests/database/test_staff_role_permissions.sql as each database account,
# through BB_APP (proxy): bb_app[bb_desk], bb_app[bb_lab], bb_app[bb_admin],
# and BB_APP itself. Reads BB_APP's password from the project's .env.
#
# Usage (from the project folder):  .\scripts\test_staff_role_permissions.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cfg = @{}
Get-Content (Join-Path $root '.env') | Where-Object { $_ -match '^\w+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    $cfg[$k] = $v
}
$test = Join-Path $root 'tests\database\test_staff_role_permissions.sql'
foreach ($as in @('bb_app[bb_desk]', 'bb_app[bb_lab]', 'bb_app[bb_admin]', 'bb_app')) {
    Write-Host "--- as $as"
    sqlplus -S -L "$as/$($cfg['BB_APP_PASSWORD'])@$($cfg['DB_CONNECT_STRING'])" "@$test"
}
