# Blood Bank Provenance System - CSE464 Term Project
# scripts/check_in_donors.ps1
# Demo morning: the front desk (desk1) checks in donors who may give blood
# today, so the lab has people under "Donors to collect". It goes through
# PKG_BANK.CHECK_IN_DONOR, exactly like the "Send to lab" button, so each
# check-in has its own provenance (who, when, action CHECK_IN_DONOR).
# Registering a donor already counts as that day's check-in, so this is
# only needed on a day after the database was built.
#
# Usage (from the project folder):  .\scripts\check_in_donors.ps1 [-Count 6]
param([int]$Count = 6)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cfg = @{}
Get-Content (Join-Path $root '.env') | Where-Object { $_ -match '^\w+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    $cfg[$k] = $v
}
$connect = "bloodbank/$($cfg['BLOODBANK_PASSWORD'])@$($cfg['DB_CONNECT_STRING'])"

$sql = @"
SET SERVEROUTPUT ON FEEDBACK OFF
WHENEVER SQLERROR EXIT FAILURE ROLLBACK
DECLARE
    v_desk NUMBER;
    v_done NUMBER := 0;
BEGIN
    SELECT staff_id INTO v_desk FROM staff WHERE username = 'desk1';
    FOR d IN (SELECT donor_id, full_name, blood_group FROM donors
              WHERE eligibility = 'ELIGIBLE'
                AND (checked_in_at IS NULL OR checked_in_at < TRUNC(SYSTIMESTAMP))
                AND pkg_bank.next_donation_date(donor_id) <= TRUNC(SYSDATE)
              ORDER BY donor_id DESC FETCH FIRST $Count ROWS ONLY) LOOP
        pkg_bank.check_in_donor(v_desk, d.donor_id);
        DBMS_OUTPUT.PUT_LINE('  checked in: ' || d.full_name || ' (' || NVL(d.blood_group, 'group not known') || ')');
        v_done := v_done + 1;
    END LOOP;
    COMMIT;
    DBMS_OUTPUT.PUT_LINE('  ' || v_done || ' donor(s) sent to the lab.');
END;
/
EXIT
"@
$sql | sqlplus -S -L $connect
if ($LASTEXITCODE -ne 0) { throw "Check-in failed (exit code $LASTEXITCODE)" }
