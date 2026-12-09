# Blood Bank Provenance System - CSE464 Term Project
# scripts/deploy-azure.ps1
# Sends the project to the Azure server and (re)builds it there:
#   1. packs the last commit (git archive: exactly what is in Git, no .env,
#      no node_modules, no cloudflared.exe)
#   2. copies it to the server over SSH (key: ~/.ssh/bloodbank_azure)
#   3. runs deploy/server-setup.sh there: Oracle, database, website, https
# The database on the server is KEPT unless -ResetDb is given (then it is
# rebuilt with the sample data, replacing everything entered there).
#
# Usage (from the project folder, after committing your changes):
#   .\scripts\deploy-azure.ps1 -Server <public IP> -Domain <name>.<region>.cloudapp.azure.com [-ResetDb]
param(
    [Parameter(Mandatory = $true)][string]$Server,
    [Parameter(Mandatory = $true)][string]$Domain,
    [switch]$ResetDb
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$key = Join-Path $env:USERPROFILE '.ssh\bloodbank_azure'
$sshArgs = @('-i', $key, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=30')
$target = "azureuser@$Server"

Push-Location $root
try {
    if (git status --porcelain) {
        Write-Host '  Note: you have changes that are not committed. Only the last commit is sent.' -ForegroundColor Yellow
    }
    $tar = Join-Path $env:TEMP 'bloodbank-deploy.tar'
    git archive --format=tar -o $tar HEAD
    Write-Host "  Sending the project to $Server ..." -ForegroundColor Gray
    $ErrorActionPreference = 'Continue'
    scp @sshArgs -q $tar "${target}:bloodbank.tar" 2>&1 | ForEach-Object { "$_" }
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy to the server (is it running? is the IP right?)' }
    Remove-Item $tar

    $reset = if ($ResetDb) { '--reset-db' } else { '' }
    $remote = "sudo mkdir -p /opt/bloodbank && sudo chown `$USER: /opt/bloodbank && " +
              "tar -xf ~/bloodbank.tar -C /opt/bloodbank && rm ~/bloodbank.tar && " +
              "bash /opt/bloodbank/deploy/server-setup.sh $Domain $reset"
    # Windows PowerShell 5.1 turns any stderr text (apt, npm notices) into a
    # stopping error under 'Stop': judge the remote run by its exit code only
    $ErrorActionPreference = 'Continue'
    ssh @sshArgs $target $remote 2>&1 | ForEach-Object { "$_" }
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw "Setup on the server failed (exit code $LASTEXITCODE)" }
    Write-Host "`n  Live at https://$Domain`n" -ForegroundColor Green
}
finally { Pop-Location }
