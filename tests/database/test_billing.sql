/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : tests/database/test_billing.sql
   Purpose : Billing rules, checked inside one transaction that is rolled
             back at the end (the data is left as it was):
               1. a request is saved with a PAID payment (1 platelet bag = Tk 1,355)
               2. cancelled before the crossmatch is done -> REFUNDED
               3. more bags than the stock allows -> refused (ORA-20150)
               4. cancelled after the crossmatch is done -> NOT_REFUNDED
               5. every payment change is in AUDIT_LOG
   Needs   : at least one platelet bag in stock for some patient
   Run as  : BLOODBANK
   ====================================================================== */
SET SERVEROUTPUT ON FEEDBACK OFF
DECLARE
    -- v_bag holds the lab officer, v_t the bag tried
    v_desk NUMBER; v_p NUMBER; v_r NUMBER; v_r2 NUMBER; v_s VARCHAR2(20); v_t NUMBER; v_bag NUMBER;
    v_p3 NUMBER; v_c3 VARCHAR2(10);
BEGIN
    SELECT staff_id INTO v_desk FROM staff WHERE username = 'desk1';
    -- a patient with no open request and platelets in stock for them
    SELECT MIN(p.patient_id) INTO v_p FROM patients p
    WHERE NOT EXISTS (SELECT 1 FROM blood_requests r WHERE r.patient_id = p.patient_id AND r.status NOT IN ('COMPLETED','CANCELLED'))
      AND EXISTS (SELECT 1 FROM blood_bags b WHERE b.component = 'PLATELETS' AND b.status = 'IN_STOCK' AND NVL(pkg_bank.compatible('PLATELETS', b.blood_group, p.blood_group), 'Y') <> 'N');
    pkg_bank.request_blood(v_desk, v_p, 'PLATELETS', 1, 'ROUTINE', 'Dr. Test', v_r);
    SELECT status, total_amount INTO v_s, v_t FROM payments WHERE request_id = v_r;
    DBMS_OUTPUT.PUT_LINE('1 paid: ' || v_s || ' ' || v_t || CASE WHEN v_s='PAID' AND v_t=1355 THEN '  OK' ELSE '  FAIL' END);
    pkg_bank.cancel_request(v_desk, v_r, 'Patient went home');
    SELECT status INTO v_s FROM payments WHERE request_id = v_r;
    DBMS_OUTPUT.PUT_LINE('2 cancel before crossmatch: ' || v_s || CASE WHEN v_s='REFUNDED' THEN '  OK' ELSE '  FAIL' END);
    -- a patient and kind of blood with fewer than 10 suitable bags in stock
    -- (10 is the most one request may ask for)
    SELECT p.patient_id, c.component INTO v_p3, v_c3
    FROM patients p
    CROSS JOIN (SELECT 'RBC' component FROM dual UNION ALL SELECT 'PLASMA' FROM dual
                UNION ALL SELECT 'PLATELETS' FROM dual) c
    WHERE p.blood_group IS NOT NULL
      AND (SELECT COUNT(*) FROM blood_bags b
           WHERE b.component = c.component AND b.status = 'IN_STOCK'
             AND NVL(pkg_bank.compatible(c.component, b.blood_group, p.blood_group), 'Y') <> 'N') < 10
    ORDER BY p.patient_id FETCH FIRST 1 ROW ONLY;
    BEGIN
        pkg_bank.request_blood(v_desk, v_p3, v_c3, 10, 'ROUTINE', 'Dr. Test', v_r2);
        DBMS_OUTPUT.PUT_LINE('3 too many bags: FAIL (accepted)');
    EXCEPTION WHEN OTHERS THEN
        DBMS_OUTPUT.PUT_LINE('3 too many bags refused: ' || SQLERRM || CASE WHEN SQLCODE=-20150 THEN '  OK' ELSE '  FAIL' END);
    END;
    -- cancel after the crossmatch is done: not refunded
    pkg_bank.request_blood(v_desk, v_p, 'PLATELETS', 1, 'ROUTINE', 'Dr. Test', v_r2);
    SELECT staff_id INTO v_bag FROM staff WHERE username = 'lab1';
    pkg_bank.mark_sample_collected(v_bag, v_r2);
    pkg_bank.start_crossmatch(v_bag, v_r2);
    SELECT MIN(b.bag_id) INTO v_t FROM blood_bags b, patients p WHERE p.patient_id = v_p AND b.component = 'PLATELETS'
      AND b.status = 'IN_STOCK' AND NVL(pkg_bank.compatible('PLATELETS', b.blood_group, p.blood_group), 'Y') <> 'N';
    pkg_bank.crossmatch_bag(v_bag, v_r2, v_t, 'COMPATIBLE');
    pkg_bank.finish_crossmatch(v_bag, v_r2);
    SELECT status INTO v_s FROM blood_requests WHERE request_id = v_r2; DBMS_OUTPUT.PUT_LINE('  request now: ' || v_s);
    pkg_bank.cancel_request(v_desk, v_r2, 'Family moved hospital');
    SELECT status INTO v_s FROM payments WHERE request_id = v_r2;
    DBMS_OUTPUT.PUT_LINE('4 cancel after crossmatch: ' || v_s || CASE WHEN v_s='NOT_REFUNDED' THEN '  OK' ELSE '  FAIL' END);
    SELECT COUNT(*) INTO v_t FROM audit_log WHERE table_name = 'PAYMENTS';
    DBMS_OUTPUT.PUT_LINE('5 audit rows for PAYMENTS: ' || v_t || CASE WHEN v_t >= 4 THEN '  OK' ELSE '  FAIL' END);
EXCEPTION WHEN OTHERS THEN DBMS_OUTPUT.PUT_LINE('ERROR ' || SQLERRM || ' ' || DBMS_UTILITY.FORMAT_ERROR_BACKTRACE);
END;
/
ROLLBACK;
SELECT COUNT(*) AS payments_after_rollback FROM payments;
EXIT
