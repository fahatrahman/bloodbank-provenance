/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/seed/13_sample_data.sql
   Purpose : Demo data. Master data (facilities, staff, fridges) is inserted
             under a SYSTEM context; everything else goes THROUGH the
             business procedures, exactly as the web app would, so the
             data arrives with real provenance (who, role, why, cascades).
   Run as  : BLOODBANK (called by database/install.sql)

   Story told by the data
   ----------------------
   * 12 donors. Donations DN1001-DN1010 are collected, separated into red
     cells (RBC), plasma and platelets, tested negative and CLEARED.
   * DN1011 tests POSITIVE for hepatitis B immediately: its bags are
     discarded and the donor is permanently deferred (look-back cascade).
   * Patients and requests at every stage of the workflow:
       R1  Ayesha  : 1 RBC  -> transfused (COMPLETED)       bag DN1002-RBC
       R2  Imran   : 1 PLT  -> issued and delivered, not yet transfused
                                                             bag DN1002-PLATELETS
       R3  Nusrat  : 2 RBC  -> approved, bags reserved; then the lab
                              withdraws DN1008-RBC (see below), so R3 is
                              back to CROSSMATCHING
       R4  Karim   : 1 RBC  -> sample collected, waiting for the lab
       R5  Shila   : 1 PLASMA -> cancelled
       R6  Tanvir  : 1 RBC  -> incompatible bag rejected -> NO_MATCH
   * The lab takes back two of its own clearances (it may only QUARANTINE;
     destroying or releasing a bag is the admin's decision):
       DN1008-RBC    RESERVED  -> QUARANTINED (lab2) -> DISCARDED (admin)
       DN1005-PLASMA AVAILABLE -> QUARANTINED (lab3) -> AVAILABLE (admin)
   * Lineage: DN1004-PLATELETS + DN1008-PLATELETS are POOLED into PL0001
     (transfused to Rahim, R8); DN1010-RBC is SPLIT into two small bags.
   * R6 Tanvir gets O- blood by EMERGENCY RELEASE (no crossmatch); the lab
     records the crossmatch afterwards.
   * The admin corrects a donor's phone number and deletes a duplicate
     donor registration (both with a reason, old values kept in the log).
   * A confirmatory test shows donor 2 (DN1002) is HCV POSITIVE.
     The look-back finds every bag from that donation and acts by state:
       DN1002-RBC        TRANSFUSED -> alert: notify Ayesha's doctor
       DN1002-PLATELETS  ISSUED     -> RECALLED
       DN1002-PLASMA     AVAILABLE  -> DISCARDED
   * Next morning the data logger of fridge CBC-FR-02 is downloaded: it
     was at 9.5 C at a moment when DN1003-RBC and DN1009-RBC were inside.
       DN1003-RBC  AVAILABLE -> QUARANTINED (admin to decide)
       DN1009-RBC  issued since then to Imran (R7) -> RECALLED
   * Rahim reports a SEVERE INFECTION after the pooled platelets: the
     trace-back walks PL0001 back to BOTH donors (Sadia, Moumita), defers
     them and quarantines their other bags (DN1004-RBC was reserved for
     Nusrat, so R3 needs a new crossmatch).
   ====================================================================== */

PROMPT --- 13: sample data

SET SERVEROUTPUT ON
DECLARE
    -- ids we need later
    f_centre NUMBER; f_dmch NUMBER; f_city NUMBER;
    s_admin NUMBER; s_admin2 NUMBER;
    s_fd1 NUMBER; s_fd2 NUMBER; s_fd3 NUMBER; s_fd4 NUMBER;
    s_lab1 NUMBER; s_lab2 NUMBER; s_lab3 NUMBER; s_lab4 NUMBER; s_lab5 NUMBER; s_lab6 NUMBER;
    u_fridge1 NUMBER; u_fridge2 NUMBER; u_hosp_fridge NUMBER; u_freezer NUMBER; u_agitator NUMBER;
    t_excursion TIMESTAMP WITH TIME ZONE;     -- the moment fridge CBC-FR-02 was too warm
    v_pool   NUMBER;
    v_tx8    NUMBER;
    v_react  NUMBER;
    -- Demo login for EVERY sample staff member in the web app (local test
    -- data only): password  123456  - stored as this bcrypt hash.
    c_demo_hash CONSTANT VARCHAR2(100) := '$2b$10$yjzbkgS5uHTTAPw9IUczUe/yNs0FyhmIOZZBqSAXHToqOU4PCpEQy';

    TYPE t_ids IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    donor    t_ids;
    donation t_ids;
    patient  t_ids;
    req      t_ids;
    v_xm     NUMBER;
    v_tx     NUMBER;
    v_dummy  NUMBER;

    TYPE t_txt IS TABLE OF VARCHAR2(100) INDEX BY PLS_INTEGER;
    d_name t_txt; d_group t_txt;

    FUNCTION bag (p_barcode VARCHAR2) RETURN NUMBER IS
        v_id NUMBER;
    BEGIN
        SELECT component_id INTO v_id FROM blood_components WHERE barcode = p_barcode;
        RETURN v_id;
    END;

    -- front desk registers the visit, lab collects, separates and tests
    PROCEDURE full_donation (i PLS_INTEGER, p_hbv VARCHAR2 DEFAULT 'NEGATIVE') IS
    BEGIN
        pkg_blood_ops.register_donation(s_fd1, donor(i), f_centre, donation(i));
        pkg_blood_ops.record_collection(s_lab1, donation(i), 450, 13.8);
        pkg_blood_ops.separate_components(s_lab2, donation(i), 'RBC,PLASMA,PLATELETS');
        pkg_blood_ops.record_test_result(s_lab3, donation(i), 'HIV',      'NEGATIVE');
        pkg_blood_ops.record_test_result(s_lab3, donation(i), 'HBV',      p_hbv);
        pkg_blood_ops.record_test_result(s_lab3, donation(i), 'HCV',      'NEGATIVE');
        pkg_blood_ops.record_test_result(s_lab3, donation(i), 'SYPHILIS', 'NEGATIVE');
        pkg_blood_ops.record_test_result(s_lab3, donation(i), 'MALARIA',  'NEGATIVE');
        pkg_blood_ops.record_test_result(s_lab4, donation(i), 'ABO_RH',   'DONE', d_group(i));
    END;
BEGIN
    -- ------------------------------------------------------------------
    -- 1. Master data, entered by the system administrator at go-live
    -- ------------------------------------------------------------------
    pkg_provenance.set_system_context('SEED_MASTER_DATA', 'Initial facilities, staff and storage units');

    INSERT INTO facilities (facility_name, facility_type, address, licence_no)
    VALUES ('Central Blood Centre', 'BLOOD_CENTRE', 'Shahbag, Dhaka', 'BC-001') RETURNING facility_id INTO f_centre;
    INSERT INTO facilities (facility_name, facility_type, address, licence_no)
    VALUES ('Dhaka General Hospital', 'HOSPITAL', 'Bakshibazar, Dhaka', 'HO-101') RETURNING facility_id INTO f_dmch;
    INSERT INTO facilities (facility_name, facility_type, address, licence_no)
    VALUES ('City Care Hospital', 'HOSPITAL', 'Dhanmondi, Dhaka', 'HO-102') RETURNING facility_id INTO f_city;

    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Farhana Admin',   'admin',  'ADMIN',       f_centre, c_demo_hash) RETURNING staff_id INTO s_admin;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Rafiq Supervisor','admin2', 'ADMIN',       f_centre, c_demo_hash) RETURNING staff_id INTO s_admin2;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Mitu Rahman',     'desk1',  'FRONT_DESK',  f_centre, c_demo_hash) RETURNING staff_id INTO s_fd1;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Sabbir Hossain',  'desk2',  'FRONT_DESK',  f_dmch, c_demo_hash)   RETURNING staff_id INTO s_fd2;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Lima Akter',      'desk3',  'FRONT_DESK',  f_dmch, c_demo_hash)   RETURNING staff_id INTO s_fd3;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Jahid Hasan',     'desk4',  'FRONT_DESK',  f_city, c_demo_hash)   RETURNING staff_id INTO s_fd4;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Dr. Nadia Islam', 'lab1',   'LAB_OFFICER', f_centre, c_demo_hash) RETURNING staff_id INTO s_lab1;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Tariq Mahmud',    'lab2',   'LAB_OFFICER', f_centre, c_demo_hash) RETURNING staff_id INTO s_lab2;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Sumaiya Khan',    'lab3',   'LAB_OFFICER', f_centre, c_demo_hash) RETURNING staff_id INTO s_lab3;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Arif Chowdhury',  'lab4',   'LAB_OFFICER', f_centre, c_demo_hash) RETURNING staff_id INTO s_lab4;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Rumana Begum',    'lab5',   'LAB_OFFICER', f_dmch, c_demo_hash)   RETURNING staff_id INTO s_lab5;
    INSERT INTO staff (full_name, username, staff_role, facility_id, password_hash) VALUES ('Kamal Uddin',     'lab6',   'LAB_OFFICER', f_city, c_demo_hash)   RETURNING staff_id INTO s_lab6;

    INSERT INTO storage_units (unit_code, facility_id, unit_type, min_temp_c, max_temp_c) VALUES ('CBC-FR-01', f_centre, 'REFRIGERATOR',       2,  6) RETURNING unit_id INTO u_fridge1;
    INSERT INTO storage_units (unit_code, facility_id, unit_type, min_temp_c, max_temp_c) VALUES ('CBC-FR-02', f_centre, 'REFRIGERATOR',       2,  6) RETURNING unit_id INTO u_fridge2;
    INSERT INTO storage_units (unit_code, facility_id, unit_type, min_temp_c, max_temp_c) VALUES ('CBC-FZ-01', f_centre, 'FREEZER',          -40, -18) RETURNING unit_id INTO u_freezer;
    INSERT INTO storage_units (unit_code, facility_id, unit_type, min_temp_c, max_temp_c) VALUES ('CBC-AG-01', f_centre, 'PLATELET_AGITATOR', 20, 24) RETURNING unit_id INTO u_agitator;
    INSERT INTO storage_units (unit_code, facility_id, unit_type, min_temp_c, max_temp_c) VALUES ('DGH-FR-01', f_dmch,   'REFRIGERATOR',       2,  6) RETURNING unit_id INTO u_hosp_fridge;
    INSERT INTO storage_units (unit_code, facility_id, unit_type, min_temp_c, max_temp_c) VALUES ('DGH-FZ-01', f_dmch,   'FREEZER',          -40, -18);
    INSERT INTO storage_units (unit_code, facility_id, unit_type, min_temp_c, max_temp_c) VALUES ('CCH-FR-01', f_city,   'REFRIGERATOR',       2,  6);
    INSERT INTO storage_units (unit_code, facility_id, unit_type, min_temp_c, max_temp_c) VALUES ('CCH-AG-01', f_city,   'PLATELET_AGITATOR', 20, 24);

    pkg_provenance.end_context;

    -- ------------------------------------------------------------------
    -- 2. Donors (front desk)
    -- ------------------------------------------------------------------
    d_name(1)  := 'Hasan Mahmud';    d_group(1)  := 'O+';
    d_name(2)  := 'Rubina Yasmin';   d_group(2)  := 'O+';
    d_name(3)  := 'Fahim Ahmed';     d_group(3)  := 'A+';
    d_name(4)  := 'Sadia Afrin';     d_group(4)  := 'B+';
    d_name(5)  := 'Nayeem Islam';    d_group(5)  := 'AB+';
    d_name(6)  := 'Tasnim Jahan';    d_group(6)  := 'O-';
    d_name(7)  := 'Rakib Hasan';     d_group(7)  := 'A-';
    d_name(8)  := 'Moumita Das';     d_group(8)  := 'B+';
    d_name(9)  := 'Shakil Ahmed';    d_group(9)  := 'A+';
    d_name(10) := 'Priya Saha';      d_group(10) := 'O+';
    d_name(11) := 'Jamal Hossain';   d_group(11) := 'B-';
    d_name(12) := 'Anika Tabassum';  d_group(12) := 'AB-';

    FOR i IN 1 .. 12 LOOP
        pkg_blood_ops.register_donor(s_fd1, 'NID' || TO_CHAR(1990000000 + i * 7919), d_name(i),
                                     ADD_MONTHS(DATE '2000-01-15', -12 * MOD(i, 9) - i),
                                     CASE WHEN MOD(i, 2) = 0 THEN 'F' ELSE 'M' END,
                                     d_group(i), '01711' || LPAD(i * 1234, 6, '0'), donor(i));
    END LOOP;

    -- ------------------------------------------------------------------
    -- 3. Donations: 10 clean ones, then one that tests HBV positive
    -- ------------------------------------------------------------------
    FOR i IN 1 .. 10 LOOP
        full_donation(i);
    END LOOP;
    full_donation(11, p_hbv => 'POSITIVE');             -- immediate look-back on DN1011

    -- a donation registered but not collected yet (donor 12)
    pkg_blood_ops.register_donation(s_fd1, donor(12), f_centre, donation(12));

    -- the lab moves two red-cell bags to the second fridge (chain of custody)
    pkg_blood_ops.move_component(s_lab2, bag('DN1003-RBC'), u_fridge2, 'Rebalancing fridge stock');
    pkg_blood_ops.move_component(s_lab2, bag('DN1009-RBC'), u_fridge2, 'Rebalancing fridge stock');

    -- sensors report normal temperatures
    pkg_blood_ops.record_temperature(NULL, u_fridge1,   4.2);
    pkg_blood_ops.record_temperature(NULL, u_fridge2,   4.6);
    pkg_blood_ops.record_temperature(NULL, u_freezer, -30.5);
    pkg_blood_ops.record_temperature(NULL, u_agitator, 22.1);

    -- (pauses keep the story's moments apart, so the time-travel queries
    --  have clear "before" and "after" points)
    DBMS_SESSION.SLEEP(1);
    t_excursion := SYSTIMESTAMP;    -- fridge CBC-FR-02 is secretly too warm now (found out later)
    DBMS_SESSION.SLEEP(1);

    -- ------------------------------------------------------------------
    -- 4. Patients (hospital front desk)
    -- ------------------------------------------------------------------
    pkg_blood_ops.register_patient(s_fd2, f_dmch, 'DGH-24-0101', 'Ayesha Siddiqua', DATE '1985-03-12', 'F', 'A+',  'Surgery',    patient(1));
    pkg_blood_ops.register_patient(s_fd2, f_dmch, 'DGH-24-0102', 'Imran Kabir',     DATE '1972-11-02', 'M', 'A+',  'Oncology',   patient(2));
    pkg_blood_ops.register_patient(s_fd3, f_dmch, 'DGH-24-0103', 'Nusrat Jahan',    DATE '1993-07-21', 'F', 'B+',  'Maternity',  patient(3));
    pkg_blood_ops.register_patient(s_fd3, f_dmch, 'DGH-24-0104', 'Karim Ullah',     DATE '1960-01-30', 'M', 'O+',  'Medicine',   patient(4));
    pkg_blood_ops.register_patient(s_fd4, f_city, 'CCH-24-0201', 'Shila Roy',       DATE '1988-05-17', 'F', 'AB+', 'ICU',        patient(5));
    pkg_blood_ops.register_patient(s_fd4, f_city, 'CCH-24-0202', 'Tanvir Alam',     DATE '1979-09-09', 'M', 'O-',  'Emergency',  patient(6));
    pkg_blood_ops.register_patient(s_fd2, f_dmch, 'DGH-24-0105', 'Rahim Mia',       DATE '1968-04-04', 'M', 'B+',  'Haematology', patient(7));

    -- ------------------------------------------------------------------
    -- 5. Requests at every stage
    -- ------------------------------------------------------------------
    -- R1: Ayesha, 1 RBC, full flow to transfusion, gets donor 2's red cells
    pkg_blood_ops.create_request(s_fd2, patient(1), 'Dr. Mahbub Alam', 'RBC', 1, 'URGENT', req(1));
    pkg_blood_ops.mark_sample_collected(s_fd2, req(1));
    pkg_blood_ops.perform_crossmatch(s_lab5, req(1), bag('DN1002-RBC'), 'COMPATIBLE', v_xm);
    pkg_blood_ops.approve_crossmatch(s_lab1, v_xm, 'O+ red cells compatible with A+ patient; antibody screen negative');
    pkg_blood_ops.issue_components(s_lab5, req(1));
    pkg_blood_ops.confirm_delivery(s_fd2, req(1));
    pkg_blood_ops.record_transfusion(s_fd2, req(1), bag('DN1002-RBC'), v_tx);

    -- R2: Imran, 1 platelet unit from donor 2, delivered but not yet transfused
    pkg_blood_ops.create_request(s_fd2, patient(2), 'Dr. Selina Parvin', 'PLATELETS', 1, 'ROUTINE', req(2));
    pkg_blood_ops.mark_sample_collected(s_fd2, req(2));
    pkg_blood_ops.perform_crossmatch(s_lab5, req(2), bag('DN1002-PLATELETS'), 'COMPATIBLE', v_xm);
    pkg_blood_ops.approve_crossmatch(s_lab1, v_xm);
    pkg_blood_ops.issue_components(s_lab5, req(2));
    pkg_blood_ops.confirm_delivery(s_fd2, req(2));

    -- R3: Nusrat, 2 RBC, both crossmatched and approved -> request APPROVED
    pkg_blood_ops.create_request(s_fd3, patient(3), 'Dr. Farzana Haque', 'RBC', 2, 'URGENT', req(3));
    pkg_blood_ops.mark_sample_collected(s_fd3, req(3));
    pkg_blood_ops.perform_crossmatch(s_lab5, req(3), bag('DN1004-RBC'), 'COMPATIBLE', v_xm);
    pkg_blood_ops.approve_crossmatch(s_lab1, v_xm);
    pkg_blood_ops.perform_crossmatch(s_lab5, req(3), bag('DN1008-RBC'), 'COMPATIBLE', v_xm);
    pkg_blood_ops.approve_crossmatch(s_lab1, v_xm);

    -- R4: Karim, sample collected, waiting for the lab
    pkg_blood_ops.create_request(s_fd3, patient(4), 'Dr. Mahbub Alam', 'RBC', 1, 'ROUTINE', req(4));
    pkg_blood_ops.mark_sample_collected(s_fd3, req(4));

    -- R5: Shila, plasma, cancelled by the front desk
    pkg_blood_ops.create_request(s_fd4, patient(5), 'Dr. Ashraf Karim', 'PLASMA', 1, 'ROUTINE', req(5));
    pkg_blood_ops.cancel_request(s_fd4, req(5), 'Doctor cancelled: patient stabilised without plasma');

    -- R6: Tanvir (O-) - the lab tries an A+ bag; the rules mark it INCOMPATIBLE
    pkg_blood_ops.create_request(s_fd4, patient(6), 'Dr. Ashraf Karim', 'RBC', 1, 'EMERGENCY', req(6));
    pkg_blood_ops.mark_sample_collected(s_fd4, req(6));
    pkg_blood_ops.perform_crossmatch(s_lab6, req(6), bag('DN1003-RBC'), 'INCOMPATIBLE', v_xm);
    pkg_blood_ops.reject_crossmatch(s_lab6, v_xm, 'A+ red cells are not compatible with an O- patient');
    pkg_blood_ops.mark_no_match(s_lab6, req(6), 'No O- unit crossmatched yet; antibody screen still running');

    -- R7: Imran, 1 RBC from fridge CBC-FR-02, issued and delivered (not transfused yet)
    pkg_blood_ops.create_request(s_fd2, patient(2), 'Dr. Selina Parvin', 'RBC', 1, 'URGENT', req(7));
    pkg_blood_ops.mark_sample_collected(s_fd2, req(7));
    pkg_blood_ops.perform_crossmatch(s_lab5, req(7), bag('DN1009-RBC'), 'COMPATIBLE', v_xm);
    pkg_blood_ops.approve_crossmatch(s_lab1, v_xm);
    pkg_blood_ops.issue_components(s_lab5, req(7));
    pkg_blood_ops.confirm_delivery(s_fd2, req(7));

    -- ------------------------------------------------------------------
    -- 5a. Lineage: pooling and splitting
    -- ------------------------------------------------------------------
    -- two B+ platelet bags become one adult dose PL0001 ...
    pkg_blood_ops.pool_components(s_lab2, 'DN1004-PLATELETS, DN1008-PLATELETS', v_pool);
    -- ... which Rahim receives (R8)
    pkg_blood_ops.create_request(s_fd2, patient(7), 'Dr. Selina Parvin', 'PLATELETS', 1, 'URGENT', req(8));
    pkg_blood_ops.mark_sample_collected(s_fd2, req(8));
    pkg_blood_ops.perform_crossmatch(s_lab5, req(8), v_pool, 'COMPATIBLE', v_xm);
    pkg_blood_ops.approve_crossmatch(s_lab1, v_xm);
    pkg_blood_ops.issue_components(s_lab5, req(8));
    pkg_blood_ops.confirm_delivery(s_fd2, req(8));
    pkg_blood_ops.record_transfusion(s_fd2, req(8), v_pool, v_tx8);

    -- an O+ red-cell bag is split into two paediatric doses
    pkg_blood_ops.split_component(s_lab3, bag('DN1010-RBC'), 2);

    -- ------------------------------------------------------------------
    -- 5c. Emergency release: Tanvir (R6, NO_MATCH) is bleeding and cannot
    --     wait; the lab issues O- red cells without a crossmatch.
    -- ------------------------------------------------------------------
    pkg_blood_ops.emergency_release(s_lab6, req(6), bag('DN1006-RBC'),
        'Massive bleeding after a road accident; patient cannot wait for a crossmatch');
    pkg_blood_ops.confirm_delivery(s_fd4, req(6));
    pkg_blood_ops.record_transfusion(s_fd4, req(6), bag('DN1006-RBC'), v_tx);
    pkg_blood_ops.record_late_crossmatch(s_lab6, req(6), bag('DN1006-RBC'), 'COMPATIBLE');

    -- ------------------------------------------------------------------
    -- 5d. Admin corrections (the only role allowed to edit or delete)
    -- ------------------------------------------------------------------
    pkg_admin.correct_record(s_admin, 'DONORS', donor(7), 'PHONE', '01711999888',
        'Donor phoned in: the number was mistyped at registration');
    pkg_blood_ops.register_donor(s_fd1, 'NID1990099999', 'Hasan Mahmud', DATE '1990-02-15', 'M', 'O+',
        '01711001234', donor(13));
    pkg_admin.delete_record(s_admin, 'DONORS', donor(13),
        'Duplicate of donor Hasan Mahmud, registered again with a mistyped NID');

    -- ------------------------------------------------------------------
    -- 5e. The lab corrects its own earlier clearance.
    --     A reserved bag is re-quarantined -> TRG_BAG_WITHDRAWN sends R3
    --     back to CROSSMATCHING and alerts the lab. Only the admin can then
    --     destroy it, or release a bag that turned out to be fine.
    -- ------------------------------------------------------------------
    pkg_blood_ops.quarantine_component(s_lab2, bag('DN1008-RBC'),
        'Re-inspection before issue: haemolysis visible in the attached segment');
    pkg_blood_ops.discard_component(s_admin, bag('DN1008-RBC'),
        'Reviewed lab2''s report: haemolysed unit is not safe to transfuse');

    pkg_blood_ops.quarantine_component(s_lab3, bag('DN1005-PLASMA'),
        'Label smudged: donation number not readable');
    pkg_blood_ops.release_component(s_admin, bag('DN1005-PLASMA'),
        'Label checked against the donation record and re-printed');

    -- ------------------------------------------------------------------
    -- 6. Late discovery: confirmatory testing shows donation DN1002 is HCV
    --    positive. The look-back cascade handles every bag made from it.
    -- ------------------------------------------------------------------
    DBMS_SESSION.SLEEP(1);
    pkg_blood_ops.record_test_result(s_lab4, donation(2), 'HCV', 'POSITIVE', NULL,
        'Confirmatory NAT test from reference lab came back reactive');

    -- ------------------------------------------------------------------
    -- 7. The data logger of fridge CBC-FR-02 is downloaded: at t_excursion
    --    it was at 9.5 C. Which bags were inside AT THAT MOMENT is worked
    --    out from the custody and status history (TRG_TEMP_EXCURSION).
    -- ------------------------------------------------------------------
    DBMS_SESSION.SLEEP(1);
    pkg_blood_ops.record_temperature(s_lab2, u_fridge2, 9.5, t_excursion);

    -- ------------------------------------------------------------------
    -- 8. Rahim has a severe infection after the pooled platelets:
    --    trace-back through the pool to both donors (TRG_REACTION_TRACEBACK).
    -- ------------------------------------------------------------------
    DBMS_SESSION.SLEEP(1);
    pkg_blood_ops.report_reaction(s_fd2, v_tx8, 'INFECTION', 'SEVERE',
        'Fever 39.8 C and rigors 2 hours after platelets; blood culture positive', v_react);

    COMMIT;
    DBMS_OUTPUT.PUT_LINE('Sample data loaded.');
EXCEPTION WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END;
/
