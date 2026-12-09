# Blood Bank Provenance System - CSE464 Term Project
# scripts/run_queries.ps1
# Runs queries/provenance_queries.sql against the local database, saves the
# output to queries/provenance_queries_output.txt and pastes each query's
# output under it in the .sql file (scripts/embed_query_outputs.py).
# Then rebuilds the single-file deliverables.
#
# Usage (from the project folder, after .\scripts\reset_db.ps1):
#   .\scripts\run_queries.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) { throw ".env not found (see README)" }

$cfg = @{}
Get-Content $envFile | Where-Object { $_ -match '^\w+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    $cfg[$k] = $v
}
$connect = "bloodbank/$($cfg['BLOODBANK_PASSWORD'])@$($cfg['DB_CONNECT_STRING'])"

$queries = Join-Path $root 'queries'
$runner  = Join-Path ([IO.Path]::GetTempPath()) 'bb_run_queries.sql'
# a tiny wrapper so SQL*Plus exits at the end (written without a BOM)
[IO.File]::WriteAllText($runner, "@provenance_queries.sql`nEXIT`n", (New-Object Text.UTF8Encoding $false))

Push-Location $queries
try {
    $out = sqlplus -S -L $connect "@$runner" 2>&1 | Out-String -Width 300
    [IO.File]::WriteAllText((Join-Path $queries 'provenance_queries_output.txt'), $out, (New-Object Text.UTF8Encoding $false))
    $errors = ([regex]::Matches($out, '(ORA|SP2|PLS)-\d+')).Count
    Write-Host "--- Queries run, $errors error(s). Output: queries\provenance_queries_output.txt"
}
finally {
    Pop-Location
    Remove-Item $runner -ErrorAction SilentlyContinue
}

Push-Location $root
try {
    python scripts/embed_query_outputs.py queries/provenance_queries.sql queries/provenance_queries_output.txt
    python scripts/build_deliverables.py
}
finally {
    Pop-Location
}
