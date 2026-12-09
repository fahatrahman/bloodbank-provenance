/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : queries/demo_scenarios.sql
   Purpose : Live demonstrations for the viva. Each scenario DOES real work
             through the procedures, shows what the triggers and cascades
             recorded, then ROLLS BACK - so the database is unchanged and
             every scenario can be shown again, in any order.
   Run as  : BLOODBANK, after install.sql
               cd queries
               sqlplus bloodbank@localhost:1521/freepdb1 @demo_scenarios.sql
             (or copy one scenario at a time into SQL Developer / VS Code)

   S1  Normal flow: new donor -> donation -> tests -> bag -> patient
   S2  A positive test triggers the look-back cascade
   S3  A fridge gets too warm: every bag inside is handled by its state
   S4  Emergency release without crossmatch, and its follow-up
   S5  Who may do what: the role rules refuse forbidden actions
   ====================================================================== */

SET SERVEROUTPUT ON SIZE UNLIMITED
SET FEEDBACK OFF
SET LINESIZE 220
SET PAGESIZE 100
SET DEFINE OFF
COLUMN when_    FORMAT A23 HEADING 'WHEN'
COLUMN change_  FORMAT A26 HEADING 'CHANGE'
COLUMN action   FORMAT A22
COLUMN role     FORMAT A11
COLUMN who      FORMAT A16
COLUMN reason   FORMAT A55 WORD_WRAPPED
COLUMN barcode  FORMAT A18
COLUMN message  FORMAT A120 WORD_WRAPPED
COLUMN alert_type FORMAT A18
COLUMN target_role FORMAT A11

/* ======================================================================
   S1  Normal flow
   A new donor gives blood; the lab collects, separates and tests it; the
   bag is cleared automatically (cascade TEST_CLEARANCE), crossmatched for
   Karim (request R4), approved, issued, delivered and transfused.
   ====================================================================== */
PROMPT
PROMPT ################ S1  Normal flow: donor -> bag -> patient ################

DECLARE
    v_centre NUMBER; v_donor NUMBER; v_don NUMBER; v_bag NUMBER;
    v_req NUMBER; v_xm NUMBER; v_tx NUMBER; v_code VARCHAR2(20);
    FUNCTION sid (p_user VARCHAR2) RETURN NUMBER IS
        v NUMBER;
    BEGIN
        SELECT staff_id INTO v FROM staff WHERE username = p_user;
        RETURN v;
    END;
BEGIN
    SELECT facility_id INTO v_centre FROM facilities WHERE licence_no = 'BC-001';
    SELECT r.request_id INTO v_req FROM transfusion_requests r JOIN patients p ON p.patient_id = r.patient_id
    WHERE p.hospital_no = 'DGH-24-0104' AND r.status = 'SAMPLE_COLLECTED';

    pkg_blood_ops.register_donor(sid('desk1'), 'NID2000000001', 'Demo Donor', DATE '1995-05-05', 'M', 'O+',
                                 '01700000001', v_donor);
    pkg_blood_ops.register_donation(sid('desk1'), v_donor, v_centre, v_don);
    pkg_blood_ops.record_collection(sid('lab1'), v_don, 450, 14.1);
    pkg_blood_ops.separate_components(sid('lab2'), v_don, 'RBC');
    FOR t IN (SELECT test_code FROM test_types WHERE is_infectious = 'Y') LOOP
        pkg_blood_ops.record_test_result(sid('lab3'), v_don, t.test_code, 'NEGATIVE');
    END LOOP;
    pkg_blood_ops.record_test_result(sid('lab4'), v_don, 'ABO_RH', 'DONE', 'O+');   -- -> bag cleared

    SELECT donation_code INTO v_code FROM donations WHERE donation_id = v_don;
    SELECT component_id INTO v_bag FROM blood_components WHERE barcode = v_code || '-RBC';
    pkg_blood_ops.perform_crossmatch(sid('lab5'), v_req, v_bag, 'COMPATIBLE', v_xm);
    pkg_blood_ops.approve_crossmatch(sid('lab1'), v_xm, 'O+ to O+, antibody screen negative');
    pkg_blood_ops.issue_components(sid('lab5'), v_req);
    pkg_blood_ops.confirm_delivery(sid('desk3'), v_req);
    pkg_blood_ops.record_transfusion(sid('desk3'), v_req, v_bag, v_tx);
    DBMS_OUTPUT.PUT_LINE('S1: bag ' || v_code || '-RBC went from a new donor to Karim (request ' || v_req || ')');
END;
/

PROMPT --- The new bag's whole life, as recorded by the triggers:
SELECT TO_CHAR(h.changed_at, 'HH24:MI:SS.FF3')            AS when_,
       NVL(h.from_status, '(new)') || ' -> ' || h.to_status AS change_,
       c.action_name AS action, h.acting_role AS role, NVL(s.full_name, '(system)') AS who,
       CASE WHEN c.is_cascade = 'Y' THEN 'automatic, caused by ' ||
            (SELECT p.action_name FROM change_context p WHERE p.context_id = c.parent_context_id) END AS reason
FROM audit_status_history h
JOIN change_context c ON c.context_id = h.context_id
LEFT JOIN staff s     ON s.staff_id = c.staff_id
WHERE h.entity_type = 'COMPONENT' AND h.entity_id = (SELECT MAX(component_id) FROM blood_components)
ORDER BY h.changed_at, h.history_id;

ROLLBACK;

/* ======================================================================
   S2  Look-back
   The lab finds that donation DN1001 is HBV positive after its bags were
   cleared. One result change -> the donation is rejected, every bag from
   it is handled according to its state, the donor is deferred for life,
   and alerts go to the right people. All of it under ONE cause.
   ====================================================================== */
PROMPT
PROMPT ################ S2  Positive test -> look-back cascade ################

DECLARE
    v_lab NUMBER; v_don NUMBER;
BEGIN
    SELECT staff_id INTO v_lab FROM staff WHERE username = 'lab4';
    SELECT donation_id INTO v_don FROM donations WHERE donation_code = 'DN1001';
    pkg_blood_ops.record_test_result(v_lab, v_don, 'HBV', 'POSITIVE', NULL, 'Repeat HBsAg reactive on retest');
END;
/

PROMPT --- Everything the one result change caused (the cascade tree):
SELECT LPAD(' ', 2 * (LEVEL - 1)) || c.action_name AS action, c.acting_role AS role, c.reason,
       (SELECT COUNT(*) FROM audit_log a WHERE a.context_id = c.context_id) AS rows_changed
FROM change_context c
START WITH c.context_id = (SELECT MAX(context_id) FROM change_context WHERE action_name = 'RECORD_TEST_RESULT')
CONNECT BY PRIOR c.context_id = c.parent_context_id;

PROMPT --- New alerts:
SELECT alert_type, target_role, message FROM alerts
WHERE context_id IN (SELECT context_id FROM change_context
                     START WITH context_id = (SELECT MAX(context_id) FROM change_context WHERE action_name = 'RECORD_TEST_RESULT')
                     CONNECT BY PRIOR context_id = parent_context_id);

ROLLBACK;

/* ======================================================================
   S3  Fridge excursion
   A sensor reports 11.0 C in fridge CBC-FR-01 right now. Every bag inside
   that is still in stock goes to quarantine (the admin decides later);
   nothing is destroyed automatically.
   ====================================================================== */
PROMPT
PROMPT ################ S3  Fridge excursion ################

DECLARE
    v_unit NUMBER;
BEGIN
    SELECT unit_id INTO v_unit FROM storage_units WHERE unit_code = 'CBC-FR-01';
    pkg_blood_ops.record_temperature(NULL, v_unit, 11.0);      -- automatic sensor reading
END;
/

PROMPT --- What the excursion cascade did to each bag:
SELECT b.barcode, h.from_status || ' -> ' || h.to_status AS change_, c.reason
FROM audit_status_history h
JOIN change_context c   ON c.context_id = h.context_id
JOIN blood_components b ON b.component_id = h.entity_id
WHERE h.entity_type = 'COMPONENT'
  AND c.context_id = (SELECT MAX(context_id) FROM change_context WHERE action_name = 'TEMP_EXCURSION')
ORDER BY b.barcode;

ROLLBACK;

/* ======================================================================
   S4  Emergency release
   Karim is bleeding; the lab issues O+ red cells without a crossmatch.
   The crossmatch row says NOT_DONE with the reason, the request jumps to
   ISSUED, and TRG_EMERGENCY_RELEASE alerts the lab and the admin.
   ====================================================================== */
PROMPT
PROMPT ################ S4  Emergency release ################

DECLARE
    v_patient NUMBER; v_req NUMBER; v_bag NUMBER;
    FUNCTION sid (p_user VARCHAR2) RETURN NUMBER IS
        v NUMBER;
    BEGIN
        SELECT staff_id INTO v FROM staff WHERE username = p_user;
        RETURN v;
    END;
BEGIN
    SELECT patient_id INTO v_patient FROM patients WHERE hospital_no = 'DGH-24-0104';
    SELECT component_id INTO v_bag FROM blood_components WHERE barcode = 'DN1001-RBC';
    pkg_blood_ops.create_request(sid('desk3'), v_patient, 'Dr. Mahbub Alam', 'RBC', 1, 'EMERGENCY', v_req);
    pkg_blood_ops.emergency_release(sid('lab5'), v_req, v_bag, 'GI bleed, blood pressure falling; no time to crossmatch');
END;
/

PROMPT --- The crossmatch record and the follow-up alerts:
SELECT b.barcode, x.system_check, x.lab_result, x.approval_reason AS reason
FROM crossmatches x JOIN blood_components b ON b.component_id = x.component_id
WHERE x.crossmatch_id = (SELECT MAX(crossmatch_id) FROM crossmatches);
SELECT alert_type, target_role, message FROM alerts WHERE alert_id > (SELECT MAX(alert_id) - 2 FROM alerts);

ROLLBACK;

/* ======================================================================
   S5  Who may do what
   Each attempt is made and its result printed. Forbidden ones are refused
   by the database itself (role check or STATUS_TRANSITIONS).
   ====================================================================== */
PROMPT
PROMPT ################ S5  Role rules ################

DECLARE
    v_bag NUMBER;
    PROCEDURE try (p_label VARCHAR2, p_staff VARCHAR2, p_what VARCHAR2) IS
        v_staff NUMBER;
    BEGIN
        SELECT staff_id INTO v_staff FROM staff WHERE username = p_staff;
        SAVEPOINT before_try;
        CASE p_what
            WHEN 'DISCARD' THEN
                pkg_blood_ops.change_status(v_staff, 'COMPONENT', v_bag, 'DISCARDED', 'trying to discard');
            WHEN 'QUARANTINE' THEN
                pkg_blood_ops.quarantine_component(v_staff, v_bag, 'Clot seen on re-inspection');
            WHEN 'ADMIN_DISCARD' THEN
                pkg_blood_ops.discard_component(v_staff, v_bag, 'Confirmed clotted; destroy');
            WHEN 'EDIT' THEN
                pkg_admin.correct_record(v_staff, 'DONORS', 1, 'PHONE', '01700000000', 'trying to edit');
        END CASE;
        DBMS_OUTPUT.PUT_LINE(RPAD(p_label, 52) || 'ALLOWED');
    EXCEPTION WHEN OTHERS THEN
        ROLLBACK TO before_try;
        DBMS_OUTPUT.PUT_LINE(RPAD(p_label, 52) || 'REFUSED: ' || REGEXP_SUBSTR(SQLERRM, '[^' || CHR(10) || ']+'));
    END;
BEGIN
    SELECT component_id INTO v_bag FROM blood_components WHERE barcode = 'DN1007-RBC';
    try('Lab officer discards an available bag',          'lab1',  'DISCARD');
    try('Front desk quarantines a bag',                   'desk1', 'QUARANTINE');
    try('Front desk edits a donor record',                'desk1', 'EDIT');
    try('Lab officer edits a donor record',               'lab1',  'EDIT');
    try('Lab officer quarantines the bag (takes back)',   'lab1',  'QUARANTINE');
    try('Lab officer discards the quarantined bag',       'lab1',  'DISCARD');
    try('Admin discards the quarantined bag',             'admin', 'ADMIN_DISCARD');
END;
/

PROMPT --- And plain SQL, bypassing the procedures, cannot change a state:
BEGIN
    UPDATE blood_components SET status = 'DISCARDED' WHERE barcode = 'DN1007-PLASMA';
    DBMS_OUTPUT.PUT_LINE('plain UPDATE: ALLOWED');
EXCEPTION WHEN OTHERS THEN
    DBMS_OUTPUT.PUT_LINE('plain UPDATE: REFUSED: ' || REGEXP_SUBSTR(SQLERRM, '[^' || CHR(10) || ']+'));
END;
/

ROLLBACK;
