/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/seed/03_status_rules_staff_fridges.sql
   Purpose : Data the system needs before anyone can use it:
               - STATUS_RULES (the state machine)
               - the staff accounts and the fridges
             Loaded BEFORE the audit triggers exist, so it is the baseline.
   Run as  : BLOODBANK (called by database/install.sql)
   ====================================================================== */

PROMPT --- 03: reference data

DECLARE
    PROCEDURE rule (p_entity VARCHAR2, p_from VARCHAR2, p_to VARCHAR2, p_role VARCHAR2,
                    p_reason CHAR, p_meaning VARCHAR2) IS
    BEGIN
        INSERT INTO status_rules (entity, from_status, to_status, allowed_role, reason_required, meaning)
        VALUES (p_entity, p_from, p_to, p_role, p_reason, p_meaning);
    END;
BEGIN
    -- The donor's blood ------------------------------------------------------
    rule('DONATION', 'COLLECTED', 'TESTING', 'LAB_OFFICER', 'N', 'Lab started the screening tests');
    rule('DONATION', 'TESTING',   'PASSED',  'SYSTEM',      'N', 'Every infection test negative');
    rule('DONATION', 'TESTING',   'FAILED',  'SYSTEM',      'N', 'An infection test was positive');
    rule('DONATION', 'PASSED',    'FAILED',  'LAB_OFFICER', 'Y', 'A re-test showed the blood is not safe');
    rule('DONATION', 'PASSED',    'FAILED',  'SYSTEM',      'N', 'A corrected test result is positive');

    -- The bags -----------------------------------------------------------------
    rule('BAG', 'IN_TESTING',  'IN_STOCK',    'SYSTEM',      'N', 'Donation passed: bag goes into the fridge stock');
    rule('BAG', 'IN_TESTING',  'DISCARDED',   'SYSTEM',      'N', 'Donation failed: bag destroyed');
    rule('BAG', 'IN_STOCK',    'RESERVED',    'SYSTEM',      'N', 'Compatible with a patient: kept for them');
    rule('BAG', 'RESERVED',    'IN_STOCK',    'SYSTEM',      'N', 'Patient no longer needs it');
    rule('BAG', 'RESERVED',    'ISSUED',      'LAB_OFFICER', 'N', 'Sent to the patient''s ward');
    rule('BAG', 'ISSUED',      'TRANSFUSED',  'SYSTEM',      'N', 'Given to the patient');
    rule('BAG', 'IN_STOCK',    'QUARANTINED', 'LAB_OFFICER', 'Y', 'Lab has a doubt about the bag');
    rule('BAG', 'RESERVED',    'QUARANTINED', 'LAB_OFFICER', 'Y', 'Lab has a doubt about the bag');
    rule('BAG', 'IN_STOCK',    'QUARANTINED', 'SYSTEM',      'N', 'Donation failed later, or the fridge got too warm or cold');
    rule('BAG', 'RESERVED',    'QUARANTINED', 'SYSTEM',      'N', 'Donation failed later, or the fridge got too warm or cold');
    rule('BAG', 'ISSUED',      'RECALLED',    'LAB_OFFICER', 'Y', 'Ward told not to use it');
    rule('BAG', 'ISSUED',      'RECALLED',    'SYSTEM',      'N', 'Donation failed after the bag was sent out');
    rule('BAG', 'RECALLED',    'QUARANTINED', 'LAB_OFFICER', 'N', 'Recalled bag is back in the lab');
    rule('BAG', 'QUARANTINED', 'IN_STOCK',    'ADMIN',       'Y', 'Admin checked the bag: safe to use');
    rule('BAG', 'QUARANTINED', 'DISCARDED',   'ADMIN',       'Y', 'Admin decided to destroy the bag');
    rule('BAG', 'RECALLED',    'DISCARDED',   'ADMIN',       'Y', 'Admin decided to destroy the bag');
    rule('BAG', 'IN_STOCK',    'EXPIRED',     'SYSTEM',      'N', 'Past its use-by date');
    rule('BAG', 'RESERVED',    'EXPIRED',     'SYSTEM',      'N', 'Past its use-by date');
    rule('BAG', 'QUARANTINED', 'EXPIRED',     'SYSTEM',      'N', 'Past its use-by date');

    -- The patient's sample ------------------------------------------------------
    rule('REQUEST', 'REQUESTED',        'SAMPLE_COLLECTED', 'LAB_OFFICER', 'N', 'Lab took the patient''s sample');
    rule('REQUEST', 'SAMPLE_COLLECTED', 'CROSSMATCHING',    'LAB_OFFICER', 'N', 'Lab started crossmatching');
    rule('REQUEST', 'CROSSMATCHING',    'CROSSMATCH_DONE',  'LAB_OFFICER', 'N', 'Enough compatible bags found and kept');
    rule('REQUEST', 'CROSSMATCHING',    'CROSSMATCH_DONE',  'SYSTEM',      'N', 'The last bag needed passed the crossmatch');
    rule('REQUEST', 'CROSSMATCHING',    'NO_MATCH',         'LAB_OFFICER', 'Y', 'No compatible blood in stock');
    rule('REQUEST', 'NO_MATCH',         'CROSSMATCHING',    'LAB_OFFICER', 'N', 'Lab is trying again');
    rule('REQUEST', 'CROSSMATCH_DONE',  'ISSUED',           'LAB_OFFICER', 'N', 'Blood sent to the ward');
    rule('REQUEST', 'ISSUED',           'COMPLETED',        'SYSTEM',      'N', 'Every bag was given');
    rule('REQUEST', 'CROSSMATCH_DONE',  'CROSSMATCHING',    'SYSTEM',      'N', 'A kept bag became unusable');
    rule('REQUEST', 'ISSUED',           'CROSSMATCHING',    'SYSTEM',      'N', 'A sent bag was recalled before use');
    rule('REQUEST', 'REQUESTED',        'CANCELLED',        'FRONT_DESK',  'Y', 'Patient no longer needs blood');
    rule('REQUEST', 'SAMPLE_COLLECTED', 'CANCELLED',        'FRONT_DESK',  'Y', 'Patient no longer needs blood');
    rule('REQUEST', 'CROSSMATCHING',    'CANCELLED',        'FRONT_DESK',  'Y', 'Patient no longer needs blood');
    rule('REQUEST', 'NO_MATCH',         'CANCELLED',        'FRONT_DESK',  'Y', 'Patient no longer needs blood');
    rule('REQUEST', 'CROSSMATCH_DONE',  'CANCELLED',        'FRONT_DESK',  'Y', 'Patient no longer needs blood');

    -- Staff accounts. Demo login for every account (local test data only):
    -- password  123456  - stored as this bcrypt hash.
    FOR s IN (SELECT 'admin' u, 'Farhana Akter'   n, 'ADMIN'       r FROM dual UNION ALL
              SELECT 'desk1',   'Mitu Rahman',        'FRONT_DESK'    FROM dual UNION ALL
              SELECT 'desk2',   'Sabbir Hossain',     'FRONT_DESK'    FROM dual UNION ALL
              SELECT 'lab1',    'Dr. Nadia Islam',    'LAB_OFFICER'   FROM dual UNION ALL
              SELECT 'lab2',    'Tariq Mahmud',       'LAB_OFFICER'   FROM dual) LOOP
        INSERT INTO staff (username, full_name, staff_role, password_hash)
        VALUES (s.u, s.n, s.r, '$2b$10$yjzbkgS5uHTTAPw9IUczUe/yNs0FyhmIOZZBqSAXHToqOU4PCpEQy');
    END LOOP;

    -- Fridges and freezers (safe ranges as in blood bank practice)
    INSERT INTO storage_units (unit_code, unit_name, min_temp_c, max_temp_c, last_temp_c, last_reading_at)
    VALUES ('FR-01', 'Red cell fridge 1', 2, 6, 4.0, SYSTIMESTAMP);
    INSERT INTO storage_units (unit_code, unit_name, min_temp_c, max_temp_c, last_temp_c, last_reading_at)
    VALUES ('FR-02', 'Red cell fridge 2', 2, 6, 4.2, SYSTIMESTAMP);
    INSERT INTO storage_units (unit_code, unit_name, min_temp_c, max_temp_c, last_temp_c, last_reading_at)
    VALUES ('FZ-01', 'Plasma freezer', -40, -18, -30.0, SYSTIMESTAMP);
    INSERT INTO storage_units (unit_code, unit_name, min_temp_c, max_temp_c, last_temp_c, last_reading_at)
    VALUES ('PL-01', 'Platelet shaker', 20, 24, 22.0, SYSTIMESTAMP);

    -- Price list (Tk). The blood is free; the patient pays per bag for the 6
    -- screening tests (government-hospital averages, Dhaka 2025) and for
    -- processing the component (more equipment and handling: red cells one
    -- spin + fridge; plasma frozen within hours at -30 C; platelets two spins
    -- + a shaker at 22 C and only 5 days of life).
    INSERT INTO charge_rates (item_code, kind, label, component, amount, sort_no)
    SELECT 'TEST_HIV',      'TEST', 'HIV 1/2',                NULL, 200, 1 FROM dual UNION ALL
    SELECT 'TEST_HBV',      'TEST', 'Hepatitis B (HBsAg)',    NULL, 150, 2 FROM dual UNION ALL
    SELECT 'TEST_HCV',      'TEST', 'Hepatitis C (Anti-HCV)', NULL, 200, 3 FROM dual UNION ALL
    SELECT 'TEST_SYPHILIS', 'TEST', 'Syphilis (VDRL)',        NULL,  55, 4 FROM dual UNION ALL
    SELECT 'TEST_MALARIA',  'TEST', 'Malaria',                NULL,  50, 5 FROM dual UNION ALL
    SELECT 'TEST_GROUP',    'TEST', 'Blood group and Rh',     NULL, 100, 6 FROM dual UNION ALL
    SELECT 'PROC_RBC',       'PROCESSING', 'Processing: red cells', 'RBC',       300, 7 FROM dual UNION ALL
    SELECT 'PROC_PLASMA',    'PROCESSING', 'Processing: plasma',    'PLASMA',    500, 8 FROM dual UNION ALL
    SELECT 'PROC_PLATELETS', 'PROCESSING', 'Processing: platelets', 'PLATELETS', 600, 9 FROM dual;
    COMMIT;
END;
/
