/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : tests/database/test_staff_role_permissions.sql
   Purpose : Proves that ORACLE (not only the web app) keeps each kind of
             staff to its own actions. Run once per account, connected
             through BB_APP as a proxy (scripts/test_staff_role_permissions.ps1):
               bb_app[bb_desk], bb_app[bb_lab], bb_app[bb_admin], bb_app
             Each account tries every package, a direct INSERT and a read.
             "allowed"  = the call reached PKG_BANK (a business error such
                          as "donor -1 does not exist" is fine)
             "refused"  = Oracle stopped it: PLS-00201 (ORA-06550), or
                          ORA-01031 / ORA-41900 (23ai: missing privilege) /
                          ORA-00942 for direct table access
             Everything is rolled back.
   ====================================================================== */

SET SERVEROUTPUT ON SIZE UNLIMITED
SET FEEDBACK OFF
ALTER SESSION SET CURRENT_SCHEMA = BLOODBANK;

DECLARE
    acct   VARCHAR2(30) := SYS_CONTEXT('USERENV', 'SESSION_USER');
    passed NUMBER := 0; failed NUMBER := 0;
    desk1  NUMBER; lab1 NUMBER; adm NUMBER;

    FUNCTION try (p_sql VARCHAR2) RETURN NUMBER IS
    BEGIN
        EXECUTE IMMEDIATE p_sql;
        RETURN 0;
    EXCEPTION WHEN OTHERS THEN
        RETURN SQLCODE;
    END;
    PROCEDURE expect (p_what VARCHAR2, p_code NUMBER, p_allowed BOOLEAN) IS
        v_refused BOOLEAN := p_code IN (-6550, -1031, -942, -41900);
        v_ok      BOOLEAN := (p_allowed AND NOT v_refused) OR (NOT p_allowed AND v_refused);
    BEGIN
        IF v_ok THEN passed := passed + 1; ELSE failed := failed + 1; END IF;
        DBMS_OUTPUT.PUT_LINE(CASE WHEN v_ok THEN 'PASS  ' ELSE 'FAIL  ' END || RPAD(acct, 9) ||
            RPAD(p_what, 34) || CASE WHEN p_allowed THEN 'allowed' ELSE 'refused' END ||
            ' (code ' || p_code || ')');
    END;
    FUNCTION is_ (p_list VARCHAR2) RETURN BOOLEAN IS
    BEGIN
        RETURN INSTR(',' || p_list || ',', ',' || acct || ',') > 0;
    END;
BEGIN
    -- staff ids (BB_APP may read STAFF too: it signs people in)
    EXECUTE IMMEDIATE q'[SELECT MAX(CASE username WHEN 'desk1' THEN staff_id END),
                                MAX(CASE username WHEN 'lab1' THEN staff_id END),
                                MAX(CASE username WHEN 'admin' THEN staff_id END) FROM staff]'
        INTO desk1, lab1, adm;

    expect('PKG_DESK.check_in_donor',  try('BEGIN pkg_desk.check_in_donor(' || desk1 || ', -1); END;'),
           is_('BB_DESK,BB_ADMIN'));
    expect('PKG_LAB.start_testing',    try('BEGIN pkg_lab.start_testing(' || lab1 || ', -1); END;'),
           is_('BB_LAB,BB_ADMIN'));
    expect('PKG_ADMIN.release_bag',    try('BEGIN pkg_admin.release_bag(' || adm || ', -1, ''test''); END;'),
           is_('BB_ADMIN'));
    expect('PKG_BANK (behind the doors)', try('BEGIN pkg_bank.start_testing(' || lab1 || ', -1); END;'),
           FALSE);
    expect('PKG_PROVENANCE.set_context', try('BEGIN pkg_provenance.set_context(' || adm || ', ''X'', ''x''); END;'),
           is_('BB_ADMIN'));
    expect('INSERT INTO donors',       try(q'[INSERT INTO donors (national_id, full_name, date_of_birth, sex, eligibility)
                                              VALUES ('9', 'X', DATE '1990-01-01', 'M', 'ELIGIBLE')]'),
           FALSE);
    expect('UPDATE blood_bags',        try(q'[UPDATE blood_bags SET status = 'IN_STOCK' WHERE 1 = 0]'), FALSE);
    expect('SELECT from donors',       try('SELECT COUNT(*) FROM donors'), is_('BB_DESK,BB_LAB,BB_ADMIN'));

    DBMS_OUTPUT.PUT_LINE('---');
    DBMS_OUTPUT.PUT_LINE(acct || ': ' || passed || ' passed, ' || failed || ' failed');
    ROLLBACK;
END;
/
EXIT
