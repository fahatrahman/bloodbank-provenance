/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/seed/13_sample_data.sql
   Purpose : Demo data, entered ONLY through PKG_BANK, exactly as the
             staff would through the web app. So every row already has
             its full provenance (who, role, why, before/after, causes).

   The stories in the data
   -----------------------
     DN1001  Rahim (O+)      passed; red cells given to Abdul Malek, plasma in stock
     DN1002  Karim (A+)      hepatitis B positive -> failed, all bags discarded,
                             donor deferred
     DN1003  Salma (B+)      passed; red cells GIVEN to Hasan Ali, platelets SENT
                             to Shirin's ward, plasma in stock. Then the lab marks
                             it FAILED (donor diagnosed later):
                               plasma -> quarantined, platelets -> recalled,
                               given red cells -> doctor must be told (alert)
     DN1004  Nusrat (O-)     passed, then a re-test result shows malaria ->
                             failed automatically, bags quarantined
     DN1005  Imran (AB+)     passed; red cells given to Shirin
     DN1006  Ayesha (A-)     passed; red cells moved to fridge FR-02, which read
                             9 C -> quarantined; the admin checked and released it
     DN1007  Jamal (O+)      being tested (2 of 6 results in)
     DN1008  Rina (B-)       collected, waiting for tests
     DN1009-14 six more donors, all passed: the starting stock
   Requests: completed, issued then recalled (back to crossmatching), being
   crossmatched, sample collected, waiting for the sample, cancelled.
   Run as  : BLOODBANK (called by database/install.sql)
   ====================================================================== */

PROMPT --- 13: sample data

DECLARE
    desk1 NUMBER; desk2 NUMBER; lab1 NUMBER; lab2 NUMBER; adm NUMBER;
    d1 NUMBER; d2 NUMBER; d3 NUMBER; d4 NUMBER; d5 NUMBER; d6 NUMBER; d7 NUMBER; d8 NUMBER; d9 NUMBER;
    p1 NUMBER; p2 NUMBER; p3 NUMBER; p4 NUMBER; p5 NUMBER;
    dn1 NUMBER; dn2 NUMBER; dn3 NUMBER; dn4 NUMBER; dn5 NUMBER; dn6 NUMBER; dn7 NUMBER; dn8 NUMBER;
    r1 NUMBER; r2 NUMBER; r3 NUMBER; r4 NUMBER; r5 NUMBER; r6 NUMBER; r7 NUMBER; r8 NUMBER;
    t NUMBER;
    x NUMBER;

    FUNCTION staff_id (p_user VARCHAR2) RETURN NUMBER IS
        v NUMBER;
    BEGIN
        SELECT staff_id INTO v FROM staff WHERE username = p_user;
        RETURN v;
    END;

    FUNCTION bag (p_donation NUMBER, p_comp VARCHAR2) RETURN NUMBER IS
        v NUMBER;
    BEGIN
        SELECT bag_id INTO v FROM blood_bags WHERE donation_id = p_donation AND component = p_comp;
        RETURN v;
    END;

    FUNCTION unit (p_code VARCHAR2) RETURN NUMBER IS
        v NUMBER;
    BEGIN
        SELECT unit_id INTO v FROM storage_units WHERE unit_code = p_code;
        RETURN v;
    END;

    -- collect, start testing, enter all six results as negative
    PROCEDURE collect_and_pass (p_lab NUMBER, p_donor NUMBER, p_hb NUMBER, p_comps VARCHAR2,
                                p_group VARCHAR2, o_donation OUT NUMBER) IS
    BEGIN
        pkg_bank.collect_blood(p_lab, p_donor, 450, p_hb, 58 + p_hb, 118, 76, 74, 36.7, 'Y', p_comps, o_donation);
        pkg_bank.start_testing(p_lab, o_donation);
        pkg_bank.record_tests(p_lab, o_donation, 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', p_group);
    END;

    -- request -> sample -> crossmatch the given bag -> done -> issued
    PROCEDURE request_and_issue (p_patient NUMBER, p_comp VARCHAR2, p_bag NUMBER, p_urgency VARCHAR2,
                                 p_doctor VARCHAR2, o_request OUT NUMBER) IS
    BEGIN
        pkg_bank.request_blood(desk1, p_patient, p_comp, 1, p_urgency, p_doctor, o_request);
        pkg_bank.mark_sample_collected(lab1, o_request);
        pkg_bank.start_crossmatch(lab1, o_request);
        pkg_bank.crossmatch_bag(lab1, o_request, p_bag, 'COMPATIBLE');
        pkg_bank.finish_crossmatch(lab1, o_request);
        pkg_bank.issue_blood(lab1, o_request);
    END;
BEGIN
    desk1 := staff_id('desk1'); desk2 := staff_id('desk2');
    lab1  := staff_id('lab1');  lab2  := staff_id('lab2');
    adm   := staff_id('admin');

    -- ---------------------------------------------------------- front desk: people
    pkg_bank.register_donor(desk1, '1990123456', 'Rahim Uddin',     DATE '1990-03-14', 'M', 'O+',  '01711000001', d1);
    pkg_bank.register_donor(desk1, '1988234567', 'Karim Ahmed',     DATE '1988-07-02', 'M', 'A+',  '01711000002', d2);
    pkg_bank.register_donor(desk2, '1995345678', 'Salma Begum',     DATE '1995-11-21', 'F', 'B+',  '01711000003', d3);
    pkg_bank.register_donor(desk1, '1992456789', 'Nusrat Jahan',    DATE '1992-01-09', 'F', 'O-',  '01711000004', d4);
    pkg_bank.register_donor(desk2, '1985567890', 'Imran Hossain',   DATE '1985-05-30', 'M', 'AB+', '01711000005', d5);
    pkg_bank.register_donor(desk1, '1998678901', 'Ayesha Siddiqua', DATE '1998-09-17', 'F', 'A-',  '01711000006', d6);
    pkg_bank.register_donor(desk2, '1993789012', 'Jamal Khan',      DATE '1993-12-05', 'M', 'O+',  '01711000007', d7);
    pkg_bank.register_donor(desk1, '1996890123', 'Rina Das',        DATE '1996-04-26', 'F', 'B-',  '01711000008', d8);
    pkg_bank.register_donor(desk2, '1991901234', 'Mahmud Hasan',    DATE '1991-08-08', 'M', NULL,  '01711000009', d9);

    pkg_bank.register_patient(desk1, 'H-1001', 'Abdul Malek',   DATE '1960-02-11', 'M', 'O+',  'Surgery',   p1);
    pkg_bank.register_patient(desk1, 'H-1002', 'Fatema Khatun', DATE '1975-08-23', 'F', 'A+',  'Medicine',  p2);
    pkg_bank.register_patient(desk2, 'H-1003', 'Hasan Ali',     DATE '1982-06-04', 'M', 'B+',  'ICU',       p3);
    pkg_bank.register_patient(desk2, 'H-1004', 'Shirin Akter',  DATE '1994-10-15', 'F', 'AB+', 'Maternity', p4);
    pkg_bank.register_patient(desk1, 'H-1005', 'Kamal Hossain', DATE '1970-01-28', 'M', 'O+',  'Emergency', p5);

    -- a corrected phone number (shows an UPDATE with a reason in the audit)
    pkg_bank.update_donor(desk2, d3, 'Salma Begum', 'B+', '01811000003', 'Donor gave a new phone number');

    -- ---------------------------------------------------------- lab: donations
    collect_and_pass(lab1, d1, 14.2, 'RBC,PLASMA', 'O+', dn1);                     -- DN1001

    pkg_bank.collect_blood(lab1, d2, 450, 13.8, 61, 124, 80, 78, 36.8, 'Y', 'RBC,PLASMA,PLATELETS', dn2);       -- DN1002
    pkg_bank.start_testing(lab2, dn2);
    pkg_bank.record_tests(lab2, dn2, 'NEGATIVE', 'POSITIVE', NULL, NULL, NULL, NULL);  -- fails at once

    collect_and_pass(lab2, d3, 13.1, 'RBC,PLASMA,PLATELETS', 'B+', dn3);           -- DN1003
    collect_and_pass(lab1, d4, 15.0, 'RBC,PLASMA', 'O-', dn4);                     -- DN1004
    collect_and_pass(lab1, d5, 14.6, 'RBC,PLASMA', 'AB+', dn5);                    -- DN1005
    collect_and_pass(lab2, d6, 12.9, 'RBC,PLASMA', 'A-', dn6);                     -- DN1006

    pkg_bank.collect_blood(lab2, d7, 450, 14.0, 72, 130, 84, 70, 36.6, 'Y', 'RBC,PLASMA,PLATELETS', dn7);       -- DN1007
    pkg_bank.start_testing(lab2, dn7);
    pkg_bank.record_tests(lab2, dn7, 'NEGATIVE', 'NEGATIVE', NULL, NULL, NULL, NULL);

    pkg_bank.collect_blood(lab1, d8, 450, 13.4, 54, 112, 72, 80, 36.9, 'Y', 'RBC,PLASMA', dn8);                 -- DN1008

    -- ---------------------------------------------------------- patients get blood
    request_and_issue(p1, 'RBC', bag(dn1, 'RBC'), 'URGENT', 'Dr. Kabir', r1);       -- Abdul <- DN1001
    pkg_bank.record_transfusion(desk1, r1, bag(dn1, 'RBC'), t);                    -- completes R1

    request_and_issue(p3, 'RBC', bag(dn3, 'RBC'), 'URGENT', 'Dr. Haque', r3);       -- Hasan <- DN1003
    pkg_bank.record_transfusion(desk2, r3, bag(dn3, 'RBC'), t);

    request_and_issue(p4, 'PLATELETS', bag(dn3, 'PLATELETS'), 'ROUTINE', 'Dr. Sultana', r4);  -- sent, not given yet

    request_and_issue(p4, 'RBC', bag(dn5, 'RBC'), 'URGENT', 'Dr. Sultana', r5);    -- Shirin <- DN1005
    pkg_bank.record_transfusion(desk2, r5, bag(dn5, 'RBC'), t);

    -- ---------------------------------------------------------- a passed donation fails later
    pkg_bank.fail_donation(lab1, dn3, 'Donor called back: diagnosed with hepatitis B one week after donating');

    -- a corrected test result fails a passed donation automatically
    pkg_bank.record_tests(lab2, dn4, NULL, NULL, NULL, NULL, 'POSITIVE', NULL,
                          'Re-test of the kept sample found malaria');

    -- ---------------------------------------------------------- fridge problem
    pkg_bank.move_bag(lab1, bag(dn6, 'RBC'), unit('FR-02'), 'FR-01 is full');
    pkg_bank.record_temperature(lab1, unit('FR-02'), 9.0);                          -- quarantines the bag
    pkg_bank.record_temperature(lab1, unit('FR-02'), 4.1);
    SELECT MIN(alert_id) INTO x FROM alerts
    WHERE target_role = 'LAB_OFFICER' AND alert_status = 'OPEN' AND message LIKE '%FR-02%';
    pkg_bank.acknowledge_alert(lab1, x, 'Door was left open; closed it, back to 4.1 C within 20 minutes');
    pkg_bank.release_bag(adm, bag(dn6, 'RBC'), 'Out of range under 30 minutes; bag checked and safe');

    -- ---------------------------------------------------------- stock
    -- six more donors pass their tests, so every common group is in stock
    -- (DN1009 - DN1014: red cells, plasma and platelets each)
    DECLARE
        TYPE t_list IS TABLE OF VARCHAR2(80);
        v_rows t_list := t_list(
            '2001100001|Tanvir Alam|M|O+',   '2001100002|Farzana Akter|F|O-',
            '2001100003|Sabbir Rahman|M|A+', '2001100004|Mitu Chowdhury|F|B+',
            '2001100005|Rakib Hasan|M|AB+',  '2001100006|Shila Roy|F|B+');
        v_d NUMBER; v_dn NUMBER;
        FUNCTION part (p_row VARCHAR2, p_n NUMBER) RETURN VARCHAR2 IS
        BEGIN RETURN REGEXP_SUBSTR(p_row, '[^|]+', 1, p_n); END;
    BEGIN
        FOR i IN 1 .. v_rows.COUNT LOOP
            pkg_bank.register_donor(desk1, part(v_rows(i), 1), part(v_rows(i), 2), DATE '1994-01-01' + i * 97,
                                    part(v_rows(i), 3), part(v_rows(i), 4), '0171200000' || i, v_d);
            collect_and_pass(CASE MOD(i, 2) WHEN 0 THEN lab1 ELSE lab2 END, v_d, 13.5 + i / 10,
                             'RBC,PLASMA,PLATELETS', part(v_rows(i), 4), v_dn);
        END LOOP;
    END;

    -- ---------------------------------------------------------- requests still open
    pkg_bank.request_blood(desk1, p2, 'RBC', 2, 'URGENT', 'Dr. Rahman', r2);        -- being crossmatched
    pkg_bank.mark_sample_collected(lab1, r2);
    pkg_bank.start_crossmatch(lab2, r2);
    pkg_bank.crossmatch_bag(lab2, r2, bag(dn6, 'RBC'), 'COMPATIBLE');              -- 1 of 2 kept
    -- a crossmatch result corrected: the second bag first passed, then the
    -- repeat test failed. The correction is a new revision; the first
    -- decision and what it was based on stay on record.
    DECLARE
        v_bag NUMBER; v_xm NUMBER;
    BEGIN
        SELECT b.bag_id INTO v_bag FROM blood_bags b JOIN donations dn ON dn.donation_id = b.donation_id
        WHERE dn.donation_code = 'DN1011' AND b.component = 'RBC';
        pkg_bank.crossmatch_bag(lab2, r2, v_bag, 'COMPATIBLE');
        SELECT crossmatch_id INTO v_xm FROM crossmatches WHERE request_id = r2 AND bag_id = v_bag;
        pkg_bank.correct_crossmatch(lab1, v_xm, 'INCOMPATIBLE',
            'Repeat crossmatch showed agglutination: antibody found in the patient''s sample');
    END;

    pkg_bank.request_blood(desk2, p1, 'RBC', 1, 'ROUTINE', 'Dr. Kabir', r8);        -- sample collected
    pkg_bank.mark_sample_collected(lab2, r8);

    pkg_bank.request_blood(desk1, p5, 'RBC', 1, 'ROUTINE', 'Dr. Alam', r6);         -- waiting for the sample

    pkg_bank.request_blood(desk2, p5, 'PLASMA', 1, 'ROUTINE', 'Dr. Alam', r7);      -- cancelled
    pkg_bank.cancel_request(desk2, r7, 'Doctor changed the treatment plan');

    COMMIT;
END;
/
