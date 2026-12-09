# Blood Bank Provenance System - CSE464 Term Project
# scripts/start-demo.ps1
# Demo day: runs the whole system on THIS computer and gives a public https
# link that works on any phone or PC, through a Cloudflare quick tunnel
# (tools\cloudflared.exe, no account needed). The database stays on this
# computer and is never exposed: only the website/API port is forwarded.
#
#   1. builds the website and API if they are not built yet
#   2. starts the API (it also serves the website) on http://localhost:4500
#   3. checks that it can reach the Oracle database
#   4. starts the tunnel and prints the public link (also copied to the clipboard)
#   5. press Enter (or close the window) to stop everything; the link then stops working
#
# Usage: double-click START-DEMO.cmd in the project folder, or
#   powershell -ExecutionPolicy Bypass -File scripts\start-demo.ps1
# Testing: -TestSeconds 90 keeps it up for 90 s without waiting for Enter or opening a browser.
param([int]$TestSeconds = 0)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Windows PowerShell's progress bar can stall web requests
$root = Split-Path -Parent $PSScriptRoot
$port = 4500          # not 4400, so it never clashes with "npm run dev"
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }
# HTTP status of a URL (0 = no answer). Uses Windows' own curl.exe and 127.0.0.1:
# PowerShell's web commands can hang on "localhost" (IPv6 / proxy lookup).
function Status($url, $seconds = 5, [switch]$PublicDns) {
    # -PublicDns: look the name up at Cloudflare (1.1.1.1). A brand-new link
    # asked too early stays "not found" in the router's DNS for minutes.
    $dns = if ($PublicDns) { @('--doh-url', 'https://1.1.1.1/dns-query') } else { @() }
    $code = & curl.exe -s -o NUL -m $seconds @dns -w '%{http_code}' $url 2>$null
    if ($code -match '^\d+$') { [int]$code } else { 0 }
}
$local = "http://127.0.0.1:$port"
function Fail($text) { Say "`n  PROBLEM: $text`n" Red; if (-not $TestSeconds) { Read-Host 'Press Enter to close' }; exit 1 }

Say "`n  Blood Bank Provenance System - demo`n" Red

# ---------------------------------------------------------------- checks
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail 'Node.js is not installed (https://nodejs.org, version 24 LTS).' }
$tunnelExe = Join-Path $root 'tools\cloudflared.exe'
if (-not (Test-Path $tunnelExe)) { Fail "tools\cloudflared.exe is missing (see docs\LAPTOP_SETUP.md)." }
if (-not (Test-Path (Join-Path $root 'backend\.env'))) { Fail 'backend\.env is missing (copy it with the project, see docs\LAPTOP_SETUP.md).' }
if (-not (Test-Path (Join-Path $root 'node_modules'))) {
    Say '  Installing packages (first run only)...'
    Push-Location $root; npm install --no-audit --no-fund | Out-Null; Pop-Location
}
if (-not (Test-Path (Join-Path $root 'frontend\dist\index.html')) -or -not (Test-Path (Join-Path $root 'backend\dist\index.js'))) {
    Say '  Building the website and the API (first run only, about a minute)...'
    Push-Location $root; npm run build | Out-Null; Pop-Location
    if ($LASTEXITCODE -ne 0) { Fail 'The build failed. Run "npm run build" in the project folder to see why.' }
}

$api = $null; $tunnel = $null
try {
    # ------------------------------------------------------------ API + website
    Say "  Starting the website and API on http://localhost:$port ..."
    $env:PORT = "$port"
    $env:FRONTEND_URL = "http://localhost:$port"
    $api = Start-Process node -ArgumentList 'backend\dist\index.js' -WorkingDirectory $root -PassThru -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs 'api.log') -RedirectStandardError (Join-Path $logs 'api-errors.log')
    $up = $false
    for ($i = 0; $i -lt 40 -and -not $up; $i++) {
        Start-Sleep -Milliseconds 500
        if ($api.HasExited) { break }
        $up = (Status "$local/api/health" 2) -eq 200
    }
    if (-not $up) {
        $why = (Get-Content (Join-Path $logs 'api-errors.log') -Raw -ErrorAction SilentlyContinue)
        Fail "The API did not start. Is the Oracle database running (Windows service OracleServiceFREE)?`n  $why"
    }

    # ------------------------------------------------------------ database check
    $accounts = & curl.exe -s -m 10 "$local/api/auth/accounts" 2>$null
    try { $list = ($accounts -join '') | ConvertFrom-Json; $n = $list.Count } catch { $n = 0 }
    if ($n -lt 1) { Fail 'The API cannot read the database. Check that Oracle is running and the BLOODBANK schema is installed.' }
    Say "  Database OK: $n staff accounts found." Green

    # ------------------------------------------------------------ tunnel
    Say '  Opening the public link (Cloudflare quick tunnel)...'
    $tunnelLog = Join-Path $logs 'tunnel.log'
    Remove-Item $tunnelLog -ErrorAction SilentlyContinue
    $tunnel = Start-Process $tunnelExe -ArgumentList "tunnel --no-autoupdate --url $local" -PassThru -WindowStyle Hidden `
        -RedirectStandardError $tunnelLog -RedirectStandardOutput (Join-Path $logs 'tunnel-out.log')
    $link = $null
    for ($i = 0; $i -lt 60 -and -not $link; $i++) {
        Start-Sleep -Milliseconds 500
        if ($tunnel.HasExited) { break }
        $m = Select-String -Path $tunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($m) { $link = $m.Matches[0].Value }
    }
    if (-not $link) { Fail 'No public link. Check the internet connection (on a university network, try a phone hotspot). Details: logs\tunnel.log' }

    # the link exists at once, but it takes a few seconds before it answers
    $ready = $false
    for ($i = 0; $i -lt 30 -and -not $ready; $i++) {
        Start-Sleep -Seconds 1
        $ready = (Status "$link/api/health" 5 -PublicDns) -eq 200
    }

    Set-Clipboard -Value $link
    Say "`n  ============================================================" Red
    Say "    PUBLIC LINK (copied to the clipboard):" White
    Say "    $link" Yellow
    Say "  ============================================================" Red
    if (-not $ready) { Say "  (the link may need another minute before it opens)" DarkYellow }
    Say "`n  On this computer you can also use http://localhost:$port"
    Say '  Phones: open the link in Chrome on this computer, then Share > QR code.'
    Say '  Demo accounts: every staff account uses the password 123456.'
    Say "`n  Keep this window open during the demo. Press Enter to stop.`n" Gray
    if ($TestSeconds) { Start-Sleep -Seconds $TestSeconds }
    else {
        ipconfig /flushdns | Out-Null      # forget any early "not found" before the browser asks
        Say '  (if this computer''s browser says the site can''t be reached, wait a minute and reload;' DarkGray
        Say '   phones and other devices are not affected)' DarkGray
        Start-Process $link; Read-Host | Out-Null
    }
}
finally {
    Say '  Stopping...'
    if ($tunnel -and -not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force -ErrorAction SilentlyContinue }
    if ($api -and -not $api.HasExited) { Stop-Process -Id $api.Id -Force -ErrorAction SilentlyContinue }
    Say '  Stopped. The public link no longer works.' Green
}
