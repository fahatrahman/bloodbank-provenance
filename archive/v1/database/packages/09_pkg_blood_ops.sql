/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/packages/09_pkg_blood_ops.sql
   Purpose : PKG_BLOOD_OPS - the business procedures. The web app (and the
             sample data script) change data ONLY through these, so every
             change is tied to a staff member, a role and (where needed) a
             reason.
   Run as  : BLOODBANK (called by database/install.sql)

   Every procedure follows the same pattern:
     1. begin_action  -> pkg_provenance.set_context(staff, action, reason)
                         and check the staff member's role
     2. validate and change data (triggers log everything, cascades run)
     3. pkg_provenance.end_context
   Procedures do NOT commit: the caller (web app / script) commits, so a
   failed action leaves nothing behind.

   Error numbers: -20101..-20199 (business rules), -20001..-20010 (state
   machine and audit protection, raised by triggers).
   ====================================================================== */

PROMPT --- 09: PKG_BLOOD_OPS

CREATE OR REPLACE PACKAGE pkg_blood_ops AS

    -- ADMIN ----------------------------------------------------------------
    PROCEDURE create_staff (p_admin_id NUMBER, p_full_name VARCHAR2, p_username VARCHAR2,
                            p_role VARCHAR2, p_facility_id NUMBER, o_staff_id OUT NUMBER);
    -- only the admin may destroy a bag or let a quarantined bag back into stock
    PROCEDURE discard_component (p_admin_id NUMBER, p_component_id NUMBER, p_reason VARCHAR2);
    PROCEDURE release_component (p_admin_id NUMBER, p_component_id NUMBER, p_reason VARCHAR2);

    -- FRONT DESK -------------------------------------------------------------
    PROCEDURE register_donor (p_staff_id NUMBER, p_national_id VARCHAR2, p_full_name VARCHAR2,
                              p_date_of_birth DATE, p_sex CHAR, p_blood_group VARCHAR2,
                              p_phone VARCHAR2, o_donor_id OUT NUMBER);
    PROCEDURE register_donation (p_staff_id NUMBER, p_donor_id NUMBER, p_facility_id NUMBER,
                                 o_donation_id OUT NUMBER);
    PROCEDURE register_patient (p_staff_id NUMBER, p_facility_id NUMBER, p_hospital_no VARCHAR2,
                                p_full_name VARCHAR2, p_date_of_birth DATE, p_sex CHAR,
                                p_blood_group VARCHAR2, p_ward VARCHAR2, o_patient_id OUT NUMBER);
    PROCEDURE create_request (p_staff_id NUMBER, p_patient_id NUMBER, p_doctor VARCHAR2,
                              p_type_code VARCHAR2, p_units NUMBER, p_urgency VARCHAR2,
                              o_request_id OUT NUMBER);
    PROCEDURE mark_sample_collected (p_staff_id NUMBER, p_request_id NUMBER);
    PROCEDURE confirm_delivery (p_staff_id NUMBER, p_request_id NUMBER);
    PROCEDURE record_transfusion (p_staff_id NUMBER, p_request_id NUMBER, p_component_id NUMBER,
                                  o_transfusion_id OUT NUMBER);
    PROCEDURE cancel_request (p_staff_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2);
    -- a reaction after a transfusion (serious ones start the trace-back)
    PROCEDURE report_reaction (p_staff_id NUMBER, p_transfusion_id NUMBER, p_type VARCHAR2,
                               p_severity VARCHAR2, p_notes VARCHAR2, o_reaction_id OUT NUMBER);

    -- LAB OFFICER ------------------------------------------------------------
    PROCEDURE record_collection (p_staff_id NUMBER, p_donation_id NUMBER,
                                 p_volume_ml NUMBER, p_hemoglobin NUMBER);
    PROCEDURE separate_components (p_staff_id NUMBER, p_donation_id NUMBER,
                                   p_type_list VARCHAR2 DEFAULT 'RBC,PLASMA,PLATELETS');
    PROCEDURE record_test_result (p_staff_id NUMBER, p_donation_id NUMBER, p_test_code VARCHAR2,
                                  p_result VARCHAR2, p_value VARCHAR2 DEFAULT NULL,
                                  p_reason VARCHAR2 DEFAULT NULL);
    -- the whole lab report of one donation in one go, e.g.
    -- 'HIV=NEGATIVE,HBV=NEGATIVE,HCV=NEGATIVE,SYPHILIS=NEGATIVE,MALARIA=NEGATIVE,ABO_RH=DONE:A+'
    -- recorded as ONE action, so the audit shows one report; only tests whose
    -- result changes are written; changing an entered result needs p_reason
    PROCEDURE record_test_report (p_staff_id NUMBER, p_donation_id NUMBER, p_results VARCHAR2,
                                  p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE move_component (p_staff_id NUMBER, p_component_id NUMBER, p_to_unit_id NUMBER,
                              p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE perform_crossmatch (p_staff_id NUMBER, p_request_id NUMBER, p_component_id NUMBER,
                                  p_lab_result VARCHAR2, o_crossmatch_id OUT NUMBER);
    PROCEDURE approve_crossmatch (p_staff_id NUMBER, p_crossmatch_id NUMBER,
                                  p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE reject_crossmatch (p_staff_id NUMBER, p_crossmatch_id NUMBER, p_reason VARCHAR2);
    PROCEDURE mark_no_match (p_staff_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2);
    PROCEDURE issue_components (p_staff_id NUMBER, p_request_id NUMBER);
    -- the lab takes back its own clearance: the bag goes to quarantine
    -- (or, if already issued, is recalled); the lab can never discard
    -- p_whole_donor = 'Y': the problem is with the donor's blood (test
    -- related), so every other bag from the same donor(s) is quarantined too
    PROCEDURE quarantine_component (p_staff_id NUMBER, p_component_id NUMBER, p_reason VARCHAR2,
                                    p_whole_donor CHAR DEFAULT 'N');
    -- lineage: several platelet bags -> one pooled bag; one bag -> small bags
    PROCEDURE pool_components (p_staff_id NUMBER, p_barcodes VARCHAR2, o_component_id OUT NUMBER);
    PROCEDURE split_component (p_staff_id NUMBER, p_component_id NUMBER, p_parts NUMBER);
    -- emergency: issue one bag now, crossmatch afterwards
    PROCEDURE emergency_release (p_staff_id NUMBER, p_request_id NUMBER, p_component_id NUMBER,
                                 p_reason VARCHAR2);
    PROCEDURE record_late_crossmatch (p_staff_id NUMBER, p_request_id NUMBER, p_component_id NUMBER,
                                      p_lab_result VARCHAR2);
    -- a fridge reading; p_staff_id NULL = automatic sensor. p_reading_time
    -- may be in the past (data logger downloaded later)
    PROCEDURE record_temperature (p_staff_id NUMBER, p_unit_id NUMBER, p_temperature NUMBER,
                                  p_reading_time TIMESTAMP WITH TIME ZONE DEFAULT NULL);

    -- ANY ROLE ---------------------------------------------------------------
    PROCEDURE change_status (p_staff_id NUMBER, p_entity VARCHAR2, p_entity_id NUMBER,
                             p_new_status VARCHAR2, p_reason VARCHAR2);
    -- only the role the alert was sent to may acknowledge it, with a note
    -- saying what was done about it
    PROCEDURE acknowledge_alert (p_staff_id NUMBER, p_alert_id NUMBER, p_note VARCHAR2);

    -- SYSTEM (run by the hourly job JOB_EXPIRE_COMPONENTS) ---------------
    PROCEDURE expire_components;

END pkg_blood_ops;
/
SHOW ERRORS PACKAGE pkg_blood_ops

CREATE OR REPLACE PACKAGE BODY pkg_blood_ops AS

    c_blood_groups CONSTANT VARCHAR2(100) := ',A+,A-,B+,B-,AB+,AB-,O+,O-,';

    -- ======================================================================
    -- Helpers
    -- ======================================================================
    PROCEDURE begin_action (p_staff_id NUMBER, p_required_role VARCHAR2,
                            p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL) IS
        v_role VARCHAR2(20);
    BEGIN
        pkg_provenance.set_context(p_staff_id, p_action, p_reason);
        v_role := pkg_provenance.current_role;
        IF p_required_role IS NOT NULL AND v_role <> p_required_role THEN
            RAISE_APPLICATION_ERROR(-20120, p_action || ' can only be done by ' || p_required_role ||
                                            ' (you are ' || v_role || ')');
        END IF;
    END;

    PROCEDURE fail (p_code NUMBER, p_message VARCHAR2) IS
    BEGIN
        RAISE_APPLICATION_ERROR(p_code, p_message);
    END;

    PROCEDURE check_group (p_group VARCHAR2) IS
    BEGIN
        IF p_group IS NOT NULL AND INSTR(c_blood_groups, ',' || p_group || ',') = 0 THEN
            fail(-20103, 'Invalid blood group ' || p_group);
        END IF;
    END;

    FUNCTION request_status (p_request_id NUMBER) RETURN VARCHAR2 IS
        v_status transfusion_requests.status%TYPE;
    BEGIN
        SELECT status INTO v_status FROM transfusion_requests
        WHERE request_id = p_request_id FOR UPDATE;
        RETURN v_status;
    EXCEPTION WHEN NO_DATA_FOUND THEN
        fail(-20104, 'Request ' || p_request_id || ' does not exist');
    END;

    -- ======================================================================
    -- ADMIN
    -- ======================================================================
    PROCEDURE create_staff (p_admin_id NUMBER, p_full_name VARCHAR2, p_username VARCHAR2,
                            p_role VARCHAR2, p_facility_id NUMBER, o_staff_id OUT NUMBER) IS
    BEGIN
        begin_action(p_admin_id, 'ADMIN', 'CREATE_STAFF');
        INSERT INTO staff (full_name, username, staff_role, facility_id)
        VALUES (p_full_name, LOWER(p_username), p_role, p_facility_id)
        RETURNING staff_id INTO o_staff_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- The bag's next state is checked against STATUS_TRANSITIONS by
    -- TRG_COMPONENT_STATUS_RULES: only ADMIN rows allow these two moves.
    PROCEDURE admin_bag_decision (p_admin_id NUMBER, p_component_id NUMBER, p_reason VARCHAR2,
                                  p_action VARCHAR2, p_new_status VARCHAR2) IS
    BEGIN
        begin_action(p_admin_id, 'ADMIN', p_action, p_reason);
        IF TRIM(p_reason) IS NULL THEN
            fail(-20132, p_action || ' needs a reason');
        END IF;
        UPDATE blood_components SET status = p_new_status WHERE component_id = p_component_id;
        IF SQL%ROWCOUNT = 0 THEN
            fail(-20108, 'Bag ' || p_component_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE discard_component (p_admin_id NUMBER, p_component_id NUMBER, p_reason VARCHAR2) IS
    BEGIN
        admin_bag_decision(p_admin_id, p_component_id, p_reason, 'DISCARD_COMPONENT', 'DISCARDED');
    END;

    PROCEDURE release_component (p_admin_id NUMBER, p_component_id NUMBER, p_reason VARCHAR2) IS
    BEGIN
        admin_bag_decision(p_admin_id, p_component_id, p_reason, 'RELEASE_COMPONENT', 'AVAILABLE');
    END;

    -- ======================================================================
    -- FRONT DESK
    -- ======================================================================
    PROCEDURE register_donor (p_staff_id NUMBER, p_national_id VARCHAR2, p_full_name VARCHAR2,
                              p_date_of_birth DATE, p_sex CHAR, p_blood_group VARCHAR2,
                              p_phone VARCHAR2, o_donor_id OUT NUMBER) IS
        v_age NUMBER;
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'REGISTER_DONOR');
        check_group(p_blood_group);
        v_age := TRUNC(MONTHS_BETWEEN(SYSDATE, p_date_of_birth) / 12);
        IF v_age NOT BETWEEN 18 AND 65 THEN
            fail(-20105, 'Donors must be 18 to 65 years old (age ' || v_age || ')');
        END IF;

        INSERT INTO donors (national_id, full_name, date_of_birth, sex, blood_group, phone, registered_by)
        VALUES (p_national_id, p_full_name, p_date_of_birth, p_sex, p_blood_group, p_phone, p_staff_id)
        RETURNING donor_id INTO o_donor_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE register_donation (p_staff_id NUMBER, p_donor_id NUMBER, p_facility_id NUMBER,
                                 o_donation_id OUT NUMBER) IS
        v_elig   donors.eligibility_status%TYPE;
        v_until  donors.deferred_until%TYPE;
        v_last   donors.last_donation_date%TYPE;
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'REGISTER_DONATION');
        SELECT eligibility_status, deferred_until, last_donation_date
        INTO v_elig, v_until, v_last
        FROM donors WHERE donor_id = p_donor_id;

        IF v_elig = 'PERM_DEFERRED' THEN
            fail(-20111, 'Donor is permanently deferred and may not donate');
        ELSIF v_elig = 'TEMP_DEFERRED' AND v_until > SYSDATE THEN
            fail(-20112, 'Donor is deferred until ' || TO_CHAR(v_until, 'YYYY-MM-DD'));
        ELSIF v_last > SYSDATE - 56 THEN
            fail(-20113, 'Donor last gave blood on ' || TO_CHAR(v_last, 'YYYY-MM-DD') ||
                         '; at least 56 days are required between donations');
        END IF;

        INSERT INTO donations (donation_code, donor_id, facility_id, registered_by)
        VALUES ('DN' || seq_donation_code.NEXTVAL, p_donor_id, p_facility_id, p_staff_id)
        RETURNING donation_id INTO o_donation_id;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20106, 'Donor ' || p_donor_id || ' does not exist');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    PROCEDURE register_patient (p_staff_id NUMBER, p_facility_id NUMBER, p_hospital_no VARCHAR2,
                                p_full_name VARCHAR2, p_date_of_birth DATE, p_sex CHAR,
                                p_blood_group VARCHAR2, p_ward VARCHAR2, o_patient_id OUT NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'REGISTER_PATIENT');
        check_group(p_blood_group);
        INSERT INTO patients (facility_id, hospital_no, full_name, date_of_birth, sex, blood_group, ward, registered_by)
        VALUES (p_facility_id, p_hospital_no, p_full_name, p_date_of_birth, p_sex, p_blood_group, p_ward, p_staff_id)
        RETURNING patient_id INTO o_patient_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE create_request (p_staff_id NUMBER, p_patient_id NUMBER, p_doctor VARCHAR2,
                              p_type_code VARCHAR2, p_units NUMBER, p_urgency VARCHAR2,
                              o_request_id OUT NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'CREATE_REQUEST');
        INSERT INTO transfusion_requests (patient_id, requesting_doctor, type_code, units_requested, urgency, created_by)
        VALUES (p_patient_id, p_doctor, p_type_code, p_units, NVL(p_urgency, 'ROUTINE'), p_staff_id)
        RETURNING request_id INTO o_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE mark_sample_collected (p_staff_id NUMBER, p_request_id NUMBER) IS
        v_dummy VARCHAR2(20);
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'MARK_SAMPLE_COLLECTED');
        v_dummy := request_status(p_request_id);
        UPDATE transfusion_requests SET status = 'SAMPLE_COLLECTED' WHERE request_id = p_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE confirm_delivery (p_staff_id NUMBER, p_request_id NUMBER) IS
        v_dummy VARCHAR2(20);
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'CONFIRM_DELIVERY');
        v_dummy := request_status(p_request_id);
        UPDATE transfusion_requests SET status = 'DELIVERED' WHERE request_id = p_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE record_transfusion (p_staff_id NUMBER, p_request_id NUMBER, p_component_id NUMBER,
                                  o_transfusion_id OUT NUMBER) IS
        v_status  VARCHAR2(20);
        v_patient NUMBER;
        v_ok      NUMBER;
        v_emergency CHAR(1);
        v_em_reason crossmatches.approval_reason%TYPE;
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'RECORD_TRANSFUSION');
        v_status := request_status(p_request_id);
        IF v_status <> 'DELIVERED' THEN
            fail(-20130, 'Request ' || p_request_id || ' is ' || v_status ||
                         '; confirm delivery before recording a transfusion');
        END IF;

        -- the bag must be issued AND approved for this very request
        SELECT COUNT(*) INTO v_ok
        FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
        WHERE x.request_id = p_request_id AND x.component_id = p_component_id
          AND x.approval_status = 'APPROVED' AND c.status = 'ISSUED';
        IF v_ok = 0 THEN
            fail(-20131, 'Bag ' || p_component_id || ' was not issued for request ' || p_request_id);
        END IF;

        SELECT patient_id INTO v_patient FROM transfusion_requests WHERE request_id = p_request_id;
        -- an emergency-released bag (crossmatch NOT_DONE) is flagged as such
        SELECT CASE WHEN lab_result = 'NOT_DONE' THEN 'Y' ELSE 'N' END,
               CASE WHEN lab_result = 'NOT_DONE' THEN approval_reason END
        INTO v_emergency, v_em_reason
        FROM crossmatches WHERE request_id = p_request_id AND component_id = p_component_id;

        INSERT INTO transfusions (request_id, component_id, patient_id, recorded_by, started_at,
                                  is_emergency, emergency_reason)
        VALUES (p_request_id, p_component_id, v_patient, p_staff_id, SYSTIMESTAMP, v_emergency, v_em_reason)
        RETURNING transfusion_id INTO o_transfusion_id;          -- cascade: TRG_TRANSFUSION_COMPLETE
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE cancel_request (p_staff_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2) IS
        v_dummy VARCHAR2(20);
    BEGIN
        begin_action(p_staff_id, NULL, 'CANCEL_REQUEST', p_reason);
        IF pkg_provenance.current_role NOT IN ('FRONT_DESK', 'ADMIN') THEN
            fail(-20120, 'Only the front desk or an admin can cancel a request');
        END IF;
        v_dummy := request_status(p_request_id);
        UPDATE transfusion_requests SET status = 'CANCELLED' WHERE request_id = p_request_id;

        -- give any bags reserved for this request back to stock
        pkg_provenance.begin_cascade('RELEASE_RESERVATIONS',
                                     'Request ' || p_request_id || ' cancelled');
        UPDATE blood_components SET status = 'AVAILABLE'
        WHERE status = 'RESERVED'
          AND component_id IN (SELECT component_id FROM crossmatches
                               WHERE request_id = p_request_id AND approval_status = 'APPROVED');
        pkg_provenance.end_cascade;

        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE report_reaction (p_staff_id NUMBER, p_transfusion_id NUMBER, p_type VARCHAR2,
                               p_severity VARCHAR2, p_notes VARCHAR2, o_reaction_id OUT NUMBER) IS
    BEGIN
        begin_action(p_staff_id, 'FRONT_DESK', 'REPORT_REACTION', p_notes);
        INSERT INTO adverse_reactions (transfusion_id, reaction_type, severity, reported_by, notes)
        VALUES (p_transfusion_id, p_type, p_severity, p_staff_id, p_notes)
        RETURNING reaction_id INTO o_reaction_id;              -- cascade: TRG_REACTION_TRACEBACK
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- ======================================================================
    -- LAB OFFICER
    -- ======================================================================
    PROCEDURE record_collection (p_staff_id NUMBER, p_donation_id NUMBER,
                                 p_volume_ml NUMBER, p_hemoglobin NUMBER) IS
        v_donor NUMBER;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'RECORD_COLLECTION');
        SELECT donor_id INTO v_donor FROM donations WHERE donation_id = p_donation_id FOR UPDATE;

        UPDATE donations
        SET status = 'COLLECTED', collected_by = p_staff_id, collection_time = SYSTIMESTAMP,
            volume_ml = p_volume_ml, hemoglobin_gdl = p_hemoglobin
        WHERE donation_id = p_donation_id;

        UPDATE donors SET last_donation_date = TRUNC(SYSDATE) WHERE donor_id = v_donor;

        -- one PENDING row per required screening test
        INSERT INTO lab_tests (donation_id, test_code)
        SELECT p_donation_id, test_code FROM test_types WHERE is_required = 'Y';
        pkg_provenance.end_context;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20107, 'Donation ' || p_donation_id || ' does not exist');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    PROCEDURE separate_components (p_staff_id NUMBER, p_donation_id NUMBER,
                                   p_type_list VARCHAR2 DEFAULT 'RBC,PLASMA,PLATELETS') IS
        v_code     donations.donation_code%TYPE;
        v_status   donations.status%TYPE;
        v_facility donations.facility_id%TYPE;
        v_group    donors.blood_group%TYPE;
        v_type     VARCHAR2(10);
        v_shelf    NUMBER;
        v_volume   NUMBER;
        v_unit     NUMBER;
        v_comp     NUMBER;
        i          PLS_INTEGER := 1;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'SEPARATE_COMPONENTS');
        SELECT d.donation_code, d.status, d.facility_id, dn.blood_group
        INTO v_code, v_status, v_facility, v_group
        FROM donations d JOIN donors dn ON dn.donor_id = d.donor_id
        WHERE d.donation_id = p_donation_id FOR UPDATE OF d.status;
        IF v_status <> 'COLLECTED' THEN
            fail(-20114, 'Donation ' || v_code || ' is ' || v_status || '; only COLLECTED blood can be separated');
        END IF;

        LOOP
            v_type := TRIM(REGEXP_SUBSTR(p_type_list, '[^,]+', 1, i));
            EXIT WHEN v_type IS NULL;

            SELECT shelf_life_days, default_volume_ml INTO v_shelf, v_volume
            FROM component_types WHERE type_code = v_type;

            -- store it in a suitable unit of the same facility
            SELECT MIN(unit_id) INTO v_unit FROM storage_units
            WHERE facility_id = v_facility AND unit_status = 'ACTIVE'
              AND unit_type = CASE v_type WHEN 'RBC'       THEN 'REFRIGERATOR'
                                          WHEN 'PLATELETS' THEN 'PLATELET_AGITATOR'
                                          ELSE 'FREEZER' END;

            INSERT INTO blood_components
                (barcode, type_code, blood_group, volume_ml, prepared_at, expires_at, facility_id, current_unit_id)
            VALUES
                (v_code || '-' || v_type, v_type, v_group, v_volume, SYSTIMESTAMP,
                 SYSTIMESTAMP + NUMTODSINTERVAL(v_shelf, 'DAY'), v_facility, v_unit)
            RETURNING component_id INTO v_comp;

            INSERT INTO component_lineage (child_component_id, parent_donation_id, relation)
            VALUES (v_comp, p_donation_id, 'SEPARATED');
            i := i + 1;
        END LOOP;

        IF i = 1 THEN
            fail(-20115, 'No component types given');
        END IF;

        UPDATE donations SET status = 'SEPARATED' WHERE donation_id = p_donation_id;

        -- tests may already be finished: clear the new bags straight away if so
        pkg_cascade.clear_donation(p_donation_id);
        pkg_provenance.end_context;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20107, 'Donation ' || p_donation_id || ' or component type ' ||
                                            v_type || ' does not exist');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    -- checks and writes one test result inside the action already started;
    -- returns FALSE when the result is the same as the one stored
    FUNCTION apply_test_result (p_staff_id NUMBER, p_donation_id NUMBER, p_test_code VARCHAR2,
                                p_result VARCHAR2, p_value VARCHAR2, p_reason VARCHAR2) RETURN BOOLEAN IS
        v_test_id    NUMBER;
        v_current    lab_tests.result%TYPE;
        v_cur_value  lab_tests.result_value%TYPE;
        v_infectious test_types.is_infectious%TYPE;
    BEGIN
        BEGIN
            SELECT lt.test_id, lt.result, lt.result_value, tt.is_infectious
            INTO v_test_id, v_current, v_cur_value, v_infectious
            FROM lab_tests lt JOIN test_types tt ON tt.test_code = lt.test_code
            WHERE lt.donation_id = p_donation_id AND lt.test_code = p_test_code
            FOR UPDATE OF lt.result;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20118, 'No ' || p_test_code || ' test for donation ' || p_donation_id ||
                                            ' (has the blood been collected?)');
        END;

        IF v_infectious = 'Y' AND p_result NOT IN ('NEGATIVE', 'POSITIVE') THEN
            fail(-20116, p_test_code || ' result must be NEGATIVE or POSITIVE');
        ELSIF v_infectious = 'N' THEN
            IF p_result <> 'DONE' OR p_value IS NULL THEN
                fail(-20116, p_test_code || ' needs result DONE and the blood group as value');
            END IF;
            check_group(p_value);
        END IF;
        IF v_current = p_result AND NVL(v_cur_value, '-') = NVL(p_value, '-') THEN
            RETURN FALSE;                              -- nothing to change
        END IF;
        IF v_current <> 'PENDING' AND TRIM(p_reason) IS NULL THEN
            fail(-20117, 'Changing an already entered result needs a reason');
        END IF;

        UPDATE lab_tests
        SET result = p_result, result_value = p_value, tested_by = p_staff_id, tested_at = SYSTIMESTAMP
        WHERE test_id = v_test_id;                    -- cascades: clearance or look-back
        RETURN TRUE;
    END;

    PROCEDURE record_test_result (p_staff_id NUMBER, p_donation_id NUMBER, p_test_code VARCHAR2,
                                  p_result VARCHAR2, p_value VARCHAR2 DEFAULT NULL,
                                  p_reason VARCHAR2 DEFAULT NULL) IS
        v_changed BOOLEAN;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'RECORD_TEST_RESULT', p_reason);
        v_changed := apply_test_result(p_staff_id, p_donation_id, p_test_code, p_result, p_value, p_reason);
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE record_test_report (p_staff_id NUMBER, p_donation_id NUMBER, p_results VARCHAR2,
                                  p_reason VARCHAR2 DEFAULT NULL) IS
        TYPE t_list IS TABLE OF VARCHAR2(100) INDEX BY PLS_INTEGER;
        v_items   t_list;
        v_item    VARCHAR2(100);
        v_code    VARCHAR2(20);
        v_result  VARCHAR2(20);
        v_value   VARCHAR2(10);
        v_changes NUMBER := 0;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'RECORD_TEST_REPORT', p_reason);
        FOR i IN 1 .. NVL(REGEXP_COUNT(p_results, '[^,]+'), 0) LOOP
            v_items(i) := TRIM(REGEXP_SUBSTR(p_results, '[^,]+', 1, i));
        END LOOP;
        IF v_items.COUNT = 0 THEN
            fail(-20116, 'The report has no results');
        END IF;

        -- negatives and blood group first, positives last: a positive starts
        -- the look-back, which must see every other result already written
        FOR pass IN 1 .. 2 LOOP
            FOR i IN 1 .. v_items.COUNT LOOP
                v_item   := v_items(i);
                v_code   := UPPER(SUBSTR(v_item, 1, INSTR(v_item, '=') - 1));
                v_result := UPPER(REGEXP_SUBSTR(v_item, '=([^:]+)', 1, 1, NULL, 1));
                v_value  := REGEXP_SUBSTR(v_item, ':(.+)$', 1, 1, NULL, 1);
                IF v_code IS NULL OR v_result IS NULL THEN
                    fail(-20116, 'Cannot read "' || v_item || '" (use TEST=RESULT)');
                END IF;
                IF (pass = 1 AND v_result <> 'POSITIVE') OR (pass = 2 AND v_result = 'POSITIVE') THEN
                    IF apply_test_result(p_staff_id, p_donation_id, v_code, v_result, v_value, p_reason) THEN
                        v_changes := v_changes + 1;
                    END IF;
                END IF;
            END LOOP;
        END LOOP;
        IF v_changes = 0 THEN
            fail(-20149, 'Nothing changed: these results are already recorded');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE move_component (p_staff_id NUMBER, p_component_id NUMBER, p_to_unit_id NUMBER,
                              p_reason VARCHAR2 DEFAULT NULL) IS
        v_facility NUMBER;
        v_ustatus  storage_units.unit_status%TYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'MOVE_COMPONENT', p_reason);
        SELECT facility_id, unit_status INTO v_facility, v_ustatus
        FROM storage_units WHERE unit_id = p_to_unit_id;
        IF v_ustatus <> 'ACTIVE' THEN
            fail(-20119, 'Storage unit ' || p_to_unit_id || ' is out of service');
        END IF;
        UPDATE blood_components SET current_unit_id = p_to_unit_id, facility_id = v_facility
        WHERE component_id = p_component_id;             -- TRG_COMPONENT_CUSTODY logs the move
        IF SQL%ROWCOUNT = 0 THEN
            fail(-20108, 'Bag ' || p_component_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20109, 'Storage unit ' || p_to_unit_id || ' does not exist');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    PROCEDURE perform_crossmatch (p_staff_id NUMBER, p_request_id NUMBER, p_component_id NUMBER,
                                  p_lab_result VARCHAR2, o_crossmatch_id OUT NUMBER) IS
        v_status    VARCHAR2(20);
        v_rtype     transfusion_requests.type_code%TYPE;
        v_pgroup    patients.blood_group%TYPE;
        v_cstatus   blood_components.status%TYPE;
        v_ctype     blood_components.type_code%TYPE;
        v_cgroup    blood_components.blood_group%TYPE;
        v_expires   blood_components.expires_at%TYPE;
        v_compat    NUMBER;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'PERFORM_CROSSMATCH');
        v_status := request_status(p_request_id);
        IF v_status IN ('SAMPLE_COLLECTED', 'NO_MATCH') THEN
            UPDATE transfusion_requests SET status = 'CROSSMATCHING' WHERE request_id = p_request_id;
        ELSIF v_status <> 'CROSSMATCHING' THEN
            fail(-20121, 'Request ' || p_request_id || ' is ' || v_status || '; crossmatching is not possible');
        END IF;

        SELECT r.type_code, p.blood_group INTO v_rtype, v_pgroup
        FROM transfusion_requests r JOIN patients p ON p.patient_id = r.patient_id
        WHERE r.request_id = p_request_id;
        SELECT status, type_code, blood_group, expires_at INTO v_cstatus, v_ctype, v_cgroup, v_expires
        FROM blood_components WHERE component_id = p_component_id;

        IF v_pgroup IS NULL THEN
            fail(-20123, 'The patient''s blood group is not known yet');
        ELSIF v_cstatus <> 'AVAILABLE' THEN
            fail(-20122, 'Bag ' || p_component_id || ' is ' || v_cstatus || ', not AVAILABLE');
        ELSIF v_ctype <> v_rtype THEN
            fail(-20122, 'Bag is ' || v_ctype || ' but the request is for ' || v_rtype);
        ELSIF v_expires <= SYSTIMESTAMP THEN
            fail(-20122, 'Bag ' || p_component_id || ' has expired');
        END IF;

        -- automatic pre-check against the compatibility rules
        SELECT COUNT(*) INTO v_compat FROM blood_compatibility
        WHERE type_code = v_ctype AND donor_group = v_cgroup AND patient_group = v_pgroup;

        INSERT INTO crossmatches (request_id, component_id, performed_by, system_check, lab_result)
        VALUES (p_request_id, p_component_id, p_staff_id,
                CASE WHEN v_compat > 0 THEN 'COMPATIBLE' ELSE 'INCOMPATIBLE' END, p_lab_result)
        RETURNING crossmatch_id INTO o_crossmatch_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE approve_crossmatch (p_staff_id NUMBER, p_crossmatch_id NUMBER,
                                  p_reason VARCHAR2 DEFAULT NULL) IS
        v_approval crossmatches.approval_status%TYPE;
        v_system   crossmatches.system_check%TYPE;
        v_lab      crossmatches.lab_result%TYPE;
        v_cstatus  blood_components.status%TYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'APPROVE_CROSSMATCH', p_reason);
        SELECT x.approval_status, x.system_check, x.lab_result, c.status
        INTO v_approval, v_system, v_lab, v_cstatus
        FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
        WHERE x.crossmatch_id = p_crossmatch_id FOR UPDATE OF x.approval_status;

        IF v_approval <> 'PENDING' THEN
            fail(-20124, 'Crossmatch ' || p_crossmatch_id || ' is already ' || v_approval);
        ELSIF v_system <> 'COMPATIBLE' OR v_lab <> 'COMPATIBLE' THEN
            fail(-20125, 'An incompatible match cannot be approved (rules: ' || v_system ||
                         ', lab: ' || v_lab || ')');
        ELSIF v_cstatus <> 'AVAILABLE' THEN
            fail(-20126, 'The bag is ' || v_cstatus || ' and can no longer be reserved');
        END IF;

        UPDATE crossmatches
        SET approval_status = 'APPROVED', approved_by = p_staff_id, approved_at = SYSTIMESTAMP,
            approval_reason = p_reason, valid_until = SYSTIMESTAMP + INTERVAL '3' DAY
        WHERE crossmatch_id = p_crossmatch_id;           -- cascade: TRG_CROSSMATCH_APPROVAL
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE reject_crossmatch (p_staff_id NUMBER, p_crossmatch_id NUMBER, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'REJECT_CROSSMATCH', p_reason);
        IF p_reason IS NULL THEN
            fail(-20127, 'Rejecting a crossmatch needs a reason');
        END IF;
        UPDATE crossmatches
        SET approval_status = 'REJECTED', approved_by = p_staff_id, approved_at = SYSTIMESTAMP,
            approval_reason = p_reason
        WHERE crossmatch_id = p_crossmatch_id AND approval_status = 'PENDING';
        IF SQL%ROWCOUNT = 0 THEN
            fail(-20124, 'Crossmatch ' || p_crossmatch_id || ' is not pending');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE mark_no_match (p_staff_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2) IS
        v_dummy VARCHAR2(20);
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'MARK_NO_MATCH', p_reason);
        v_dummy := request_status(p_request_id);
        UPDATE transfusion_requests SET status = 'NO_MATCH' WHERE request_id = p_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE issue_components (p_staff_id NUMBER, p_request_id NUMBER) IS
        v_status VARCHAR2(20);
        v_issued NUMBER := 0;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'ISSUE_COMPONENTS');
        v_status := request_status(p_request_id);
        IF v_status <> 'APPROVED' THEN
            fail(-20128, 'Request ' || p_request_id || ' is ' || v_status || '; only APPROVED requests can be issued');
        END IF;

        FOR b IN (SELECT c.component_id, c.barcode, c.expires_at, x.valid_until
                  FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
                  WHERE x.request_id = p_request_id AND x.approval_status = 'APPROVED'
                    AND c.status = 'RESERVED') LOOP
            IF b.expires_at <= SYSTIMESTAMP THEN
                fail(-20128, 'Bag ' || b.barcode || ' has expired');
            ELSIF b.valid_until <= SYSTIMESTAMP THEN
                fail(-20128, 'The crossmatch for bag ' || b.barcode || ' is out of date; repeat it');
            END IF;
            UPDATE blood_components SET status = 'ISSUED' WHERE component_id = b.component_id;
            v_issued := v_issued + 1;
        END LOOP;

        IF v_issued = 0 THEN
            fail(-20128, 'No reserved bags to issue for request ' || p_request_id);
        END IF;
        UPDATE transfusion_requests SET status = 'ISSUED' WHERE request_id = p_request_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE quarantine_component (p_staff_id NUMBER, p_component_id NUMBER, p_reason VARCHAR2,
                                    p_whole_donor CHAR DEFAULT 'N') IS
        v_status blood_components.status%TYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'QUARANTINE_COMPONENT', p_reason);
        IF TRIM(p_reason) IS NULL THEN
            fail(-20132, 'Say why the bag is being quarantined');
        END IF;
        SELECT status INTO v_status FROM blood_components WHERE component_id = p_component_id;
        IF v_status IN ('QUARANTINED', 'RECALLED') THEN
            fail(-20139, 'This bag is already ' || LOWER(v_status) || ' and waiting for the admin''s decision');
        END IF;
        -- an issued bag is already on the ward: it must be recalled first;
        -- TRG_BAG_WITHDRAWN then alerts whoever is affected
        UPDATE blood_components
        SET status = CASE WHEN v_status = 'ISSUED' THEN 'RECALLED' ELSE 'QUARANTINED' END
        WHERE component_id = p_component_id;
        IF p_whole_donor = 'Y' THEN
            pkg_cascade.donor_hold(p_component_id, p_reason);
        END IF;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20108, 'Bag ' || p_component_id || ' does not exist');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;


    -- Several platelet bags of the same group become one adult dose.
    -- COMPONENT_LINEAGE gets one POOLED row per parent, so the pooled bag
    -- can be traced back to EVERY donor (many-to-one provenance).
    PROCEDURE pool_components (p_staff_id NUMBER, p_barcodes VARCHAR2, o_component_id OUT NUMBER) IS
        TYPE t_ids IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
        v_ids      t_ids;
        v_barcode  VARCHAR2(30);
        v_rec      blood_components%ROWTYPE;
        v_group    blood_components.blood_group%TYPE;
        v_facility NUMBER;
        v_unit     NUMBER;
        v_volume   NUMBER := 0;
        v_expires  TIMESTAMP WITH TIME ZONE;
        i          PLS_INTEGER := 1;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'POOL_COMPONENTS');
        LOOP
            v_barcode := TRIM(REGEXP_SUBSTR(p_barcodes, '[^,]+', 1, i));
            EXIT WHEN v_barcode IS NULL;
            BEGIN
                SELECT * INTO v_rec FROM blood_components WHERE barcode = v_barcode FOR UPDATE;
            EXCEPTION WHEN NO_DATA_FOUND THEN
                fail(-20133, 'Bag ' || v_barcode || ' does not exist');
            END;
            IF v_rec.type_code <> 'PLATELETS' THEN
                fail(-20133, 'Only platelets are pooled; ' || v_barcode || ' is ' || v_rec.type_code);
            ELSIF v_rec.status <> 'AVAILABLE' THEN
                fail(-20133, 'Bag ' || v_barcode || ' is ' || v_rec.status || ', not AVAILABLE');
            ELSIF v_rec.expires_at <= SYSTIMESTAMP THEN
                fail(-20133, 'Bag ' || v_barcode || ' has expired');
            ELSIF i > 1 AND (v_rec.blood_group <> v_group OR v_rec.facility_id <> v_facility) THEN
                fail(-20133, 'Pooled bags must have the same blood group and be in the same facility');
            END IF;
            v_ids(i)   := v_rec.component_id;
            v_group    := v_rec.blood_group;
            v_facility := v_rec.facility_id;
            v_unit     := NVL(v_unit, v_rec.current_unit_id);
            v_volume   := v_volume + v_rec.volume_ml;
            v_expires  := LEAST(NVL(v_expires, v_rec.expires_at), v_rec.expires_at);
            i := i + 1;
        END LOOP;
        IF v_ids.COUNT NOT BETWEEN 2 AND 6 THEN
            fail(-20133, 'A pool needs 2 to 6 bags (got ' || v_ids.COUNT || ')');
        END IF;

        INSERT INTO blood_components
            (barcode, type_code, blood_group, volume_ml, prepared_at, expires_at, facility_id, current_unit_id)
        VALUES
            ('PL' || LPAD(seq_pool_code.NEXTVAL, 4, '0'), 'PLATELETS', v_group, v_volume,
             SYSTIMESTAMP, v_expires, v_facility, v_unit)
        RETURNING component_id INTO o_component_id;

        FOR k IN 1 .. v_ids.COUNT LOOP
            INSERT INTO component_lineage (child_component_id, parent_component_id, relation)
            VALUES (o_component_id, v_ids(k), 'POOLED');
            UPDATE blood_components SET status = 'PROCESSED' WHERE component_id = v_ids(k);
        END LOOP;

        pkg_cascade.inherit_clearance(o_component_id, 'POOLING');
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- One bag becomes 2-4 smaller bags (e.g. paediatric doses).
    PROCEDURE split_component (p_staff_id NUMBER, p_component_id NUMBER, p_parts NUMBER) IS
        v_rec  blood_components%ROWTYPE;
        v_comp NUMBER;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'SPLIT_COMPONENT');
        SELECT * INTO v_rec FROM blood_components WHERE component_id = p_component_id FOR UPDATE;
        IF v_rec.status <> 'AVAILABLE' THEN
            fail(-20134, 'Bag ' || v_rec.barcode || ' is ' || v_rec.status || ', not AVAILABLE');
        ELSIF p_parts NOT BETWEEN 2 AND 4 THEN
            fail(-20134, 'A bag can be split into 2 to 4 parts');
        END IF;

        FOR k IN 1 .. p_parts LOOP
            INSERT INTO blood_components
                (barcode, type_code, blood_group, volume_ml, prepared_at, expires_at, facility_id, current_unit_id)
            VALUES
                (v_rec.barcode || '-S' || k, v_rec.type_code, v_rec.blood_group, TRUNC(v_rec.volume_ml / p_parts),
                 SYSTIMESTAMP, v_rec.expires_at, v_rec.facility_id, v_rec.current_unit_id)
            RETURNING component_id INTO v_comp;
            INSERT INTO component_lineage (child_component_id, parent_component_id, relation)
            VALUES (v_comp, p_component_id, 'SPLIT');
            pkg_cascade.inherit_clearance(v_comp, 'SPLITTING');
        END LOOP;
        UPDATE blood_components SET status = 'PROCESSED' WHERE component_id = p_component_id;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20108, 'Bag ' || p_component_id || ' does not exist');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    -- The patient cannot wait for a crossmatch. One compatible bag (O- red
    -- cells when the patient's group is unknown) is issued at once; the
    -- crossmatch row records lab_result NOT_DONE and the reason, and
    -- TRG_EMERGENCY_RELEASE asks the lab to finish the crossmatch later.
    PROCEDURE emergency_release (p_staff_id NUMBER, p_request_id NUMBER, p_component_id NUMBER,
                                 p_reason VARCHAR2) IS
        v_status  VARCHAR2(20);
        v_urgency transfusion_requests.urgency%TYPE;
        v_rtype   transfusion_requests.type_code%TYPE;
        v_pgroup  patients.blood_group%TYPE;
        v_bag     blood_components%ROWTYPE;
        v_compat  NUMBER;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'EMERGENCY_RELEASE', p_reason);
        IF TRIM(p_reason) IS NULL THEN
            fail(-20135, 'An emergency release needs a reason');
        END IF;
        v_status := request_status(p_request_id);
        SELECT r.urgency, r.type_code, p.blood_group INTO v_urgency, v_rtype, v_pgroup
        FROM transfusion_requests r JOIN patients p ON p.patient_id = r.patient_id
        WHERE r.request_id = p_request_id;
        SELECT * INTO v_bag FROM blood_components WHERE component_id = p_component_id FOR UPDATE;

        IF v_urgency <> 'EMERGENCY' THEN
            fail(-20135, 'Only EMERGENCY requests can skip the crossmatch');
        ELSIF v_status NOT IN ('REQUESTED', 'SAMPLE_COLLECTED', 'NO_MATCH') THEN
            fail(-20135, 'Request ' || p_request_id || ' is ' || v_status);
        ELSIF v_bag.status <> 'AVAILABLE' OR v_bag.type_code <> v_rtype OR v_bag.expires_at <= SYSTIMESTAMP THEN
            fail(-20135, 'Bag ' || v_bag.barcode || ' is not an available, unexpired ' || v_rtype || ' bag');
        END IF;

        IF v_pgroup IS NULL THEN                       -- group unknown: universal donor only
            v_compat := CASE WHEN (v_rtype = 'RBC' AND v_bag.blood_group = 'O-')
                               OR (v_rtype IN ('PLASMA', 'CRYO') AND v_bag.blood_group LIKE 'AB%') THEN 1 ELSE 0 END;
        ELSE
            SELECT COUNT(*) INTO v_compat FROM blood_compatibility
            WHERE type_code = v_rtype AND donor_group = v_bag.blood_group AND patient_group = v_pgroup;
        END IF;
        IF v_compat = 0 THEN
            fail(-20136, 'Bag ' || v_bag.barcode || ' (' || v_bag.blood_group || ') is not safe for this patient (' ||
                         NVL(v_pgroup, 'group unknown') || ')');
        END IF;

        INSERT INTO crossmatches (request_id, component_id, performed_by, system_check, lab_result,
                                  approval_status, approved_by, approved_at, approval_reason, valid_until)
        VALUES (p_request_id, p_component_id, p_staff_id, 'COMPATIBLE', 'NOT_DONE',
                'APPROVED', p_staff_id, SYSTIMESTAMP, 'EMERGENCY: ' || p_reason, SYSTIMESTAMP + INTERVAL '3' DAY);
        UPDATE blood_components SET status = 'ISSUED' WHERE component_id = p_component_id;
        UPDATE transfusion_requests SET status = 'ISSUED' WHERE request_id = p_request_id;  -- TRG_EMERGENCY_RELEASE
        pkg_provenance.end_context;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20108, 'Bag ' || p_component_id || ' does not exist');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    -- The crossmatch done after an emergency release. INCOMPATIBLE is a
    -- critical safety event: stop the transfusion, tell the ward and admin.
    PROCEDURE record_late_crossmatch (p_staff_id NUMBER, p_request_id NUMBER, p_component_id NUMBER,
                                      p_lab_result VARCHAR2) IS
        v_xm      NUMBER;
        v_barcode blood_components.barcode%TYPE;
    BEGIN
        begin_action(p_staff_id, 'LAB_OFFICER', 'RECORD_LATE_CROSSMATCH');
        IF p_lab_result NOT IN ('COMPATIBLE', 'INCOMPATIBLE') THEN
            fail(-20137, 'Result must be COMPATIBLE or INCOMPATIBLE');
        END IF;
        SELECT x.crossmatch_id, c.barcode INTO v_xm, v_barcode
        FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
        WHERE x.request_id = p_request_id AND x.component_id = p_component_id AND x.lab_result = 'NOT_DONE';

        UPDATE crossmatches SET lab_result = p_lab_result WHERE crossmatch_id = v_xm;
        IF p_lab_result = 'INCOMPATIBLE' THEN
            pkg_provenance.raise_alert('EMERGENCY_FOLLOWUP', 'CRITICAL', 'COMPONENT', p_component_id,
                'Late crossmatch: bag ' || v_barcode || ' is INCOMPATIBLE with the patient of request ' ||
                p_request_id || '. Stop the transfusion and watch for a reaction.', 'FRONT_DESK');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20137, 'No emergency release waiting for a crossmatch for this request and bag');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    PROCEDURE record_temperature (p_staff_id NUMBER, p_unit_id NUMBER, p_temperature NUMBER,
                                  p_reading_time TIMESTAMP WITH TIME ZONE DEFAULT NULL) IS
    BEGIN
        IF p_staff_id IS NULL THEN
            pkg_provenance.set_system_context('SENSOR_READING');
        ELSE
            begin_action(p_staff_id, 'LAB_OFFICER', 'RECORD_TEMPERATURE',
                         CASE WHEN p_reading_time IS NOT NULL THEN 'Reading taken at ' ||
                              TO_CHAR(p_reading_time, 'YYYY-MM-DD HH24:MI:SS') || ', entered later' END);
        END IF;
        IF p_reading_time > SYSTIMESTAMP THEN
            fail(-20138, 'A reading cannot be in the future');
        END IF;
        INSERT INTO temperature_readings (unit_id, reading_time, temperature_c, reading_source, recorded_by)
        VALUES (p_unit_id, NVL(p_reading_time, SYSTIMESTAMP), p_temperature,
                CASE WHEN p_staff_id IS NULL THEN 'SENSOR' ELSE 'MANUAL' END, p_staff_id);  -- TRG_TEMP_EXCURSION
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- ======================================================================
    -- ANY ROLE
    -- ======================================================================
    -- Manual state change (e.g. discard a damaged bag). The state machine
    -- decides whether this role may make this move; an ADMIN may force any
    -- move with a reason, which is flagged as an override in the history.
    PROCEDURE change_status (p_staff_id NUMBER, p_entity VARCHAR2, p_entity_id NUMBER,
                             p_new_status VARCHAR2, p_reason VARCHAR2) IS
    BEGIN
        begin_action(p_staff_id, NULL, 'CHANGE_STATUS_' || p_entity, p_reason);
        CASE p_entity
            WHEN 'DONATION'  THEN UPDATE donations            SET status = p_new_status WHERE donation_id  = p_entity_id;
            WHEN 'COMPONENT' THEN UPDATE blood_components     SET status = p_new_status WHERE component_id = p_entity_id;
            WHEN 'REQUEST'   THEN UPDATE transfusion_requests SET status = p_new_status WHERE request_id   = p_entity_id;
            ELSE fail(-20110, 'Unknown entity ' || p_entity);
        END CASE;
        IF SQL%ROWCOUNT = 0 THEN
            fail(-20110, p_entity || ' ' || p_entity_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE acknowledge_alert (p_staff_id NUMBER, p_alert_id NUMBER, p_note VARCHAR2) IS
        v_target alerts.target_role%TYPE;
        v_status alerts.alert_status%TYPE;
    BEGIN
        begin_action(p_staff_id, NULL, 'ACKNOWLEDGE_ALERT', p_note);
        SELECT target_role, alert_status INTO v_target, v_status FROM alerts WHERE alert_id = p_alert_id;
        IF v_status <> 'OPEN' THEN
            fail(-20129, 'Alert ' || p_alert_id || ' is not open');
        END IF;
        IF v_target <> pkg_provenance.current_role THEN
            fail(-20147, 'This alert was sent to the ' || LOWER(REPLACE(v_target, '_', ' ')) ||
                         '; only they can acknowledge it');
        END IF;
        IF TRIM(p_note) IS NULL THEN
            fail(-20148, 'Say what was done about the alert');
        END IF;
        UPDATE alerts
        SET alert_status = 'ACKNOWLEDGED', acknowledged_by = p_staff_id, acknowledged_at = SYSTIMESTAMP,
            ack_note = SUBSTR(p_note, 1, 500)
        WHERE alert_id = p_alert_id;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    -- ======================================================================
    -- SYSTEM
    -- ======================================================================
    -- Bags past their expiry date. A RESERVED bag that expires also fires
    -- TRG_BAG_WITHDRAWN, so its request goes back to crossmatching.
    PROCEDURE expire_components IS
        v_count NUMBER;
    BEGIN
        pkg_provenance.set_system_context('EXPIRE_COMPONENTS', 'Scheduled expiry check');
        UPDATE blood_components SET status = 'EXPIRED'
        WHERE expires_at <= SYSTIMESTAMP AND status IN ('QUARANTINED', 'AVAILABLE', 'RESERVED');
        v_count := SQL%ROWCOUNT;
        IF v_count > 0 THEN
            pkg_provenance.raise_alert('EXPIRY', 'INFO', NULL, NULL,
                v_count || ' bag(s) expired and were taken out of stock', 'LAB_OFFICER');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

END pkg_blood_ops;
/
SHOW ERRORS PACKAGE BODY pkg_blood_ops
