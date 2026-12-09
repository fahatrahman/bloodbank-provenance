/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : tests/database/test_issue_bags_one_at_a_time.sql
   Purpose : Each bag of a 2-bag request is issued on its own. Checked in
             one transaction that is rolled back (the data is left as it was):
               1. bag 1 passes and is given while bag 2 is not crossmatched yet
               2. the request is not completed after only bag 1
               3. a request with a bag given cannot be cancelled
               4. bag 2 passes -> the request is CROSSMATCH_DONE by itself
               5. bag 2 given -> the request is COMPLETED
               6. a bag that was not passed for the patient cannot be given
   Needs   : a patient with 2 suitable bags of one component in stock
   Run as  : BLOODBANK
   ====================================================================== */
SET SERVEROUTPUT ON FEEDBACK OFF
DECLARE
    v_desk NUMBER; v_lab NUMBER; v_p NUMBER; v_c VARCHAR2(10); v_r NUMBER; v_b1 NUMBER; v_b2 NUMBER; v_s VARCHAR2(20); v_n NUMBER;
    PROCEDURE check_ (p_what VARCHAR2, p_ok BOOLEAN) IS
    BEGIN DBMS_OUTPUT.PUT_LINE(CASE WHEN p_ok THEN 'PASS  ' ELSE 'FAIL  ' END || p_what); END;
    FUNCTION st RETURN VARCHAR2 IS x VARCHAR2(20); BEGIN SELECT status INTO x FROM blood_requests WHERE request_id = v_r; RETURN x; END;
    FUNCTION bs (p NUMBER) RETURN VARCHAR2 IS x VARCHAR2(20); BEGIN SELECT status INTO x FROM blood_bags WHERE bag_id = p; RETURN x; END;
BEGIN
    SELECT staff_id INTO v_desk FROM staff WHERE username = 'desk1';
    SELECT staff_id INTO v_lab  FROM staff WHERE username = 'lab1';
    -- a patient with no open request and 2 suitable bags of one kind
    SELECT patient_id, component INTO v_p, v_c FROM (
        SELECT p.patient_id, b.component, COUNT(*) n FROM patients p, blood_bags b
        WHERE b.status = 'IN_STOCK' AND NVL(pkg_bank.compatible(b.component, b.blood_group, p.blood_group), 'Y') <> 'N'
          AND NOT EXISTS (SELECT 1 FROM blood_requests r WHERE r.patient_id = p.patient_id AND r.status NOT IN ('COMPLETED', 'CANCELLED'))
        GROUP BY p.patient_id, b.component HAVING COUNT(*) >= 2 ORDER BY 3 DESC)
    FETCH FIRST 1 ROW ONLY;
    SELECT MIN(b.bag_id), MAX(b.bag_id) INTO v_b1, v_b2 FROM (
        SELECT b.bag_id FROM blood_bags b, patients p WHERE p.patient_id = v_p AND b.component = v_c AND b.status = 'IN_STOCK'
          AND NVL(pkg_bank.compatible(b.component, b.blood_group, p.blood_group), 'Y') <> 'N'
        ORDER BY b.bag_id FETCH FIRST 2 ROWS ONLY) b;

    pkg_bank.request_blood(v_desk, v_p, v_c, 2, 'ROUTINE', 'Dr. Test', v_r);
    pkg_bank.mark_sample_collected(v_lab, v_r);
    pkg_bank.crossmatch_bag(v_lab, v_r, v_b1, 'COMPATIBLE');
    pkg_bank.give_bag(v_lab, v_r, v_b1);
    check_('1 bag 1 given on its own -> TRANSFUSED', bs(v_b1) = 'TRANSFUSED');
    check_('2 request not completed after 1 of 2 (now ' || st || ')', st = 'CROSSMATCHING');
    BEGIN
        pkg_bank.cancel_request(v_desk, v_r, 'Test: try to cancel');
        check_('3 cancel refused once a bag is given', FALSE);
    EXCEPTION WHEN OTHERS THEN check_('3 cancel refused once a bag is given', SQLCODE = -20120);
    END;
    BEGIN
        pkg_bank.give_bag(v_lab, v_r, v_b2);
        check_('6 a bag not passed for the patient cannot be given', FALSE);
    EXCEPTION WHEN OTHERS THEN check_('6 a bag not passed for the patient cannot be given', SQLCODE = -20144);
    END;
    pkg_bank.crossmatch_bag(v_lab, v_r, v_b2, 'COMPATIBLE');
    check_('4 bag 2 passed -> CROSSMATCH_DONE (now ' || st || ')', st = 'CROSSMATCH_DONE');
    pkg_bank.give_bag(v_lab, v_r, v_b2);
    check_('5 bag 2 given -> request COMPLETED (now ' || st || ')', st = 'COMPLETED' AND bs(v_b2) = 'TRANSFUSED');
    SELECT COUNT(*) INTO v_n FROM transfusions WHERE request_id = v_r;
    check_('  two separate transfusions recorded', v_n = 2);
EXCEPTION WHEN OTHERS THEN DBMS_OUTPUT.PUT_LINE('ERROR ' || SQLERRM || ' ' || DBMS_UTILITY.FORMAT_ERROR_BACKTRACE);
END;
/
ROLLBACK;
EXIT
