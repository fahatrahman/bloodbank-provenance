/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/packages/08_blood_bank_actions.sql
   Purpose : PKG_BANK - every action a person can take, one procedure each.
             Each procedure
               1. starts a CHANGE_CONTEXT (who, role, action, reason),
               2. checks the role (the admin may do everything),
               3. changes the data; the triggers then record the provenance
                  and run any automatic follow-up.
             The web app only calls these procedures; it never writes a
             table itself.
   Run as  : BLOODBANK (called by database/install.sql)
   Errors  : -20110 .. -20139 (shown to the user as they are)
   ====================================================================== */

PROMPT --- 08: PKG_BANK

CREATE OR REPLACE PACKAGE pkg_bank AS
    -- FRONT DESK ------------------------------------------------------------
    PROCEDURE register_donor (p_staff_id NUMBER, p_national_id VARCHAR2, p_full_name VARCHAR2, p_dob DATE,
                              p_sex VARCHAR2, p_blood_group VARCHAR2, p_phone VARCHAR2, o_donor_id OUT NUMBER);
    PROCEDURE update_donor (p_staff_id NUMBER, p_donor_id NUMBER, p_full_name VARCHAR2, p_blood_group VARCHAR2,
                            p_phone VARCHAR2, p_reason VARCHAR2);
    PROCEDURE check_in_donor (p_staff_id NUMBER, p_donor_id NUMBER);
    PROCEDURE register_patient (p_staff_id NUMBER, p_hospital_no VARCHAR2, p_full_name VARCHAR2, p_dob DATE,
                                p_sex VARCHAR2, p_blood_group VARCHAR2, p_ward VARCHAR2, o_patient_id OUT NUMBER);
    PROCEDURE update_patient (p_staff_id NUMBER, p_patient_id NUMBER, p_full_name VARCHAR2, p_blood_group VARCHAR2,
                              p_ward VARCHAR2, p_reason VARCHAR2);
    -- Only when enough suitable bags are in stock. The desk has taken the
    -- payment (tests + processing, per bag): the request and its PAYMENTS row
    -- are saved together, so every request reaching the lab is paid.
    PROCEDURE request_blood (p_staff_id NUMBER, p_patient_id NUMBER, p_component VARCHAR2, p_units NUMBER,
                             p_urgency VARCHAR2, p_doctor VARCHAR2, o_request_id OUT NUMBER,
                             p_blood_group VARCHAR2 DEFAULT NULL);   -- if the patient's group was not known yet
    -- Refunded if cancelled before the crossmatch is done; not refunded after.
    PROCEDURE cancel_request (p_staff_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2);
    PROCEDURE record_transfusion (p_staff_id NUMBER, p_request_id NUMBER, p_bag_id NUMBER, o_transfusion_id OUT NUMBER);

    -- LAB OFFICER -------------------------------------------------------------
    -- The health check comes first: weight, blood pressure, pulse, temperature,
    -- hemoglobin and the health questions (p_questions_ok = 'Y'). A donor
    -- outside the limits is turned away and nothing is collected.
    PROCEDURE collect_blood (p_staff_id NUMBER, p_donor_id NUMBER, p_volume_ml NUMBER, p_hemoglobin NUMBER,
                             p_weight_kg NUMBER, p_bp_systolic NUMBER, p_bp_diastolic NUMBER, p_pulse NUMBER,
                             p_temperature NUMBER, p_questions_ok VARCHAR2,
                             p_components VARCHAR2, o_donation_id OUT NUMBER,
                             p_blood_group VARCHAR2 DEFAULT NULL);   -- as told by the donor, if not known yet
    PROCEDURE start_testing (p_staff_id NUMBER, p_donation_id NUMBER);
    -- NULL = leave that result as it is; changing an entered result needs p_reason
    PROCEDURE record_tests (p_staff_id NUMBER, p_donation_id NUMBER, p_hiv VARCHAR2, p_hbv VARCHAR2, p_hcv VARCHAR2,
                            p_syphilis VARCHAR2, p_malaria VARCHAR2, p_blood_group VARCHAR2, p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE fail_donation (p_staff_id NUMBER, p_donation_id NUMBER, p_reason VARCHAR2);
    PROCEDURE start_crossmatch (p_staff_id NUMBER, p_request_id NUMBER);
    PROCEDURE crossmatch_bag (p_staff_id NUMBER, p_request_id NUMBER, p_bag_id NUMBER, p_result VARCHAR2);
    PROCEDURE finish_crossmatch (p_staff_id NUMBER, p_request_id NUMBER);
    -- A crossmatch result was wrong: the correction is a new revision; the old
    -- decision is kept as it was made. Not allowed once the blood has left the lab.
    PROCEDURE correct_crossmatch (p_staff_id NUMBER, p_crossmatch_id NUMBER, p_result VARCHAR2, p_reason VARCHAR2);
    PROCEDURE mark_no_match (p_staff_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2);
    PROCEDURE issue_blood (p_staff_id NUMBER, p_request_id NUMBER);
    PROCEDURE mark_sample_collected (p_staff_id NUMBER, p_request_id NUMBER);
    -- One step after a good crossmatch: the kept bags are sent and given
    -- (crossmatch done -> issued -> transfused -> request completed)
    PROCEDURE give_blood (p_staff_id NUMBER, p_request_id NUMBER);
    -- One bag at a time: a bag whose crossmatch in force passed for this
    -- patient is sent and given on its own, while the request's other bags
    -- may still be crossmatched (each bag is its own decision).
    PROCEDURE give_bag (p_staff_id NUMBER, p_request_id NUMBER, p_bag_id NUMBER);
    PROCEDURE quarantine_bag (p_staff_id NUMBER, p_bag_id NUMBER, p_reason VARCHAR2);
    PROCEDURE return_bag (p_staff_id NUMBER, p_bag_id NUMBER);
    PROCEDURE move_bag (p_staff_id NUMBER, p_bag_id NUMBER, p_unit_id NUMBER, p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE record_temperature (p_staff_id NUMBER, p_unit_id NUMBER, p_temp NUMBER);

    -- ADMIN ---------------------------------------------------------------------
    PROCEDURE release_bag (p_staff_id NUMBER, p_bag_id NUMBER, p_reason VARCHAR2);
    PROCEDURE discard_bag (p_staff_id NUMBER, p_bag_id NUMBER, p_reason VARCHAR2);
    PROCEDURE create_staff (p_staff_id NUMBER, p_username VARCHAR2, p_full_name VARCHAR2, p_role VARCHAR2,
                            p_hash VARCHAR2, o_new_id OUT NUMBER);
    PROCEDURE set_password (p_staff_id NUMBER, p_target_id NUMBER, p_hash VARCHAR2);
    PROCEDURE set_staff_active (p_staff_id NUMBER, p_target_id NUMBER, p_active VARCHAR2, p_reason VARCHAR2);

    -- EVERYONE: only the role the alert was sent to (or the admin) ------------
    PROCEDURE acknowledge_alert (p_staff_id NUMBER, p_alert_id NUMBER, p_note VARCHAR2);

    -- SYSTEM (hourly job) -------------------------------------------------------
    PROCEDURE expire_bags;

    -- Can blood of this group be given to this patient? (ABO and Rh rules)
    FUNCTION compatible (p_component VARCHAR2, p_donor_group VARCHAR2, p_patient_group VARCHAR2) RETURN VARCHAR2;

    -- First day this donor may give whole blood again: 3 months after the last
    -- donation for men, 4 months for women (Bangladesh practice; the UK uses
    -- 12 / 16 weeks, the US 56 days). NULL = deferred, may not donate.
    FUNCTION next_donation_date (p_donor_id NUMBER) RETURN DATE;
END pkg_bank;
/
SHOW ERRORS PACKAGE pkg_bank

CREATE OR REPLACE PACKAGE BODY pkg_bank AS

    c_min_hemoglobin   CONSTANT NUMBER := 12.5;

    -- ------------------------------------------------------------------ helpers
    PROCEDURE fail (p_code NUMBER, p_message VARCHAR2) IS
    BEGIN
        RAISE_APPLICATION_ERROR(p_code, p_message);
    END;

    -- starts the action and checks the role; the admin may do everything
    PROCEDURE begin_action (p_staff_id NUMBER, p_role VARCHAR2, p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL) IS
        v_role VARCHAR2(20);
    BEGIN
        pkg_provenance.set_context(p_staff_id, p_action, p_reason);
        v_role := pkg_provenance.current_role;
        IF p_role IS NOT NULL AND v_role <> p_role AND v_role <> 'ADMIN' THEN
            fail(-20110, CASE WHEN p_role = 'ADMIN' THEN 'Only the admin can do this'
                              ELSE 'Only the ' || LOWER(REPLACE(p_role, '_', ' ')) || ' (or the admin) can do this' END);
        END IF;
    END;

    PROCEDURE need_reason (p_reason VARCHAR2, p_what VARCHAR2) IS
    BEGIN
        IF TRIM(p_reason) IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
            fail(-20111, p_what || ' needs a reason');
        END IF;
    END;

    FUNCTION abo (p_group VARCHAR2) RETURN VARCHAR2 IS
    BEGIN
        RETURN RTRIM(p_group, '+-');
    END;

    FUNCTION next_donation_date (p_donor_id NUMBER) RETURN DATE IS
        v_elig donors.eligibility%TYPE;
        v_sex  donors.sex%TYPE;
        v_last DATE;
    BEGIN
        SELECT eligibility, sex INTO v_elig, v_sex FROM donors WHERE donor_id = p_donor_id;
        IF v_elig <> 'ELIGIBLE' THEN
            RETURN NULL;
        END IF;
        SELECT TRUNC(CAST(MAX(collected_at) AS DATE)) INTO v_last FROM donations WHERE donor_id = p_donor_id;
        IF v_last IS NULL THEN
            RETURN TRUNC(SYSDATE);
        END IF;
        RETURN GREATEST(TRUNC(SYSDATE), ADD_MONTHS(v_last, CASE v_sex WHEN 'F' THEN 4 ELSE 3 END));
    END;

    FUNCTION compatible (p_component VARCHAR2, p_donor_group VARCHAR2, p_patient_group VARCHAR2) RETURN VARCHAR2 IS
        d VARCHAR2(2) := abo(p_donor_group);
        p VARCHAR2(2) := abo(p_patient_group);
        v_rh_ok BOOLEAN := SUBSTR(p_patient_group, -1) = '+' OR SUBSTR(p_donor_group, -1) = '-';
    BEGIN
        IF p_donor_group IS NULL OR p_patient_group IS NULL THEN
            RETURN 'UNKNOWN';
        END IF;
        IF p_component = 'PLASMA' THEN               -- plasma: the patient's antigens must be in the donor
            RETURN CASE WHEN d = 'AB' OR d = p OR p = 'O' THEN 'Y' ELSE 'N' END;
        ELSIF p_component = 'PLATELETS' THEN
            RETURN CASE WHEN v_rh_ok THEN 'Y' ELSE 'N' END;
        END IF;
        -- red cells: the donor's antigens must be in the patient
        RETURN CASE WHEN (d = 'O' OR d = p OR p = 'AB') AND v_rh_ok THEN 'Y' ELSE 'N' END;
    END;

    FUNCTION home_unit (p_component VARCHAR2) RETURN NUMBER IS
        v_id NUMBER;
    BEGIN
        SELECT unit_id INTO v_id FROM storage_units
        WHERE unit_code = CASE p_component WHEN 'RBC' THEN 'FR-01' WHEN 'PLASMA' THEN 'FZ-01' ELSE 'PL-01' END;
        RETURN v_id;
    END;

    FUNCTION request_status (p_request_id NUMBER) RETURN VARCHAR2 IS
        v blood_requests.status%TYPE;
    BEGIN
        SELECT status INTO v FROM blood_requests WHERE request_id = p_request_id;
        RETURN v;
    EXCEPTION WHEN NO_DATA_FOUND THEN
        fail(-20112, 'Request ' || p_request_id || ' does not exist');
    END;

    FUNCTION bag_status (p_bag_id NUMBER) RETURN VARCHAR2 IS
        v blood_bags.status%TYPE;
    BEGIN
        SELECT status INTO v FROM blood_bags WHERE bag_id = p_bag_id;
        RETURN v;
    EXCEPTION WHEN NO_DATA_FOUND THEN
        fail(-20113, 'Bag ' || p_bag_id || ' does not exist');
    END;

    -- kept bags go back to stock (the database's own follow-up)
    PROCEDURE release_reservations (p_request_id NUMBER, p_why VARCHAR2) IS
    BEGIN
        pkg_provenance.begin_automatic('RESERVATION_RELEASED', p_why);
        UPDATE blood_bags SET status = 'IN_STOCK'
        WHERE status = 'RESERVED'
          AND bag_id IN (SELECT bag_id FROM v_crossmatch_now WHERE request_id = p_request_id AND result = 'COMPATIBLE');
        pkg_provenance.end_automatic;
    END;

    -- ================================================================== FRONT DESK
    PROCEDURE register_donor (p_staff_id NUMBER, p_national_id VARCHAR2, p_full_name VARCHAR2, p_dob DATE,
                              p_sex VARCHAR2, p_blood_group VARCHAR2, p_phone VARCHAR2, o_donor_id OUT NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'REGISTER_DONOR');
        IF MONTHS_BETWEEN(SYSDATE, p_dob) < 12 * 18 OR MONTHS_BETWEEN(SYSDATE, p_dob) > 12 * 65 THEN
            fail(-20114, 'A donor must be between 18 and 65 years old');
        END IF;
        INSERT INTO donors (national_id, full_name, date_of_birth, sex, blood_group, phone, checked_in_at)
        VALUES (TRIM(p_national_id), TRIM(p_full_name), p_dob, p_sex, p_blood_group, p_phone, SYSTIMESTAMP)
        RETURNING donor_id INTO o_donor_id;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN DUP_VAL_ON_INDEX THEN
            pkg_provenance.end_context;
            fail(-20115, 'A donor with national ID ' || p_national_id || ' is already registered');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    -- A returning donor comes in: the desk sends them to the lab, but only if
    -- they may donate today (not deferred, and the 3 / 4 month gap is over).
    PROCEDURE check_in_donor (p_staff_id NUMBER, p_donor_id NUMBER) IS
        v_next DATE;
        v_elig donors.eligibility%TYPE;
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'CHECK_IN_DONOR');
        BEGIN
            SELECT eligibility INTO v_elig FROM donors WHERE donor_id = p_donor_id;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            fail(-20116, 'Donor ' || p_donor_id || ' does not exist');
        END;
        IF v_elig <> 'ELIGIBLE' THEN
            fail(-20126, 'Deferred: this donor failed a test and cannot donate');
        END IF;
        v_next := next_donation_date(p_donor_id);
        IF v_next > TRUNC(SYSDATE) THEN
            fail(-20124, 'Too soon: next donation on ' || TO_CHAR(v_next, 'DD Mon YYYY'));
        END IF;
        UPDATE donors SET checked_in_at = SYSTIMESTAMP WHERE donor_id = p_donor_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE update_donor (p_staff_id NUMBER, p_donor_id NUMBER, p_full_name VARCHAR2, p_blood_group VARCHAR2,
                            p_phone VARCHAR2, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'UPDATE_DONOR', p_reason);
        need_reason(p_reason, 'Changing a donor''s details');
        UPDATE donors SET full_name = TRIM(p_full_name), blood_group = p_blood_group, phone = p_phone
        WHERE donor_id = p_donor_id;
        IF SQL%ROWCOUNT = 0 THEN
            fail(-20116, 'Donor ' || p_donor_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE register_patient (p_staff_id NUMBER, p_hospital_no VARCHAR2, p_full_name VARCHAR2, p_dob DATE,
                                p_sex VARCHAR2, p_blood_group VARCHAR2, p_ward VARCHAR2, o_patient_id OUT NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'REGISTER_PATIENT');
        INSERT INTO patients (hospital_no, full_name, date_of_birth, sex, blood_group, ward)
        VALUES (UPPER(TRIM(p_hospital_no)), TRIM(p_full_name), p_dob, p_sex, p_blood_group, p_ward)
        RETURNING patient_id INTO o_patient_id;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN DUP_VAL_ON_INDEX THEN
            pkg_provenance.end_context;
            fail(-20117, 'Hospital number ' || p_hospital_no || ' is already registered');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    PROCEDURE update_patient (p_staff_id NUMBER, p_patient_id NUMBER, p_full_name VARCHAR2, p_blood_group VARCHAR2,
                              p_ward VARCHAR2, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'UPDATE_PATIENT', p_reason);
        need_reason(p_reason, 'Changing a patient''s details');
        UPDATE patients SET full_name = TRIM(p_full_name), blood_group = p_blood_group, ward = p_ward
        WHERE patient_id = p_patient_id;
        IF SQL%ROWCOUNT = 0 THEN
            fail(-20118, 'Patient ' || p_patient_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- Suitable bags in stock now for this patient: the right component, IN_STOCK,
    -- and a blood group that may be given (unknown group: any bag counts).
    FUNCTION bags_available (p_patient_id NUMBER, p_component VARCHAR2) RETURN NUMBER IS
        v_n NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v_n
        FROM blood_bags b, patients p
        WHERE p.patient_id = p_patient_id AND b.component = p_component AND b.status = 'IN_STOCK'
          AND NVL(pkg_bank.compatible(b.component, b.blood_group, p.blood_group), 'Y') <> 'N';
        RETURN v_n;
    END;

    -- The payment taken at the desk: per bag = the 6 tests + processing of the
    -- component; the price list used is frozen into LINES.
    PROCEDURE take_payment (p_staff_id NUMBER, p_request_id NUMBER, p_component VARCHAR2, p_units NUMBER) IS
        v_tests NUMBER;
        v_proc  NUMBER;
        v_lines CLOB;
    BEGIN
        SELECT SUM(amount) INTO v_tests FROM charge_rates WHERE kind = 'TEST';
        SELECT amount INTO v_proc FROM charge_rates WHERE kind = 'PROCESSING' AND component = p_component;
        SELECT JSON_OBJECT(
                 'tests' VALUE (SELECT JSON_ARRAYAGG(JSON_OBJECT('item' VALUE label, 'amount' VALUE amount) ORDER BY sort_no)
                                FROM charge_rates WHERE kind = 'TEST'),
                 'processing' VALUE (SELECT JSON_OBJECT('item' VALUE label, 'amount' VALUE amount)
                                     FROM charge_rates WHERE kind = 'PROCESSING' AND component = p_component)
                 RETURNING CLOB)
        INTO v_lines FROM dual;
        INSERT INTO payments (receipt_no, request_id, units, test_charge, process_charge, total_amount, lines, paid_by)
        VALUES ('RC-' || TO_CHAR(SYSDATE, 'YYMMDD') || '-' || LPAD(p_request_id, 4, '0'), p_request_id, p_units,
                v_tests, v_proc, p_units * (v_tests + v_proc), v_lines, p_staff_id);
    END;

    PROCEDURE request_blood (p_staff_id NUMBER, p_patient_id NUMBER, p_component VARCHAR2, p_units NUMBER,
                             p_urgency VARCHAR2, p_doctor VARCHAR2, o_request_id OUT NUMBER,
                             p_blood_group VARCHAR2 DEFAULT NULL) IS
        v_have NUMBER;
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'REQUEST_BLOOD');
        IF p_blood_group IS NOT NULL THEN       -- fill in a group that was not known yet
            UPDATE patients SET blood_group = p_blood_group WHERE patient_id = p_patient_id AND blood_group IS NULL;
        END IF;
        v_have := bags_available(p_patient_id, p_component);
        IF v_have < p_units THEN
            fail(-20150, 'Not enough in stock for this patient: ' || v_have || ' suitable bag(s), '
                         || p_units || ' asked for');
        END IF;
        INSERT INTO blood_requests (patient_id, component, units_needed, urgency, doctor_name, status)
        VALUES (p_patient_id, p_component, p_units, p_urgency, TRIM(p_doctor), 'REQUESTED')
        RETURNING request_id INTO o_request_id;
        take_payment(p_staff_id, o_request_id, p_component, p_units);
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE mark_sample_collected (p_staff_id NUMBER, p_request_id NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'MARK_SAMPLE_COLLECTED');
        IF request_status(p_request_id) <> 'REQUESTED' THEN
            fail(-20119, 'The sample for this request was already collected');
        END IF;
        UPDATE blood_requests SET status = 'SAMPLE_COLLECTED' WHERE request_id = p_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE cancel_request (p_staff_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2) IS
        v_was   blood_requests.status%TYPE;
        v_given NUMBER;
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'CANCEL_REQUEST', p_reason);
        need_reason(p_reason, 'Cancelling a request');
        v_was := request_status(p_request_id);
        SELECT COUNT(*) INTO v_given FROM transfusions WHERE request_id = p_request_id;
        IF v_was IN ('ISSUED', 'COMPLETED', 'CANCELLED') OR v_given > 0 THEN   -- a bag already given
            fail(-20120, 'This request can no longer be cancelled (blood already sent or request closed)');
        END IF;
        UPDATE blood_requests SET status = 'CANCELLED' WHERE request_id = p_request_id;
        -- the money: back if the crossmatch was not done yet, kept after it
        UPDATE payments
        SET status = CASE WHEN v_was IN ('REQUESTED', 'SAMPLE_COLLECTED', 'CROSSMATCHING', 'NO_MATCH')
                          THEN 'REFUNDED' ELSE 'NOT_REFUNDED' END,
            settled_by = p_staff_id, settled_at = SYSTIMESTAMP, settle_note = p_reason
        WHERE request_id = p_request_id;
        release_reservations(p_request_id, 'Request ' || p_request_id || ' cancelled');
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE record_transfusion (p_staff_id NUMBER, p_request_id NUMBER, p_bag_id NUMBER, o_transfusion_id OUT NUMBER) IS
        v_ok NUMBER;
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'RECORD_TRANSFUSION');
        SELECT COUNT(*) INTO v_ok FROM v_crossmatch_now x JOIN blood_bags b ON b.bag_id = x.bag_id
        WHERE x.request_id = p_request_id AND x.bag_id = p_bag_id AND x.result = 'COMPATIBLE' AND b.status = 'ISSUED';
        IF v_ok = 0 THEN
            fail(-20121, 'This bag was not sent out for this patient');
        END IF;
        INSERT INTO transfusions (request_id, bag_id, recorded_by)
        VALUES (p_request_id, p_bag_id, p_staff_id)
        RETURNING transfusion_id INTO o_transfusion_id;           -- TRG_TRANSFUSION_GIVEN does the rest
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- ================================================================== LAB OFFICER
    PROCEDURE collect_blood (p_staff_id NUMBER, p_donor_id NUMBER, p_volume_ml NUMBER, p_hemoglobin NUMBER,
                             p_weight_kg NUMBER, p_bp_systolic NUMBER, p_bp_diastolic NUMBER, p_pulse NUMBER,
                             p_temperature NUMBER, p_questions_ok VARCHAR2,
                             p_components VARCHAR2, o_donation_id OUT NUMBER,
                             p_blood_group VARCHAR2 DEFAULT NULL) IS
        v_elig   donors.eligibility%TYPE;
        v_group  donors.blood_group%TYPE;
        v_last   TIMESTAMP WITH TIME ZONE;
        v_code   donations.donation_code%TYPE;
        v_comp   VARCHAR2(10);
        v_unit   NUMBER;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'COLLECT_BLOOD');
        BEGIN
            SELECT eligibility, blood_group INTO v_elig, v_group FROM donors WHERE donor_id = p_donor_id;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            fail(-20116, 'Donor ' || p_donor_id || ' does not exist');
        END;
        IF v_elig <> 'ELIGIBLE' THEN
            fail(-20123, 'This donor is deferred and may not donate');
        END IF;
        SELECT MAX(collected_at) INTO v_last FROM donations WHERE donor_id = p_donor_id;
        IF next_donation_date(p_donor_id) > TRUNC(SYSDATE) THEN
            fail(-20124, 'This donor gave blood on ' || TO_CHAR(v_last, 'DD Mon YYYY') ||
                         ' and may donate again from ' || TO_CHAR(next_donation_date(p_donor_id), 'DD Mon YYYY'));
        END IF;
        IF NVL(p_questions_ok, 'N') <> 'Y' THEN
            fail(-20125, 'The donor did not pass the health questions');
        END IF;
        IF p_hemoglobin < c_min_hemoglobin THEN
            fail(-20125, 'Hemoglobin ' || p_hemoglobin || ' g/dL is too low to donate (needs ' || c_min_hemoglobin || ')');
        END IF;
        IF p_weight_kg < CASE WHEN p_volume_ml <= 350 THEN 45 ELSE 50 END THEN
            fail(-20125, 'Weight ' || p_weight_kg || ' kg is too low for ' || p_volume_ml ||
                         ' ml (needs 45 kg for 350 ml, 50 kg for 450 ml)');
        END IF;
        IF p_bp_systolic NOT BETWEEN 100 AND 180 OR p_bp_diastolic NOT BETWEEN 60 AND 100 THEN
            fail(-20125, 'Blood pressure ' || p_bp_systolic || '/' || p_bp_diastolic || ' is outside 100-180 / 60-100');
        END IF;
        IF p_pulse NOT BETWEEN 50 AND 100 THEN
            fail(-20125, 'Pulse ' || p_pulse || ' is outside 50-100 per minute');
        END IF;
        IF p_temperature > 37.5 THEN
            fail(-20125, 'Temperature ' || p_temperature || ' C: the donor has a fever');
        END IF;
        IF TRIM(p_components) IS NULL THEN
            fail(-20126, 'Choose at least one kind of bag to make');
        END IF;

        IF p_blood_group IS NOT NULL THEN       -- as told by the donor; the lab test confirms it
            UPDATE donors SET blood_group = p_blood_group WHERE donor_id = p_donor_id AND blood_group IS NULL;
        END IF;
        SELECT 'DN' || TO_CHAR(1001 + COUNT(*)) INTO v_code FROM donations;
        INSERT INTO donations (donation_code, donor_id, status, volume_ml, hemoglobin, weight_kg, bp_systolic,
                               bp_diastolic, pulse, temperature_c, questions_ok, collected_by)
        VALUES (v_code, p_donor_id, 'COLLECTED', p_volume_ml, p_hemoglobin, p_weight_kg, p_bp_systolic,
                p_bp_diastolic, p_pulse, p_temperature, 'Y', p_staff_id)
        RETURNING donation_id INTO o_donation_id;

        FOR i IN 1 .. REGEXP_COUNT(p_components, '[^,]+') LOOP
            v_comp := UPPER(TRIM(REGEXP_SUBSTR(p_components, '[^,]+', 1, i)));
            v_unit := home_unit(v_comp);
            INSERT INTO blood_bags (barcode, donation_id, component, blood_group, volume_ml, status, unit_id, expires_at)
            VALUES (v_code || '-' || v_comp, o_donation_id, v_comp, v_group,
                    CASE v_comp WHEN 'RBC' THEN 280 WHEN 'PLASMA' THEN 220 ELSE 50 END,
                    'IN_TESTING', v_unit,
                    SYSTIMESTAMP + NUMTODSINTERVAL(CASE v_comp WHEN 'RBC' THEN 42 WHEN 'PLASMA' THEN 365 ELSE 5 END, 'DAY'));
        END LOOP;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE start_testing (p_staff_id NUMBER, p_donation_id NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'START_TESTING');
        UPDATE donations SET status = 'TESTING', tested_by = p_staff_id
        WHERE donation_id = p_donation_id AND status = 'COLLECTED';
        IF SQL%ROWCOUNT = 0 THEN
            fail(-20127, 'This donation is not waiting to be tested');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE record_tests (p_staff_id NUMBER, p_donation_id NUMBER, p_hiv VARCHAR2, p_hbv VARCHAR2, p_hcv VARCHAR2,
                            p_syphilis VARCHAR2, p_malaria VARCHAR2, p_blood_group VARCHAR2, p_reason VARCHAR2 DEFAULT NULL) IS
        d         donations%ROWTYPE;
        v_changes NUMBER := 0;
        v_fixes   NUMBER := 0;
        PROCEDURE cmp (p_old VARCHAR2, p_new VARCHAR2) IS
        BEGIN
            IF p_new IS NOT NULL AND NVL(p_old, '-') <> p_new THEN
                v_changes := v_changes + 1;
                IF p_old IS NOT NULL THEN
                    v_fixes := v_fixes + 1;
                END IF;
            END IF;
        END;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'RECORD_TESTS', p_reason);
        BEGIN
            SELECT * INTO d FROM donations WHERE donation_id = p_donation_id FOR UPDATE;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            fail(-20128, 'Donation ' || p_donation_id || ' does not exist');
        END;
        cmp(d.test_hiv, p_hiv); cmp(d.test_hbv, p_hbv); cmp(d.test_hcv, p_hcv);
        cmp(d.test_syphilis, p_syphilis); cmp(d.test_malaria, p_malaria); cmp(d.test_blood_group, p_blood_group);
        IF v_changes = 0 THEN
            fail(-20130, 'Nothing changed: these results are already recorded');
        END IF;
        IF v_fixes > 0 THEN
            need_reason(p_reason, 'Changing a result that was already entered');
        END IF;
        IF d.status = 'COLLECTED' THEN                     -- entering results starts the testing
            UPDATE donations SET status = 'TESTING' WHERE donation_id = p_donation_id;
        END IF;

        UPDATE donations                                   -- TRG_DONATION_FLOW decides PASSED / FAILED
        SET test_hiv = NVL(p_hiv, test_hiv), test_hbv = NVL(p_hbv, test_hbv), test_hcv = NVL(p_hcv, test_hcv),
            test_syphilis = NVL(p_syphilis, test_syphilis), test_malaria = NVL(p_malaria, test_malaria),
            test_blood_group = NVL(p_blood_group, test_blood_group), tested_by = p_staff_id
        WHERE donation_id = p_donation_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE fail_donation (p_staff_id NUMBER, p_donation_id NUMBER, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'FAIL_DONATION', p_reason);
        need_reason(p_reason, 'Failing a donation that had passed');
        UPDATE donations SET status = 'FAILED' WHERE donation_id = p_donation_id AND status = 'PASSED';
        IF SQL%ROWCOUNT = 0 THEN
            fail(-20131, 'Only a donation that has passed can be marked failed');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE start_crossmatch (p_staff_id NUMBER, p_request_id NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'START_CROSSMATCH');
        IF request_status(p_request_id) NOT IN ('SAMPLE_COLLECTED', 'NO_MATCH') THEN
            fail(-20132, 'The patient''s sample is not waiting for a crossmatch');
        END IF;
        UPDATE blood_requests SET status = 'CROSSMATCHING' WHERE request_id = p_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- When the last bag the request needs passes, the crossmatch is done: the
    -- database moves the request on by itself, as an automatic follow-up of
    -- the lab's action (the mirror of a kept bag becoming unusable, which
    -- moves it back). Done here, not in TRG_CROSSMATCH_RESERVE: a row trigger
    -- on CROSSMATCHES may not count CROSSMATCHES.
    PROCEDURE crossmatch_complete (p_request_id NUMBER) IS
        v_need NUMBER;
        v_kept NUMBER;
    BEGIN
        IF request_status(p_request_id) <> 'CROSSMATCHING' THEN
            RETURN;
        END IF;
        SELECT units_needed INTO v_need FROM blood_requests WHERE request_id = p_request_id;
        SELECT COUNT(*) INTO v_kept FROM v_crossmatch_now x JOIN blood_bags b ON b.bag_id = x.bag_id
        WHERE x.request_id = p_request_id AND x.result = 'COMPATIBLE' AND b.status IN ('RESERVED', 'ISSUED', 'TRANSFUSED');
        IF v_kept >= v_need THEN
            pkg_provenance.begin_automatic('CROSSMATCH_COMPLETE',
                v_kept || ' of ' || v_need || ' bag(s) passed the crossmatch: request ' || p_request_id || ' is ready to issue');
            UPDATE blood_requests SET status = 'CROSSMATCH_DONE' WHERE request_id = p_request_id;
            pkg_provenance.end_automatic;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_automatic;
        RAISE;
    END;

    PROCEDURE crossmatch_bag (p_staff_id NUMBER, p_request_id NUMBER, p_bag_id NUMBER, p_result VARCHAR2) IS
        v_need_comp blood_requests.component%TYPE;
        v_patient   patients.blood_group%TYPE;
        v_bag       blood_bags%ROWTYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'CROSSMATCH_BAG');
        IF request_status(p_request_id) IN ('SAMPLE_COLLECTED', 'NO_MATCH') THEN   -- first bag starts the crossmatch
            UPDATE blood_requests SET status = 'CROSSMATCHING' WHERE request_id = p_request_id;
        ELSIF request_status(p_request_id) <> 'CROSSMATCHING' THEN
            fail(-20133, 'Collect the patient''s sample first');
        END IF;
        SELECT r.component, p.blood_group INTO v_need_comp, v_patient
        FROM blood_requests r JOIN patients p ON p.patient_id = r.patient_id WHERE r.request_id = p_request_id;
        SELECT * INTO v_bag FROM blood_bags WHERE bag_id = p_bag_id;
        IF v_bag.status <> 'IN_STOCK' OR v_bag.component <> v_need_comp THEN
            fail(-20134, 'Bag ' || v_bag.barcode || ' is not an in-stock ' || v_need_comp || ' bag');
        END IF;
        IF p_result = 'COMPATIBLE' AND compatible(v_bag.component, v_bag.blood_group, v_patient) = 'N' THEN
            fail(-20135, 'Group ' || v_bag.blood_group || ' ' || v_bag.component || ' cannot be given to a ' ||
                         v_patient || ' patient');
        END IF;
        INSERT INTO crossmatches (request_id, bag_id, result, done_by)   -- compatible -> TRG_CROSSMATCH_RESERVE
        VALUES (p_request_id, p_bag_id, p_result, p_staff_id);
        IF p_result = 'COMPATIBLE' THEN
            crossmatch_complete(p_request_id);       -- the last bag needed: crossmatch done
        END IF;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN DUP_VAL_ON_INDEX THEN
            pkg_provenance.end_context;
            fail(-20136, 'This bag was already crossmatched for this patient');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    PROCEDURE correct_crossmatch (p_staff_id NUMBER, p_crossmatch_id NUMBER, p_result VARCHAR2, p_reason VARCHAR2) IS
        x         crossmatches%ROWTYPE;
        v_bag     blood_bags%ROWTYPE;
        v_patient patients.blood_group%TYPE;
        v_newer   NUMBER;
        v_req     blood_requests.status%TYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'CORRECT_CROSSMATCH', p_reason);
        need_reason(p_reason, 'Correcting a crossmatch');
        BEGIN
            SELECT * INTO x FROM crossmatches WHERE crossmatch_id = p_crossmatch_id;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            fail(-20140, 'Crossmatch ' || p_crossmatch_id || ' does not exist');
        END;
        SELECT COUNT(*) INTO v_newer FROM crossmatches WHERE supersedes_id = x.crossmatch_id;
        IF v_newer > 0 THEN
            fail(-20141, 'This crossmatch was already corrected; correct the latest one');
        END IF;
        IF x.result = p_result THEN
            fail(-20142, 'The result is already ' || LOWER(p_result));
        END IF;
        v_req := request_status(x.request_id);
        SELECT * INTO v_bag FROM blood_bags WHERE bag_id = x.bag_id;
        IF v_req NOT IN ('CROSSMATCHING', 'CROSSMATCH_DONE', 'NO_MATCH')
           OR v_bag.status IN ('ISSUED', 'TRANSFUSED', 'RECALLED') THEN
            fail(-20143, 'The blood already left the lab: recall the bag instead');
        END IF;
        IF p_result = 'COMPATIBLE' THEN
            SELECT p.blood_group INTO v_patient
            FROM blood_requests r JOIN patients p ON p.patient_id = r.patient_id WHERE r.request_id = x.request_id;
            IF v_bag.status <> 'IN_STOCK' THEN
                fail(-20134, 'Bag ' || v_bag.barcode || ' is no longer in stock');
            END IF;
            IF compatible(v_bag.component, v_bag.blood_group, v_patient) = 'N' THEN
                fail(-20135, 'Group ' || v_bag.blood_group || ' ' || v_bag.component || ' cannot be given to a ' ||
                             v_patient || ' patient');
            END IF;
            IF v_req = 'NO_MATCH' THEN
                UPDATE blood_requests SET status = 'CROSSMATCHING' WHERE request_id = x.request_id;
            END IF;
        END IF;
        -- TRG_DECISION_CROSSMATCH freezes the inputs; TRG_CROSSMATCH_RESERVE keeps
        -- the bag (compatible) or puts it back in stock (incompatible)
        INSERT INTO crossmatches (request_id, bag_id, result, done_by, revision_no, supersedes_id, correction_reason)
        VALUES (x.request_id, x.bag_id, p_result, p_staff_id, x.revision_no + 1, x.crossmatch_id, p_reason);
        IF p_result = 'COMPATIBLE' THEN
            crossmatch_complete(x.request_id);
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE finish_crossmatch (p_staff_id NUMBER, p_request_id NUMBER) IS
        v_need NUMBER;
        v_kept NUMBER;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'FINISH_CROSSMATCH');
        IF request_status(p_request_id) = 'CROSSMATCH_DONE' THEN   -- already done by itself
            pkg_provenance.end_context;
            RETURN;
        END IF;
        IF request_status(p_request_id) <> 'CROSSMATCHING' THEN
            fail(-20133, 'This request is not being crossmatched');
        END IF;
        SELECT units_needed INTO v_need FROM blood_requests WHERE request_id = p_request_id;
        SELECT COUNT(*) INTO v_kept FROM v_crossmatch_now x JOIN blood_bags b ON b.bag_id = x.bag_id
        WHERE x.request_id = p_request_id AND x.result = 'COMPATIBLE' AND b.status IN ('RESERVED', 'ISSUED', 'TRANSFUSED');
        IF v_kept < v_need THEN
            fail(-20137, v_kept || ' of ' || v_need || ' compatible bag(s) kept so far; crossmatch more bags first');
        END IF;
        UPDATE blood_requests SET status = 'CROSSMATCH_DONE' WHERE request_id = p_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE mark_no_match (p_staff_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'MARK_NO_MATCH', p_reason);
        need_reason(p_reason, 'No match');
        UPDATE blood_requests SET status = 'NO_MATCH' WHERE request_id = p_request_id;
        release_reservations(p_request_id, 'No full match for request ' || p_request_id);
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE issue_blood (p_staff_id NUMBER, p_request_id NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'ISSUE_BLOOD');
        IF request_status(p_request_id) <> 'CROSSMATCH_DONE' THEN
            fail(-20138, 'Finish the crossmatch before sending the blood');
        END IF;
        UPDATE blood_bags SET status = 'ISSUED'
        WHERE status = 'RESERVED'
          AND bag_id IN (SELECT bag_id FROM v_crossmatch_now WHERE request_id = p_request_id AND result = 'COMPATIBLE');
        UPDATE blood_requests SET status = 'ISSUED' WHERE request_id = p_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE give_blood (p_staff_id NUMBER, p_request_id NUMBER) IS
        v_need NUMBER;
        v_kept NUMBER;
        v_st   blood_requests.status%TYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'GIVE_BLOOD');
        v_st := request_status(p_request_id);
        IF v_st NOT IN ('CROSSMATCHING', 'CROSSMATCH_DONE', 'ISSUED') THEN
            fail(-20138, 'Crossmatch the blood first');
        END IF;
        SELECT units_needed INTO v_need FROM blood_requests WHERE request_id = p_request_id;
        SELECT COUNT(*) INTO v_kept FROM v_crossmatch_now x JOIN blood_bags b ON b.bag_id = x.bag_id
        WHERE x.request_id = p_request_id AND x.result = 'COMPATIBLE' AND b.status IN ('RESERVED', 'ISSUED', 'TRANSFUSED');
        IF v_kept < v_need THEN
            fail(-20137, 'Only ' || v_kept || ' of ' || v_need || ' bag(s) passed the crossmatch');
        END IF;
        IF v_st = 'CROSSMATCHING' THEN
            UPDATE blood_requests SET status = 'CROSSMATCH_DONE' WHERE request_id = p_request_id;
            v_st := 'CROSSMATCH_DONE';
        END IF;
        IF v_st = 'CROSSMATCH_DONE' THEN
            UPDATE blood_bags SET status = 'ISSUED'
            WHERE status = 'RESERVED'
              AND bag_id IN (SELECT bag_id FROM v_crossmatch_now WHERE request_id = p_request_id AND result = 'COMPATIBLE');
            UPDATE blood_requests SET status = 'ISSUED' WHERE request_id = p_request_id;
        END IF;
        FOR b IN (SELECT x.bag_id FROM v_crossmatch_now x JOIN blood_bags bb ON bb.bag_id = x.bag_id
                  WHERE x.request_id = p_request_id AND x.result = 'COMPATIBLE' AND bb.status = 'ISSUED') LOOP
            INSERT INTO transfusions (request_id, bag_id, recorded_by)     -- TRG_TRANSFUSION_GIVEN: bag TRANSFUSED,
            VALUES (p_request_id, b.bag_id, p_staff_id);                    -- request COMPLETED when all are given
        END LOOP;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE give_bag (p_staff_id NUMBER, p_request_id NUMBER, p_bag_id NUMBER) IS
        v_ok NUMBER;
        v_st blood_requests.status%TYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'GIVE_BAG');
        v_st := request_status(p_request_id);
        IF v_st NOT IN ('CROSSMATCHING', 'CROSSMATCH_DONE', 'ISSUED') THEN
            fail(-20138, 'This request has no bag ready to give');
        END IF;
        SELECT COUNT(*) INTO v_ok FROM v_crossmatch_now x JOIN blood_bags b ON b.bag_id = x.bag_id
        WHERE x.request_id = p_request_id AND x.bag_id = p_bag_id AND x.result = 'COMPATIBLE' AND b.status = 'RESERVED';
        IF v_ok = 0 THEN
            fail(-20144, 'This bag has not passed the crossmatch for this patient (or was already given)');
        END IF;
        -- the request shows "Issued" once its crossmatch is done and blood starts going out
        IF v_st = 'CROSSMATCH_DONE' THEN
            UPDATE blood_requests SET status = 'ISSUED' WHERE request_id = p_request_id;
        END IF;
        UPDATE blood_bags SET status = 'ISSUED' WHERE bag_id = p_bag_id;
        INSERT INTO transfusions (request_id, bag_id, recorded_by)     -- TRG_TRANSFUSION_GIVEN: bag TRANSFUSED,
        VALUES (p_request_id, p_bag_id, p_staff_id);                    -- request COMPLETED when every bag is given
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE quarantine_bag (p_staff_id NUMBER, p_bag_id NUMBER, p_reason VARCHAR2) IS
        v_status blood_bags.status%TYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'QUARANTINE_BAG', p_reason);
        need_reason(p_reason, 'Quarantining a bag');
        v_status := bag_status(p_bag_id);
        IF v_status NOT IN ('IN_STOCK', 'RESERVED', 'ISSUED') THEN
            fail(-20139, 'A ' || LOWER(REPLACE(v_status, '_', ' ')) || ' bag cannot be quarantined');
        END IF;
        UPDATE blood_bags SET status = CASE WHEN v_status = 'ISSUED' THEN 'RECALLED' ELSE 'QUARANTINED' END
        WHERE bag_id = p_bag_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE return_bag (p_staff_id NUMBER, p_bag_id NUMBER) IS
        v_comp blood_bags.component%TYPE;
        v_unit NUMBER;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'RETURN_BAG');
        IF bag_status(p_bag_id) <> 'RECALLED' THEN
            fail(-20139, 'Only a recalled bag can be taken back');
        END IF;
        SELECT component INTO v_comp FROM blood_bags WHERE bag_id = p_bag_id;
        v_unit := home_unit(v_comp);
        UPDATE blood_bags SET status = 'QUARANTINED', unit_id = v_unit WHERE bag_id = p_bag_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE move_bag (p_staff_id NUMBER, p_bag_id NUMBER, p_unit_id NUMBER, p_reason VARCHAR2 DEFAULT NULL) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'MOVE_BAG', p_reason);
        IF bag_status(p_bag_id) NOT IN ('IN_TESTING', 'IN_STOCK', 'RESERVED', 'QUARANTINED') THEN
            fail(-20139, 'Only a bag that is in the lab can be moved');
        END IF;
        UPDATE blood_bags SET unit_id = p_unit_id WHERE bag_id = p_bag_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE record_temperature (p_staff_id NUMBER, p_unit_id NUMBER, p_temp NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'RECORD_TEMPERATURE');
        UPDATE storage_units SET last_temp_c = p_temp, last_reading_at = SYSTIMESTAMP   -- TRG_FRIDGE_TEMPERATURE
        WHERE unit_id = p_unit_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- ================================================================== ADMIN
    PROCEDURE release_bag (p_staff_id NUMBER, p_bag_id NUMBER, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'ADMIN', 'RELEASE_BAG', p_reason);
        need_reason(p_reason, 'Releasing a bag');
        IF bag_status(p_bag_id) <> 'QUARANTINED' THEN
            fail(-20139, 'Only a quarantined bag can be released');
        END IF;
        UPDATE blood_bags SET status = 'IN_STOCK' WHERE bag_id = p_bag_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE discard_bag (p_staff_id NUMBER, p_bag_id NUMBER, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'ADMIN', 'DISCARD_BAG', p_reason);
        need_reason(p_reason, 'Discarding a bag');
        IF bag_status(p_bag_id) NOT IN ('QUARANTINED', 'RECALLED') THEN
            fail(-20139, 'Only a quarantined or recalled bag can be discarded');
        END IF;
        UPDATE blood_bags SET status = 'DISCARDED' WHERE bag_id = p_bag_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE create_staff (p_staff_id NUMBER, p_username VARCHAR2, p_full_name VARCHAR2, p_role VARCHAR2,
                            p_hash VARCHAR2, o_new_id OUT NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'ADMIN', 'CREATE_STAFF');
        INSERT INTO staff (username, full_name, staff_role, password_hash)
        VALUES (LOWER(TRIM(p_username)), TRIM(p_full_name), p_role, p_hash)
        RETURNING staff_id INTO o_new_id;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN DUP_VAL_ON_INDEX THEN
            pkg_provenance.end_context;
            fail(-20140, 'The username ' || p_username || ' is taken');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    PROCEDURE set_password (p_staff_id NUMBER, p_target_id NUMBER, p_hash VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'ADMIN', 'SET_PASSWORD', 'Password set or reset');
        UPDATE staff SET password_hash = p_hash WHERE staff_id = p_target_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE set_staff_active (p_staff_id NUMBER, p_target_id NUMBER, p_active VARCHAR2, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'ADMIN', CASE WHEN p_active = 'Y' THEN 'ENABLE_STAFF' ELSE 'DISABLE_STAFF' END, p_reason);
        need_reason(p_reason, 'Enabling or disabling an account');
        IF p_target_id = p_staff_id THEN
            fail(-20141, 'You cannot disable your own account');
        END IF;
        UPDATE staff SET is_active = p_active WHERE staff_id = p_target_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- ================================================================== ALERTS
    PROCEDURE acknowledge_alert (p_staff_id NUMBER, p_alert_id NUMBER, p_note VARCHAR2) IS
        v_target alerts.target_role%TYPE;
        v_status alerts.alert_status%TYPE;
        v_role   VARCHAR2(20);
    BEGIN
        begin_action(p_staff_id, NULL, 'ACKNOWLEDGE_ALERT', p_note);
        v_role := pkg_provenance.current_role;
        SELECT target_role, alert_status INTO v_target, v_status FROM alerts WHERE alert_id = p_alert_id;
        IF v_status <> 'OPEN' THEN
            fail(-20142, 'This alert was already acknowledged');
        END IF;
        IF v_target <> v_role AND v_role <> 'ADMIN' THEN
            fail(-20143, 'This alert is for the ' || LOWER(REPLACE(v_target, '_', ' ')) || '; only they can acknowledge it');
        END IF;
        need_reason(p_note, 'Acknowledging an alert (say what was done)');
        UPDATE alerts SET alert_status = 'ACKNOWLEDGED', acknowledged_by = p_staff_id,
                          acknowledged_at = SYSTIMESTAMP, ack_note = p_note
        WHERE alert_id = p_alert_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- ================================================================== SYSTEM
    PROCEDURE expire_bags IS
    BEGIN
        pkg_provenance.set_system_context('EXPIRE_BAGS', 'Hourly check of use-by dates');
        UPDATE blood_bags SET status = 'EXPIRED'
        WHERE status IN ('IN_STOCK', 'RESERVED', 'QUARANTINED') AND expires_at <= SYSTIMESTAMP;
        pkg_provenance.end_context;
        COMMIT;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

END pkg_bank;
/
SHOW ERRORS PACKAGE BODY pkg_bank
