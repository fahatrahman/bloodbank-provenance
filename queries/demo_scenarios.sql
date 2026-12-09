/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : queries/demo_scenarios.sql
   Purpose : Live demonstrations for the viva. Each scenario DOES real work
             through PKG_BANK, shows what the triggers recorded, then ROLLS
             BACK - so the database is unchanged and every scenario can be
             shown again, in any order.
   Run as  : BLOODBANK, after install.sql
               cd queries
               sqlplus bloodbank@localhost:1521/freepdb1 @demo_scenarios.sql
             (or copy one scenario at a time into SQL Developer / VS Code)

   S1  Normal flow: donor -> blood -> tests -> stock -> patient
   S2  A PASSED donation is failed later: bags quarantined, recalled,
       and the doctor of the patient who already got one is alerted
   S3  A corrected test result fails a donation by itself
   S4  A fridge gets too warm: every usable bag inside is quarantined
   S5  Who may do what: the database refuses forbidden actions
   ====================================================================== */

SET SERVEROUTPUT ON SIZE UNLIMITED
SET FEEDBACK OFF
SET LINESIZE 220
SET PAGESIZE 100
SET DEFINE OFF
COLUMN when_    FORMAT A15 HEADING 'WHEN'
COLUMN item     FORMAT A22
COLUMN change_  FORMAT A30 HEADING 'CHANGE'
COLUMN action   FORMAT A22
COLUMN who      FORMAT A16
COLUMN auto     FORMAT A4
COLUMN reason   FORMAT A55 WORD_WRAPPED
COLUMN message  FORMAT A120 WORD_WRAPPED
COLUMN target_role FORMAT A12

-- the trail of the newest changes (used after every scenario)
CREATE OR REPLACE VIEW v_demo_trail AS
SELECT h.history_id, TO_CHAR(h.changed_at, 'HH:MI:SS.FF3 AM') AS when_,
       CASE h.entity WHEN 'BAG' THEN (SELECT barcode FROM blood_bags WHERE bag_id = h.entity_id)
                     WHEN 'DONATION' THEN (SELECT donation_code FROM donations WHERE donation_id = h.entity_id)
                     ELSE 'Request ' || h.entity_id END AS item,
       NVL(h.from_status, 'new') || ' -> ' || h.to_status AS change_,
       h.action_name AS action, h.who, DECODE(h.is_automatic, 'Y', 'yes', '') AS auto, h.reason
FROM v_status_trail h;

/* ======================================================================
   S1  Normal flow
   ====================================================================== */
PROMPT
PROMPT ===== S1  A new donor gives blood, it passes, and a patient receives it

DECLARE
    desk NUMBER; lab NUMBER; d NUMBER; dn NUMBER; p NUMBER; r NUMBER; t NUMBER; b NUMBER;
BEGIN
    SELECT staff_id INTO desk FROM staff WHERE username = 'desk1';
    SELECT staff_id INTO lab  FROM staff WHERE username = 'lab1';
    pkg_bank.register_donor(desk, '2000111222', 'Demo Donor', DATE '2000-01-01', 'M', 'O-', NULL, d);
    pkg_bank.collect_blood(lab, d, 450, 14.0, 68, 120, 80, 72, 36.8, 'Y', 'RBC', dn);
    pkg_bank.start_testing(lab, dn);
    pkg_bank.record_tests(lab, dn, 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'O-');   -- -> PASSED, bag -> IN_STOCK
    SELECT bag_id INTO b FROM blood_bags WHERE donation_id = dn;
    pkg_bank.register_patient(desk, 'H-DEMO', 'Demo Patient', DATE '1980-01-01', 'F', 'A+', 'Surgery', p);
    pkg_bank.request_blood(desk, p, 'RBC', 1, 'URGENT', 'Dr. Demo', r);
    pkg_bank.mark_sample_collected(lab, r);
    pkg_bank.start_crossmatch(lab, r);
    pkg_bank.crossmatch_bag(lab, r, b, 'COMPATIBLE');                                                -- -> RESERVED
    pkg_bank.finish_crossmatch(lab, r);
    pkg_bank.issue_blood(lab, r);
    pkg_bank.record_transfusion(desk, r, b, t);                                                       -- -> TRANSFUSED, request COMPLETED
END;
/
SELECT when_, item, change_, action, who, auto, reason FROM v_demo_trail
WHERE history_id > (SELECT MAX(history_id) - 12 FROM status_history) ORDER BY history_id;
ROLLBACK;

/* ======================================================================
   S2  A passed donation is failed later by the lab (DN1001, whose red
       cells were already given to Abdul Malek and plasma is in stock)
   ====================================================================== */
PROMPT
PROMPT ===== S2  DN1001 passed earlier; the lab now marks it failed

DECLARE
    lab NUMBER; dn NUMBER;
BEGIN
    SELECT staff_id INTO lab FROM staff WHERE username = 'lab1';
    SELECT donation_id INTO dn FROM donations WHERE donation_code = 'DN1001';
    pkg_bank.fail_donation(lab, dn, 'Donor tested positive for hepatitis C at another hospital');
END;
/
PROMPT What changed (the first row is the person's action, the rest the database did by itself):
SELECT when_, item, change_, action, who, auto, reason FROM v_demo_trail
WHERE history_id > (SELECT MAX(history_id) - 3 FROM status_history) ORDER BY history_id;
PROMPT Alerts it raised:
SELECT severity, target_role, message FROM alerts
WHERE alert_id > (SELECT MAX(alert_id) - 2 FROM alerts) ORDER BY alert_id;
PROMPT The donor is now deferred:
SELECT d.full_name, d.eligibility FROM donors d JOIN donations x ON x.donor_id = d.donor_id WHERE x.donation_code = 'DN1001';
ROLLBACK;

/* ======================================================================
   S3  A corrected test result fails a passed donation automatically
   ====================================================================== */
PROMPT
PROMPT ===== S3  Lab corrects a syphilis result on DN1006: the donation fails by itself

DECLARE
    lab NUMBER; dn NUMBER;
BEGIN
    SELECT staff_id INTO lab FROM staff WHERE username = 'lab2';
    SELECT donation_id INTO dn FROM donations WHERE donation_code = 'DN1006';
    pkg_bank.record_tests(lab, dn, NULL, NULL, NULL, 'POSITIVE', NULL, NULL, 'Confirmatory test from the reference lab');
END;
/
SELECT test_name, old_result, new_result, who, reason FROM v_test_changes
WHERE test_audit_id = (SELECT MAX(test_audit_id) FROM test_result_audit);
SELECT when_, item, change_, action, auto, reason FROM v_demo_trail
WHERE history_id > (SELECT MAX(history_id) - 4 FROM status_history) ORDER BY history_id;
ROLLBACK;

/* ======================================================================
   S4  A fridge gets too warm
   ====================================================================== */
PROMPT
PROMPT ===== S4  The plasma freezer FZ-01 reads -10 C: every usable bag inside is quarantined

DECLARE
    lab NUMBER; u NUMBER;
BEGIN
    SELECT staff_id INTO lab FROM staff WHERE username = 'lab1';
    SELECT unit_id INTO u FROM storage_units WHERE unit_code = 'FZ-01';
    pkg_bank.record_temperature(lab, u, -10);
END;
/
SELECT when_, item, change_, action, auto, reason FROM v_demo_trail
WHERE action = 'FRIDGE_FAULT' AND history_id > (SELECT MAX(history_id) - 10 FROM status_history) ORDER BY history_id;
SELECT severity, target_role, message FROM alerts WHERE alert_id = (SELECT MAX(alert_id) FROM alerts);
ROLLBACK;

/* ======================================================================
   S5  Who may do what
   ====================================================================== */
PROMPT
PROMPT ===== S5  Forbidden actions are refused by the database

DECLARE
    desk NUMBER; lab NUMBER; x NUMBER; b NUMBER;
    PROCEDURE try (p_what VARCHAR2, p_block VARCHAR2) IS
    BEGIN
        EXECUTE IMMEDIATE p_block;
        DBMS_OUTPUT.PUT_LINE('ALLOWED  ' || p_what);
    EXCEPTION WHEN OTHERS THEN
        DBMS_OUTPUT.PUT_LINE('REFUSED  ' || RPAD(p_what, 46) || SUBSTR(SQLERRM, 1, 110));
    END;
BEGIN
    SELECT staff_id INTO desk FROM staff WHERE username = 'desk1';
    SELECT staff_id INTO lab  FROM staff WHERE username = 'lab1';
    SELECT bag_id INTO b FROM blood_bags WHERE barcode = 'DN1004-RBC';
    try('front desk collects blood',
        'DECLARE o NUMBER; BEGIN pkg_bank.collect_blood(' || desk || ', 1, 450, 14, 65, 120, 80, 72, 36.8, ''Y'', ''RBC'', o); END;');
    try('lab releases a quarantined bag (admin only)',
        'BEGIN pkg_bank.release_bag(' || lab || ', ' || b || ', ''looks fine''); END;');
    try('lab quarantines without a reason',
        'BEGIN pkg_bank.quarantine_bag(' || lab || ', ' || b || ', NULL); END;');
    try('direct UPDATE: quarantined bag -> transfused',
        'UPDATE blood_bags SET status = ''TRANSFUSED'' WHERE bag_id = ' || b);
    try('edit the audit log',
        'UPDATE audit_log SET new_data = NULL WHERE audit_id = 1');
    try('delete a status history row',
        'DELETE FROM status_history WHERE history_id = 1');
END;
/
ROLLBACK;

DROP VIEW v_demo_trail;
