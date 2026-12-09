/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : tests/database/test_cascade_followups.sql
   Purpose : Fires every automatic follow-up (cascade) on the sample data
             and checks the result AND the provenance it leaves (each
             automatic change points to the action that caused it).
             Everything is rolled back: the data is unchanged afterwards.
   Run as  : BLOODBANK, after install.sql
               sqlplus bloodbank@localhost:1521/freepdb1 @tests/database/test_cascade_followups.sql
   Output  : one PASS / FAIL line per check, then a total.
   ====================================================================== */

SET SERVEROUTPUT ON SIZE UNLIMITED
SET FEEDBACK OFF

DECLARE
    desk NUMBER; lab NUMBER; adm NUMBER;
    passed NUMBER := 0; failed NUMBER := 0;
    d NUMBER; dn NUMBER; dn_e NUMBER; b_e NUMBER; p NUMBER; r NUMBER; t NUMBER; b NUMBER; b2 NUMBER; x NUMBER; c NUMBER;

    PROCEDURE check_ (p_name VARCHAR2, p_ok BOOLEAN) IS
    BEGIN
        IF p_ok THEN passed := passed + 1; DBMS_OUTPUT.PUT_LINE('PASS  ' || p_name);
        ELSE failed := failed + 1; DBMS_OUTPUT.PUT_LINE('FAIL  ' || p_name); END IF;
    END;
    FUNCTION bag_status (p_id NUMBER) RETURN VARCHAR2 IS v VARCHAR2(20);
    BEGIN SELECT status INTO v FROM blood_bags WHERE bag_id = p_id; RETURN v; END;
    FUNCTION req_status (p_id NUMBER) RETURN VARCHAR2 IS v VARCHAR2(20);
    BEGIN SELECT status INTO v FROM blood_requests WHERE request_id = p_id; RETURN v; END;
    FUNCTION don_status (p_id NUMBER) RETURN VARCHAR2 IS v VARCHAR2(20);
    BEGIN SELECT status INTO v FROM donations WHERE donation_id = p_id; RETURN v; END;
    FUNCTION bag_of (p_code VARCHAR2) RETURN NUMBER IS v NUMBER;
    BEGIN SELECT bag_id INTO v FROM blood_bags WHERE barcode = p_code; RETURN v; END;
    -- the last status change of an entity was automatic and has a cause
    FUNCTION caused (p_entity VARCHAR2, p_id NUMBER, p_action VARCHAR2) RETURN BOOLEAN IS v NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v FROM status_history h JOIN change_context cc ON cc.context_id = h.context_id
        WHERE h.entity = p_entity AND h.entity_id = p_id AND cc.action_name = p_action
          AND cc.is_automatic = 'Y' AND cc.parent_context_id IS NOT NULL;
        RETURN v > 0;
    END;
BEGIN
    SELECT staff_id INTO desk FROM staff WHERE username = 'desk1';
    SELECT staff_id INTO lab  FROM staff WHERE username = 'lab1';
    SELECT staff_id INTO adm  FROM staff WHERE username = 'admin';

    -- 1. all six results negative -> PASSED, bags -> IN_STOCK
    pkg_bank.register_donor(desk, '3000000001', 'Test Donor A', DATE '1990-01-01', 'M', 'A+', NULL, d);
    pkg_bank.collect_blood(lab, d, 450, 14, 65, 120, 80, 72, 36.8, 'Y', 'RBC,PLASMA', dn);
    pkg_bank.start_testing(lab, dn);
    pkg_bank.record_tests(lab, dn, 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'A+');
    SELECT bag_id INTO b FROM blood_bags WHERE donation_id = dn AND component = 'RBC';
    check_('screening: all negative -> donation PASSED', don_status(dn) = 'PASSED' AND caused('DONATION', dn, 'SCREENING_DECISION'));
    check_('passed donation -> bags IN_STOCK', bag_status(b) = 'IN_STOCK' AND caused('BAG', b, 'BAGS_TO_STOCK'));

    -- 2. crossmatch COMPATIBLE -> bag RESERVED
    pkg_bank.register_patient(desk, 'H-T1', 'Test Patient', DATE '1980-01-01', 'F', 'AB+', 'ICU', p);
    pkg_bank.request_blood(desk, p, 'RBC', 1, 'URGENT', 'Dr. Test', r);
    pkg_bank.mark_sample_collected(lab, r);
    pkg_bank.start_crossmatch(lab, r);
    pkg_bank.crossmatch_bag(lab, r, b, 'COMPATIBLE');
    check_('compatible crossmatch -> bag RESERVED', bag_status(b) = 'RESERVED' AND caused('BAG', b, 'BAG_RESERVED'));

    -- 3. cancel -> kept bags released to stock
    pkg_bank.cancel_request(desk, r, 'Test: patient discharged');
    check_('cancelled request -> kept bag back IN_STOCK', bag_status(b) = 'IN_STOCK' AND caused('BAG', b, 'RESERVATION_RELEASED'));

    -- 4. issue + give -> TRANSFUSED, request COMPLETED
    pkg_bank.request_blood(desk, p, 'RBC', 1, 'URGENT', 'Dr. Test', r);
    pkg_bank.mark_sample_collected(lab, r);
    pkg_bank.start_crossmatch(lab, r);
    pkg_bank.crossmatch_bag(lab, r, b, 'COMPATIBLE');
    check_('last bag needed passed -> request CROSSMATCH_DONE by itself',
           req_status(r) = 'CROSSMATCH_DONE' AND caused('REQUEST', r, 'CROSSMATCH_COMPLETE'));
    pkg_bank.finish_crossmatch(lab, r);          -- already done: nothing more to do
    pkg_bank.issue_blood(lab, r);
    pkg_bank.record_transfusion(desk, r, b, t);
    check_('transfusion -> bag TRANSFUSED', bag_status(b) = 'TRANSFUSED' AND caused('BAG', b, 'BAG_GIVEN'));
    check_('last bag given -> request COMPLETED', req_status(r) = 'COMPLETED' AND caused('REQUEST', r, 'BAG_GIVEN'));

    -- 4b. short path: results entered straight away, first crossmatch starts
    --     the crossmatch, give_blood sends and gives in one step
    pkg_bank.register_donor(desk, '3000000005', 'Test Donor E', DATE '1990-01-01', 'M', 'O-', NULL, d);
    pkg_bank.collect_blood(lab, d, 450, 14, 65, 120, 80, 72, 36.8, 'Y', 'RBC', dn_e);
    pkg_bank.record_tests(lab, dn_e, 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'O-');
    SELECT bag_id INTO b_e FROM blood_bags WHERE donation_id = dn_e;
    check_('results without a start step -> PASSED, bag IN_STOCK', don_status(dn_e) = 'PASSED' AND bag_status(b_e) = 'IN_STOCK');
    pkg_bank.request_blood(desk, p, 'RBC', 1, 'URGENT', 'Dr. Test', x);
    pkg_bank.mark_sample_collected(lab, x);
    pkg_bank.crossmatch_bag(lab, x, b_e, 'COMPATIBLE');
    pkg_bank.give_blood(lab, x);
    check_('give_blood -> bag TRANSFUSED, request COMPLETED', bag_status(b_e) = 'TRANSFUSED' AND req_status(x) = 'COMPLETED');

    -- 6. passed donation failed later -> quarantine, recall, notify, defer donor, reopen request
    SELECT donation_id INTO x FROM donations WHERE donation_code = 'DN1006';
    pkg_bank.fail_donation(lab, x, 'Test: donor reported illness');
    check_('late failure -> reserved bag QUARANTINED', bag_status(bag_of('DN1006-RBC')) = 'QUARANTINED');
    check_('late failure -> stock bag QUARANTINED', bag_status(bag_of('DN1006-PLASMA')) = 'QUARANTINED'
           AND caused('BAG', bag_of('DN1006-PLASMA'), 'DONATION_FAILED'));
    SELECT COUNT(*) INTO x FROM donors d JOIN donations dn ON dn.donor_id = d.donor_id
    WHERE dn.donation_code = 'DN1006' AND d.eligibility = 'DEFERRED';
    check_('late failure -> donor DEFERRED', x = 1);
    b := bag_of('DN1006-RBC');
    SELECT COUNT(*) INTO x FROM blood_requests rq JOIN crossmatches cm ON cm.request_id = rq.request_id
    WHERE cm.bag_id = b AND rq.status = 'CROSSMATCHING';
    check_('withdrawn kept bag -> request back to CROSSMATCHING', x = 1);

    -- 7. a positive result on a donation being tested -> FAILED, bags DISCARDED at once
    pkg_bank.register_donor(desk, '3000000002', 'Test Donor B', DATE '1990-01-01', 'F', 'O+', NULL, d);
    pkg_bank.collect_blood(lab, d, 450, 14, 65, 120, 80, 72, 36.8, 'Y', 'RBC', dn);
    pkg_bank.start_testing(lab, dn);
    pkg_bank.record_tests(lab, dn, 'POSITIVE', NULL, NULL, NULL, NULL, NULL);
    SELECT bag_id INTO b FROM blood_bags WHERE donation_id = dn;
    check_('positive result -> donation FAILED, bag DISCARDED', don_status(dn) = 'FAILED' AND bag_status(b) = 'DISCARDED');

    -- 8. a corrected result fails a passed donation
    SELECT donation_id INTO dn FROM donations WHERE donation_code = 'DN1001';
    pkg_bank.record_tests(lab, dn, NULL, NULL, 'POSITIVE', NULL, NULL, NULL, 'Test: re-test');
    check_('corrected positive -> passed donation FAILED', don_status(dn) = 'FAILED');
    SELECT COUNT(*) INTO x FROM test_result_audit
    WHERE test_name = 'HCV' AND old_result = 'NEGATIVE' AND new_result = 'POSITIVE';
    check_('corrected result -> TEST_RESULT_AUDIT row', x >= 1);

    -- 9. fridge out of range -> usable bags inside quarantined
    pkg_bank.register_donor(desk, '3000000003', 'Test Donor C', DATE '1990-01-01', 'F', 'B+', NULL, d);
    pkg_bank.collect_blood(lab, d, 450, 14, 65, 120, 80, 72, 36.8, 'Y', 'RBC', dn);
    pkg_bank.start_testing(lab, dn);
    pkg_bank.record_tests(lab, dn, 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'B+');
    SELECT bag_id INTO b FROM blood_bags WHERE donation_id = dn;
    SELECT unit_id INTO x FROM storage_units WHERE unit_code = 'FR-01';
    pkg_bank.record_temperature(lab, x, 12);
    check_('fridge too warm -> bag QUARANTINED', bag_status(b) = 'QUARANTINED' AND caused('BAG', b, 'FRIDGE_FAULT'));

    -- 9b. a donor who fails the health check is turned away: nothing is collected
    SELECT COUNT(*) INTO c FROM donations;
    pkg_bank.register_donor(desk, '3000000004', 'Test Donor D', DATE '1990-01-01', 'M', 'O+', NULL, d);
    BEGIN
        pkg_bank.collect_blood(lab, d, 450, 14, 65, 120, 80, 72, 38.2, 'Y', 'RBC', dn);   -- fever
        x := 0;
    EXCEPTION WHEN OTHERS THEN x := SQLCODE;
    END;
    SELECT COUNT(*) - c INTO c FROM donations;
    check_('fever at the health check -> refused, no donation', x = -20125 AND c = 0);

    -- 9c. a returning donor who gave blood today cannot be sent to the lab again
    SELECT donor_id INTO x FROM donations WHERE donation_code = 'DN1014';
    BEGIN
        pkg_bank.check_in_donor(desk, x);
        c := 0;
    EXCEPTION WHEN OTHERS THEN c := SQLCODE;
    END;
    check_('returning donor too soon -> check-in refused', c = -20124);

    -- 9d. a crossmatch corrected: new revision, the old one kept, the bag back
    --     in stock, and the inputs of both decisions frozen
    pkg_bank.register_donor(desk, '3000000006', 'Test Donor F', DATE '1990-01-01', 'F', 'A+', NULL, d);
    pkg_bank.collect_blood(lab, d, 450, 14, 65, 120, 80, 72, 36.8, 'Y', 'RBC', dn);
    pkg_bank.start_testing(lab, dn);
    pkg_bank.record_tests(lab, dn, 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'A+');
    SELECT bag_id INTO b FROM blood_bags WHERE donation_id = dn;
    pkg_bank.register_patient(desk, 'H-T9', 'Test Patient 9', DATE '1980-01-01', 'F', 'A+', 'ICU', p);
    pkg_bank.request_blood(desk, p, 'RBC', 1, 'ROUTINE', 'Dr. Test', r);
    pkg_bank.mark_sample_collected(lab, r);
    pkg_bank.crossmatch_bag(lab, r, b, 'COMPATIBLE');
    pkg_bank.finish_crossmatch(lab, r);
    SELECT crossmatch_id INTO x FROM crossmatches WHERE request_id = r AND bag_id = b;
    pkg_bank.correct_crossmatch(lab, x, 'INCOMPATIBLE', 'Repeat test showed agglutination');
    SELECT COUNT(*) INTO c FROM crossmatches WHERE request_id = r AND bag_id = b;
    SELECT COUNT(*) INTO t FROM v_crossmatch_now WHERE request_id = r AND bag_id = b
      AND result = 'INCOMPATIBLE' AND revision_no = 2 AND supersedes_id = x;
    check_('corrected crossmatch -> new revision, first one kept', c = 2 AND t = 1);
    check_('corrected to incompatible -> bag IN_STOCK, request CROSSMATCHING',
           bag_status(b) = 'IN_STOCK' AND req_status(r) = 'CROSSMATCHING' AND caused('BAG', b, 'RESERVATION_RELEASED'));
    SELECT COUNT(*) INTO c FROM decision_inputs
    WHERE decision = 'CROSSMATCH' AND bag_id = b AND request_id = r
      AND ((revision_no = 1 AND outcome = 'COMPATIBLE' AND JSON_VALUE(inputs, '$.bag_status') = 'IN_STOCK')
        OR (revision_no = 2 AND outcome = 'INCOMPATIBLE' AND JSON_VALUE(inputs, '$.replaces_result') = 'COMPATIBLE'));
    check_('both crossmatch decisions keep their frozen inputs', c = 2);
    BEGIN
        pkg_bank.correct_crossmatch(lab, x, 'INCOMPATIBLE', 'again');
        c := 0;
    EXCEPTION WHEN OTHERS THEN c := SQLCODE;
    END;
    check_('correcting a replaced crossmatch -> refused', c = -20141);
    SELECT COUNT(*) INTO c FROM decision_inputs
    WHERE decision = 'SCREENING' AND donation_id = dn AND outcome = 'PASSED'
      AND JSON_VALUE(inputs, '$.tests.HIV') = 'NEGATIVE' AND JSON_VALUE(inputs, '$.health_check.hemoglobin') = '14';
    SELECT COUNT(*) INTO t FROM transfusions tr
    WHERE NOT EXISTS (SELECT 1 FROM decision_inputs i WHERE i.decision = 'ISSUE' AND i.transfusion_id = tr.transfusion_id);
    check_('screening and issue decisions keep their inputs', c = 1 AND t = 0);
    BEGIN
        UPDATE decision_inputs SET outcome = 'X' WHERE ROWNUM = 1;
        c := 0;
    EXCEPTION WHEN OTHERS THEN c := SQLCODE;
    END;
    check_('decision inputs are append-only', c = -20020);

    -- 10. every automatic context has a cause, and the hash chain still holds
    SELECT COUNT(*) INTO x FROM change_context WHERE is_automatic = 'Y' AND parent_context_id IS NULL;
    check_('every automatic change has a parent action', x = 0);
    check_('audit hash chain intact', pkg_provenance.verify_audit_chain = 0);

    DBMS_OUTPUT.PUT_LINE('---');
    DBMS_OUTPUT.PUT_LINE(passed || ' passed, ' || failed || ' failed');
    ROLLBACK;
EXCEPTION WHEN OTHERS THEN
    DBMS_OUTPUT.PUT_LINE('ERROR ' || SQLERRM);
    DBMS_OUTPUT.PUT_LINE(DBMS_UTILITY.FORMAT_ERROR_BACKTRACE);
    ROLLBACK;
END;
/
