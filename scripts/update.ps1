# Blood Bank Provenance System - CSE464 Term Project
# scripts/update.ps1
# On the demo laptop: brings in the latest changes from GitHub and rebuilds.
#   1. git pull                      (only the changed files come down)
#   2. npm install                   (only if package.json / package-lock.json changed)
#   3. npm run build                 (website + API, so START-DEMO serves the new code)
#   4. if anything under database/ changed: says so, and offers to rebuild the
#      database (scripts\reset_db.ps1 - this replaces the data on this computer)
# The .env files and tools\cloudflared.exe are not in Git: they stay as they are.
#
# Usage (from the project folder):  .\scripts\update.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $before = (git rev-parse HEAD).Trim()
    Write-Host "`n  Getting the latest changes..." -ForegroundColor Gray
    git pull --ff-only
    if ($LASTEXITCODE -ne 0) { throw 'git pull failed (see the message above). Were files changed on this computer? Run "git status".' }
    $after = (git rev-parse HEAD).Trim()
    if ($before -eq $after) { Write-Host "  Already up to date.`n" -ForegroundColor Green; return }

    $changed = git diff --name-only $before $after
    Write-Host "  $(@($changed).Count) file(s) changed." -ForegroundColor Green

    if ($changed | Where-Object { $_ -match '(^|/)package(-lock)?\.json$' }) {
        Write-Host '  Packages changed: npm install...' -ForegroundColor Gray
        npm install --no-audit --no-fund | Out-Null
    }
    Write-Host '  Building the website and the API...' -ForegroundColor Gray
    npm run build | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'The build failed. Run "npm run build" to see why.' }
    Write-Host '  Built.' -ForegroundColor Green

    $db = @($changed | Where-Object { $_ -like 'database/*' })
    if ($db.Count) {
        Write-Host "`n  The database scripts changed:" -ForegroundColor Yellow
        $db | ForEach-Object { Write-Host "    $_" -ForegroundColor Yellow }
        $answer = Read-Host '  Rebuild the database now? This replaces all data on this computer with the sample data (y/n)'
        if ($answer -match '^[yY]') { & (Join-Path $PSScriptRoot 'reset_db.ps1') }
        else { Write-Host '  Skipped. Run .\scripts\reset_db.ps1 later to use the new database scripts.' -ForegroundColor DarkYellow }
    }
    Write-Host "`n  Done. If START-DEMO is running, close it and start it again.`n" -ForegroundColor Green
}
finally { Pop-Location }
