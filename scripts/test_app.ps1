# Blood Bank Provenance System - CSE464 Term Project
# scripts/test_app.ps1
# Runs the API tests (tests/app/*.test.ts, Node's built-in test runner)
# against the running API on http://localhost:4400 and the real database.
# Start the app first (npm run dev). The journey test adds one test donor
# and one test patient; .\scripts\reset_db.ps1 restores the clean sample data.
#
# Usage (from the project folder):  .\scripts\test_app.ps1

$root = Split-Path -Parent $PSScriptRoot
Push-Location (Join-Path $root 'backend')
try {
    npx tsx --test ../tests/app/roles.test.ts ../tests/app/api.test.ts
    exit $LASTEXITCODE
}
finally {
    Pop-Location
}
