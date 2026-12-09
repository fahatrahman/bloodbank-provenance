/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/seed/14_more_sample_data.sql
   Purpose : More demo data, so every page and every tab of the web app
             shows at least five records, and every blood group has a good
             stock of red cells, plasma and platelets. Like 13, it goes
             ONLY through PKG_BANK, so every row has full provenance.

   What it adds (after the stories of 13, so DN1001-DN1014 keep their codes)
     Stock     : 6 donors of every group (O+ O- A+ A- B+ B- AB+ AB-) pass
                 their tests: 48 donations, 144 bags
     Patients  : 7 more (H-1006 - H-1012)
     Requests  : 3 more completed (one of 2 bags, given together),
                 1 waiting for the sample, 1 sample collected,
                 1 crossmatch done (2 bags), 1 partly issued (1 of 2 given),
                 1 no match, 1 cancelled after the sample (refunded)
     Donors    : 12 who have not given blood yet ("Can donate" from the day
                 after the build; scripts/check_in_donors.ps1 sends some to
                 the lab, "Donors to collect"), 4 donations being tested,
                 3 that fail a test
     Bags      : 4 quarantined by the lab, waiting for the admin's decision;
                 one was kept for a patient, so her request reopens (alert)
                 and a new bag is crossmatched
   Run as  : BLOODBANK (called by database/install.sql)
   ====================================================================== */

PROMPT --- 14: more sample data (at least five records on every page)

DECLARE
    desk1 NUMBER; desk2 NUMBER; lab1 NUMBER; lab2 NUMBER;
    q6 NUMBER; q7 NUMBER; q8 NUMBER; q9 NUMBER; q10 NUMBER; q11 NUMBER; q12 NUMBER;
    v_d NUMBER; v_dn NUMBER; v_r NUMBER; v_r10 NUMBER; v_t NUMBER; v_b NUMBER;
    n PLS_INTEGER := 0;                         -- donors added so far

    TYPE t_list IS TABLE OF VARCHAR2(40);
    v_first t_list := t_list(
        'Arif|M', 'Nasrin|F', 'Habib|M', 'Lipi|F', 'Sohel|M', 'Moushumi|F', 'Faisal|M', 'Rumana|F',
        'Shakil|M', 'Tania|F', 'Masud|M', 'Sharmin|F', 'Rashed|M', 'Nadia|F', 'Zahid|M', 'Popy|F',
        'Kamrul|M', 'Sumaiya|F', 'Anis|M', 'Rehana|F', 'Belal|M', 'Jannat|F', 'Shafiq|M', 'Tahmina|F',
        'Nayeem|M', 'Dilruba|F', 'Saiful|M', 'Afroza|F', 'Mizan|M', 'Shathi|F', 'Touhid|M', 'Laboni|F',
        'Rubel|M', 'Keya|F', 'Hanif|M', 'Sadia|F', 'Jewel|M', 'Munni|F', 'Raihan|M', 'Bithi|F',
        'Ashik|M', 'Priya|F', 'Emon|M', 'Rupa|F', 'Sajib|M', 'Mim|F', 'Tushar|M', 'Eva|F',
        'Shamim|M', 'Ruma|F', 'Liton|M', 'Joya|F');
    v_last t_list := t_list('Islam', 'Ahmed', 'Hossain', 'Rahman', 'Chowdhury', 'Sarker', 'Miah',
                            'Talukder', 'Bhuiyan', 'Khan', 'Mollah');
    v_groups t_list := t_list('O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-');

    FUNCTION staff_id (p_user VARCHAR2) RETURN NUMBER IS
        v NUMBER;
    BEGIN
        SELECT staff_id INTO v FROM staff WHERE username = p_user;
        RETURN v;
    END;

    -- the newest bag in stock of this group and kind
    FUNCTION stock_bag (p_group VARCHAR2, p_comp VARCHAR2) RETURN NUMBER IS
        v NUMBER;
    BEGIN
        SELECT bag_id INTO v FROM blood_bags
        WHERE blood_group = p_group AND component = p_comp AND status = 'IN_STOCK'
        ORDER BY bag_id DESC FETCH FIRST 1 ROW ONLY;
        RETURN v;
    END;

    -- registers the next donor of the list (the front desk)
    FUNCTION add_donor (p_group VARCHAR2) RETURN NUMBER IS
        v NUMBER;
    BEGIN
        n := n + 1;
        pkg_bank.register_donor(CASE MOD(n, 2) WHEN 0 THEN desk1 ELSE desk2 END,
                                TO_CHAR(2002100000 + n),
                                REGEXP_SUBSTR(v_first(MOD(n - 1, v_first.COUNT) + 1), '[^|]+', 1, 1) || ' ' ||
                                v_last(MOD(n - 1, v_last.COUNT) + 1),
                                DATE '1970-01-01' + n * 120,
                                REGEXP_SUBSTR(v_first(MOD(n - 1, v_first.COUNT) + 1), '[^|]+', 1, 2),
                                p_group, '01813' || LPAD(n, 6, '0'), v);
        RETURN v;
    END;

    PROCEDURE collect (p_lab NUMBER, p_donor NUMBER, p_hb NUMBER, o_donation OUT NUMBER) IS
    BEGIN
        pkg_bank.collect_blood(p_lab, p_donor, 450, p_hb, 58 + p_hb, 120, 78, 72, 36.7, 'Y',
                               'RBC,PLASMA,PLATELETS', o_donation);
    END;

    -- request -> sample -> crossmatch one bag (the database marks it done) -> issued
    PROCEDURE request_and_issue (p_patient NUMBER, p_comp VARCHAR2, p_bag NUMBER, p_urgency VARCHAR2,
                                 p_doctor VARCHAR2, o_request OUT NUMBER) IS
    BEGIN
        pkg_bank.request_blood(desk2, p_patient, p_comp, 1, p_urgency, p_doctor, o_request);
        pkg_bank.mark_sample_collected(lab2, o_request);
        pkg_bank.start_crossmatch(lab2, o_request);
        pkg_bank.crossmatch_bag(lab2, o_request, p_bag, 'COMPATIBLE');
        pkg_bank.issue_blood(lab2, o_request);
    END;
BEGIN
    desk1 := staff_id('desk1'); desk2 := staff_id('desk2');
    lab1  := staff_id('lab1');  lab2  := staff_id('lab2');

    -- ---------------------------------------------------------- stock: 4 donors of every group
    FOR k IN 1 .. 6 LOOP
        FOR i IN 1 .. v_groups.COUNT LOOP
            v_d := add_donor(v_groups(i));
            collect(CASE MOD(i + k, 2) WHEN 0 THEN lab1 ELSE lab2 END, v_d, 13.2 + MOD(i + k, 9) / 5, v_dn);
            pkg_bank.start_testing(lab1, v_dn);
            pkg_bank.record_tests(CASE MOD(i, 2) WHEN 0 THEN lab2 ELSE lab1 END, v_dn,
                                  'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', v_groups(i));
        END LOOP;
    END LOOP;

    -- ---------------------------------------------------------- patients
    pkg_bank.register_patient(desk1, 'H-1006', 'Morium Begum',    DATE '1968-03-02', 'F', 'A+',  'Medicine',  q6);
    pkg_bank.register_patient(desk2, 'H-1007', 'Jahangir Alam',   DATE '1979-11-19', 'M', 'B+',  'Surgery',   q7);
    pkg_bank.register_patient(desk1, 'H-1008', 'Rokeya Sultana',  DATE '1991-06-07', 'F', 'O-',  'Maternity', q8);
    pkg_bank.register_patient(desk2, 'H-1009', 'Nazmul Huda',     DATE '1958-09-25', 'M', 'AB-', 'ICU',       q9);
    pkg_bank.register_patient(desk1, 'H-1010', 'Parvin Akter',    DATE '1984-02-14', 'F', 'A-',  'Medicine',  q10);
    pkg_bank.register_patient(desk2, 'H-1011', 'Shahidul Islam',  DATE '1972-12-30', 'M', 'B-',  'Emergency', q11);
    pkg_bank.register_patient(desk1, 'H-1012', 'Taslima Khanam',  DATE '1988-05-11', 'F', 'O+',  'Surgery',   q12);

    -- ---------------------------------------------------------- 3 more requests completed
    v_b := stock_bag('A+', 'RBC');
    request_and_issue(q6, 'RBC', v_b, 'URGENT', 'Dr. Kabir', v_r);
    pkg_bank.record_transfusion(desk1, v_r, v_b, v_t);

    v_b := stock_bag('B+', 'PLASMA');
    request_and_issue(q7, 'PLASMA', v_b, 'ROUTINE', 'Dr. Haque', v_r);
    pkg_bank.record_transfusion(desk2, v_r, v_b, v_t);

    -- two bags crossmatched, then both sent and given in one step
    pkg_bank.request_blood(desk1, q12, 'RBC', 2, 'URGENT', 'Dr. Sultana', v_r);
    pkg_bank.mark_sample_collected(lab1, v_r);
    pkg_bank.start_crossmatch(lab1, v_r);
    pkg_bank.crossmatch_bag(lab1, v_r, stock_bag('O+', 'RBC'), 'COMPATIBLE');
    pkg_bank.crossmatch_bag(lab1, v_r, stock_bag('O+', 'RBC'), 'COMPATIBLE');
    pkg_bank.give_blood(lab1, v_r);

    -- ---------------------------------------------------------- open requests, one in every step
    pkg_bank.request_blood(desk2, q8, 'RBC', 1, 'URGENT', 'Dr. Rahman', v_r);      -- waiting for the sample

    pkg_bank.request_blood(desk1, q9, 'PLASMA', 1, 'ROUTINE', 'Dr. Alam', v_r);     -- sample collected
    pkg_bank.mark_sample_collected(lab1, v_r);

    pkg_bank.request_blood(desk2, q10, 'RBC', 2, 'URGENT', 'Dr. Kabir', v_r10);     -- crossmatch done, 2 bags
    pkg_bank.mark_sample_collected(lab2, v_r10);
    pkg_bank.start_crossmatch(lab2, v_r10);
    pkg_bank.crossmatch_bag(lab2, v_r10, stock_bag('A-', 'RBC'), 'COMPATIBLE');
    pkg_bank.crossmatch_bag(lab2, v_r10, stock_bag('A-', 'RBC'), 'COMPATIBLE');

    -- 2 bags passed the crossmatch; the first is given, the second is ready
    -- to issue (each bag is issued on its own): the request is partly issued
    pkg_bank.request_blood(desk1, q11, 'RBC', 2, 'URGENT', 'Dr. Haque', v_r);
    pkg_bank.mark_sample_collected(lab2, v_r);
    pkg_bank.start_crossmatch(lab2, v_r);
    v_b := stock_bag('B-', 'RBC');
    pkg_bank.crossmatch_bag(lab2, v_r, v_b, 'COMPATIBLE');
    pkg_bank.crossmatch_bag(lab2, v_r, stock_bag('B-', 'RBC'), 'COMPATIBLE');
    pkg_bank.give_bag(lab2, v_r, v_b);

    pkg_bank.request_blood(desk1, q7, 'RBC', 1, 'ROUTINE', 'Dr. Haque', v_r);       -- no match
    pkg_bank.mark_sample_collected(lab1, v_r);
    pkg_bank.start_crossmatch(lab1, v_r);
    pkg_bank.crossmatch_bag(lab1, v_r, stock_bag('B+', 'RBC'), 'INCOMPATIBLE');
    pkg_bank.mark_no_match(lab1, v_r, 'Patient has an irregular antibody; antigen-negative blood asked from the regional centre');

    pkg_bank.request_blood(desk2, q6, 'PLASMA', 1, 'ROUTINE', 'Dr. Kabir', v_r);    -- cancelled, refunded
    pkg_bank.mark_sample_collected(lab2, v_r);
    pkg_bank.cancel_request(desk2, v_r, 'Patient was discharged before the plasma was needed');

    -- ---------------------------------------------------------- donors
    -- 12 new donors who have not given blood yet. Registering sends a donor
    -- to the lab that same day, so today they are under "Donors to collect";
    -- from the next day on they are under "Can donate", and the desk checks
    -- some of them in again (scripts/check_in_donors.ps1 on the demo morning).
    FOR i IN 1 .. 12 LOOP
        v_d := add_donor(CASE WHEN i IN (4, 10) THEN NULL ELSE v_groups(MOD(i - 1, 8) + 1) END);
    END LOOP;

    -- 4 donations being tested: 2 just collected, 2 with some results in
    FOR i IN 1 .. 4 LOOP
        v_d := add_donor(v_groups(i));
        collect(lab1, v_d, 13.6 + i / 10, v_dn);
        IF i > 2 THEN
            pkg_bank.start_testing(lab2, v_dn);
            pkg_bank.record_tests(lab2, v_dn, 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', NULL, NULL, NULL);
        END IF;
    END LOOP;

    -- 3 donations that fail a test: bags thrown away, donor deferred
    FOR i IN 1 .. 3 LOOP
        v_d := add_donor(v_groups(i + 4));
        collect(lab2, v_d, 13.9, v_dn);
        pkg_bank.start_testing(lab2, v_dn);
        CASE i
            WHEN 1 THEN pkg_bank.record_tests(lab1, v_dn, 'POSITIVE', NULL, NULL, NULL, NULL, NULL);
            WHEN 2 THEN pkg_bank.record_tests(lab1, v_dn, 'NEGATIVE', 'NEGATIVE', 'POSITIVE', NULL, NULL, NULL);
            ELSE        pkg_bank.record_tests(lab2, v_dn, 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'POSITIVE', NULL, NULL);
        END CASE;
    END LOOP;

    -- ---------------------------------------------------------- bags held for the admin
    pkg_bank.quarantine_bag(lab1, stock_bag('O+', 'PLASMA'), 'Bag seal is torn');
    pkg_bank.quarantine_bag(lab2, stock_bag('B+', 'RBC'), 'Clots seen in the bag');
    pkg_bank.quarantine_bag(lab1, stock_bag('A+', 'PLATELETS'), 'Unusual colour: possible bacterial contamination');

    -- a bag kept for Parvin is quarantined: the database reopens her request
    -- (alert to the lab); a new bag is crossmatched and it is done again
    SELECT MIN(bag_id) INTO v_b FROM v_crossmatch_now WHERE request_id = v_r10 AND result = 'COMPATIBLE';
    pkg_bank.quarantine_bag(lab1, v_b, 'Leak found at the bag port during the daily check');
    pkg_bank.crossmatch_bag(lab1, v_r10, stock_bag('A-', 'RBC'), 'COMPATIBLE');
END;
/

COMMIT;
