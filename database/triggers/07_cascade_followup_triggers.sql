/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/triggers/07_cascade_followup_triggers.sql
   Purpose : The database's own follow-ups (cascades): PKG_CASCADE and the
             5 triggers that call it.
               TRG_DONATION_FLOW       tests -> PASSED / FAILED, and what that
                                       means for the bags and the donor
               TRG_BAG_WITHDRAWN       a kept or sent bag became unusable ->
                                       the patient's request goes back to the lab
               TRG_CROSSMATCH_RESERVE  a compatible bag is kept for the patient;
                                       a crossmatch corrected to incompatible
                                       puts the bag back in stock
               TRG_TRANSFUSION_GIVEN   bag given -> request completed when every bag asked for is given
               TRG_FRIDGE_TEMPERATURE  fridge out of range -> quarantine its bags
             Every follow-up runs in its own CHANGE_CONTEXT (role SYSTEM)
             whose parent is the action that caused it, so the audit trail
             can always answer "why did this happen?".
             Compound triggers collect the rows and act AFTER STATEMENT,
             when the table is no longer mutating.
   Run as  : BLOODBANK (called by database/install.sql)
   ====================================================================== */

PROMPT --- 07: cascade package and triggers

CREATE OR REPLACE PACKAGE pkg_cascade AS
    PROCEDURE donation_changed (p_donation_id NUMBER, p_old_status VARCHAR2, p_new_status VARCHAR2);
    PROCEDURE bag_withdrawn    (p_bag_id NUMBER, p_new_status VARCHAR2);
    PROCEDURE reserve_bag      (p_bag_id NUMBER, p_request_id NUMBER);
    PROCEDURE unreserve_bag    (p_bag_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2);
    PROCEDURE transfusion_given (p_transfusion_id NUMBER);
    PROCEDURE fridge_reading   (p_unit_id NUMBER);
END pkg_cascade;
/
SHOW ERRORS PACKAGE pkg_cascade

CREATE OR REPLACE PACKAGE BODY pkg_cascade AS

    -- ------------------------------------------------------------------
    -- A donation's tests or state changed.
    --   all 6 results in, none positive  -> PASSED
    --   any result positive              -> FAILED
    --   PASSED                           -> its bags go into stock
    --   FAILED while testing             -> its bags are destroyed
    --   FAILED after it had PASSED       -> bags in the fridge are quarantined,
    --        bags on a ward are recalled, bags already given raise an alert
    --        to notify the patient's doctor; the donor may not donate again
    -- ------------------------------------------------------------------
    PROCEDURE donation_changed (p_donation_id NUMBER, p_old_status VARCHAR2, p_new_status VARCHAR2) IS
        d          donations%ROWTYPE;
        v_positive VARCHAR2(60);
        v_done     BOOLEAN;
        v_patient  VARCHAR2(200);
        v_held     NUMBER := 0;
        v_recalled NUMBER := 0;
        v_given    NUMBER := 0;
    BEGIN
        SELECT * INTO d FROM donations WHERE donation_id = p_donation_id;

        v_positive := RTRIM(CASE WHEN d.test_hiv = 'POSITIVE' THEN 'HIV, ' END ||
                            CASE WHEN d.test_hbv = 'POSITIVE' THEN 'HBV, ' END ||
                            CASE WHEN d.test_hcv = 'POSITIVE' THEN 'HCV, ' END ||
                            CASE WHEN d.test_syphilis = 'POSITIVE' THEN 'Syphilis, ' END ||
                            CASE WHEN d.test_malaria = 'POSITIVE' THEN 'Malaria, ' END, ', ');
        v_done := d.test_hiv IS NOT NULL AND d.test_hbv IS NOT NULL AND d.test_hcv IS NOT NULL
                  AND d.test_syphilis IS NOT NULL AND d.test_malaria IS NOT NULL AND d.test_blood_group IS NOT NULL;

        -- 1. results changed: decide
        IF p_old_status = p_new_status THEN
            IF d.status = 'TESTING' AND (v_positive IS NOT NULL OR v_done) THEN
                pkg_provenance.begin_automatic('SCREENING_DECISION',
                    CASE WHEN v_positive IS NOT NULL THEN v_positive || ' positive on ' || d.donation_code
                         ELSE 'All tests negative on ' || d.donation_code END);
                UPDATE donations SET status = CASE WHEN v_positive IS NOT NULL THEN 'FAILED' ELSE 'PASSED' END
                WHERE donation_id = p_donation_id;
                pkg_provenance.end_automatic;
            ELSIF d.status = 'PASSED' AND v_positive IS NOT NULL THEN
                pkg_provenance.begin_automatic('SCREENING_DECISION',
                    'Corrected result: ' || v_positive || ' positive on ' || d.donation_code);
                UPDATE donations SET status = 'FAILED' WHERE donation_id = p_donation_id;
                pkg_provenance.end_automatic;
            END IF;
            RETURN;
        END IF;

        -- 2. passed: bags into stock, with the blood group the lab confirmed
        IF p_new_status = 'PASSED' THEN
            pkg_provenance.begin_automatic('BAGS_TO_STOCK', 'Donation ' || d.donation_code || ' passed screening');
            UPDATE blood_bags SET status = 'IN_STOCK', blood_group = d.test_blood_group
            WHERE donation_id = p_donation_id AND status = 'IN_TESTING';
            pkg_provenance.end_automatic;

        -- 3. failed
        ELSIF p_new_status = 'FAILED' THEN
            pkg_provenance.begin_automatic('DONATION_FAILED',
                'Donation ' || d.donation_code || ' failed' ||
                CASE WHEN v_positive IS NOT NULL THEN ' (' || v_positive || ' positive)' END ||
                CASE WHEN p_old_status = 'PASSED' THEN ' after it had passed' END);

            UPDATE blood_bags SET status = 'DISCARDED' WHERE donation_id = p_donation_id AND status = 'IN_TESTING';

            FOR b IN (SELECT bag_id, barcode, status FROM blood_bags WHERE donation_id = p_donation_id) LOOP
                IF b.status IN ('IN_STOCK', 'RESERVED') THEN
                    UPDATE blood_bags SET status = 'QUARANTINED' WHERE bag_id = b.bag_id;
                    v_held := v_held + 1;
                ELSIF b.status = 'ISSUED' THEN
                    UPDATE blood_bags SET status = 'RECALLED' WHERE bag_id = b.bag_id;
                    v_recalled := v_recalled + 1;
                ELSIF b.status = 'TRANSFUSED' THEN
                    SELECT p.full_name || ' (' || p.hospital_no || ', ward ' || NVL(p.ward, '-') || ')' INTO v_patient
                    FROM transfusions t JOIN blood_requests r ON r.request_id = t.request_id
                    JOIN patients p ON p.patient_id = r.patient_id WHERE t.bag_id = b.bag_id;
                    pkg_provenance.raise_alert('CRITICAL', 'ADMIN', 'BAG', b.bag_id,
                        'Patient ' || v_patient || ' already received bag ' || b.barcode ||
                        ' from donation ' || d.donation_code || ', which has now failed. Notify the patient''s doctor.');
                    v_given := v_given + 1;
                END IF;
            END LOOP;

            UPDATE donors SET eligibility = 'DEFERRED' WHERE donor_id = d.donor_id AND eligibility <> 'DEFERRED';

            IF p_old_status = 'PASSED' THEN
                pkg_provenance.raise_alert('CRITICAL', 'ADMIN', 'DONATION', p_donation_id,
                    'Donation ' || d.donation_code || ' failed after it had passed. ' ||
                    v_held || ' bag(s) quarantined, ' || v_recalled || ' recalled from wards, ' ||
                    v_given || ' already given. Decide about the quarantined bags.');
            END IF;
            pkg_provenance.end_automatic;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_automatic;
        RAISE;
    END;

    -- ------------------------------------------------------------------
    -- A bag kept for (or sent to) a patient became unusable: the patient's
    -- request goes back to crossmatching; a recalled bag alerts the desk.
    -- ------------------------------------------------------------------
    PROCEDURE bag_withdrawn (p_bag_id NUMBER, p_new_status VARCHAR2) IS
        v_barcode blood_bags.barcode%TYPE;
    BEGIN
        SELECT barcode INTO v_barcode FROM blood_bags WHERE bag_id = p_bag_id;
        FOR r IN (SELECT q.request_id, q.status, p.full_name, p.ward
                  FROM v_crossmatch_now x JOIN blood_requests q ON q.request_id = x.request_id
                  JOIN patients p ON p.patient_id = q.patient_id
                  WHERE x.bag_id = p_bag_id AND x.result = 'COMPATIBLE'
                    AND q.status IN ('CROSSMATCH_DONE', 'ISSUED')) LOOP
            pkg_provenance.begin_automatic('REQUEST_REOPENED',
                'Bag ' || v_barcode || ' for ' || r.full_name || ' became ' || LOWER(p_new_status));
            UPDATE blood_requests SET status = 'CROSSMATCHING' WHERE request_id = r.request_id;
            pkg_provenance.raise_alert('WARNING', 'LAB_OFFICER', 'REQUEST', r.request_id,
                'Request ' || r.request_id || ' for ' || r.full_name || ' needs another bag: ' ||
                v_barcode || ' is ' || LOWER(p_new_status) || '.');
            IF p_new_status = 'RECALLED' THEN
                pkg_provenance.raise_alert('CRITICAL', 'FRONT_DESK', 'BAG', p_bag_id,
                    'Do not use bag ' || v_barcode || ' on ward ' || NVL(r.ward, '-') || ' for ' || r.full_name ||
                    '. Send it back to the lab.');
            END IF;
            pkg_provenance.end_automatic;
        END LOOP;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_automatic;
        RAISE;
    END;

    -- A compatible crossmatch keeps the bag for that patient.
    PROCEDURE reserve_bag (p_bag_id NUMBER, p_request_id NUMBER) IS
        v_who VARCHAR2(150);
    BEGIN
        SELECT p.full_name || ' (' || p.hospital_no || ', request ' || r.request_id || ')' INTO v_who
        FROM blood_requests r JOIN patients p ON p.patient_id = r.patient_id WHERE r.request_id = p_request_id;
        pkg_provenance.begin_automatic('BAG_RESERVED', 'Kept for ' || v_who);
        UPDATE blood_bags SET status = 'RESERVED' WHERE bag_id = p_bag_id AND status = 'IN_STOCK';
        pkg_provenance.end_automatic;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_automatic;
        RAISE;
    END;

    -- A crossmatch corrected to incompatible: the bag is no longer kept for
    -- the patient, and a request that had enough bags needs another one.
    PROCEDURE unreserve_bag (p_bag_id NUMBER, p_request_id NUMBER, p_reason VARCHAR2) IS
        v_who     VARCHAR2(150);
        v_barcode blood_bags.barcode%TYPE;
    BEGIN
        SELECT p.full_name, b.barcode INTO v_who, v_barcode
        FROM blood_requests r JOIN patients p ON p.patient_id = r.patient_id
        CROSS JOIN blood_bags b WHERE r.request_id = p_request_id AND b.bag_id = p_bag_id;
        pkg_provenance.begin_automatic('RESERVATION_RELEASED',
            'Crossmatch corrected: ' || v_barcode || ' no longer kept for ' || v_who || ' (' || p_reason || ')');
        UPDATE blood_bags SET status = 'IN_STOCK' WHERE bag_id = p_bag_id AND status = 'RESERVED';
        UPDATE blood_requests SET status = 'CROSSMATCHING' WHERE request_id = p_request_id AND status = 'CROSSMATCH_DONE';
        pkg_provenance.end_automatic;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_automatic;
        RAISE;
    END;

    -- ------------------------------------------------------------------
    -- Bag given: it is used up; when the last sent bag is given, the request
    -- is complete.
    -- ------------------------------------------------------------------
    PROCEDURE transfusion_given (p_transfusion_id NUMBER) IS
        t        transfusions%ROWTYPE;
        v_left   NUMBER;
    BEGIN
        SELECT * INTO t FROM transfusions WHERE transfusion_id = p_transfusion_id;
        pkg_provenance.begin_automatic('BAG_GIVEN', 'Transfusion ' || p_transfusion_id || ' recorded');
        UPDATE blood_bags SET status = 'TRANSFUSED' WHERE bag_id = t.bag_id;
        -- complete only when every bag asked for was given (bags are given one at a time)
        SELECT r.units_needed - (SELECT COUNT(*) FROM transfusions x WHERE x.request_id = r.request_id)
        INTO v_left FROM blood_requests r WHERE r.request_id = t.request_id;
        IF v_left <= 0 THEN
            UPDATE blood_requests SET status = 'COMPLETED' WHERE request_id = t.request_id AND status = 'ISSUED';
        END IF;
        pkg_provenance.end_automatic;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_automatic;
        RAISE;
    END;

    -- A fridge reading outside its safe range quarantines the bags inside.
    PROCEDURE fridge_reading (p_unit_id NUMBER) IS
        u      storage_units%ROWTYPE;
        v_held NUMBER;
    BEGIN
        SELECT * INTO u FROM storage_units WHERE unit_id = p_unit_id;
        IF u.last_temp_c BETWEEN u.min_temp_c AND u.max_temp_c THEN
            RETURN;
        END IF;
        pkg_provenance.begin_automatic('FRIDGE_FAULT',
            u.unit_code || ' read ' || u.last_temp_c || ' C (safe ' || u.min_temp_c || ' to ' || u.max_temp_c || ' C)');
        UPDATE blood_bags SET status = 'QUARANTINED' WHERE unit_id = p_unit_id AND status IN ('IN_STOCK', 'RESERVED');
        v_held := SQL%ROWCOUNT;
        pkg_provenance.raise_alert('CRITICAL', 'LAB_OFFICER', 'UNIT', p_unit_id,
            u.unit_name || ' (' || u.unit_code || ') read ' || u.last_temp_c || ' C. ' || v_held ||
            ' bag(s) inside were quarantined. Check the fridge.');
        pkg_provenance.end_automatic;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_automatic;
        RAISE;
    END;

END pkg_cascade;
/
SHOW ERRORS PACKAGE BODY pkg_cascade

-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_donation_flow
FOR UPDATE OF status, test_hiv, test_hbv, test_hcv, test_syphilis, test_malaria, test_blood_group ON donations
COMPOUND TRIGGER
    TYPE t_num IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    TYPE t_str IS TABLE OF VARCHAR2(12) INDEX BY PLS_INTEGER;
    g_ids t_num;
    g_old t_str;
    g_new t_str;

    AFTER EACH ROW IS
    BEGIN
        g_ids(g_ids.COUNT + 1) := :NEW.donation_id;
        g_old(g_old.COUNT + 1) := :OLD.status;
        g_new(g_new.COUNT + 1) := :NEW.status;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_ids.COUNT LOOP
            pkg_cascade.donation_changed(g_ids(i), g_old(i), g_new(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_donation_flow;
/

CREATE OR REPLACE TRIGGER trg_bag_withdrawn
FOR UPDATE OF status ON blood_bags
COMPOUND TRIGGER
    TYPE t_num IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    TYPE t_str IS TABLE OF VARCHAR2(12) INDEX BY PLS_INTEGER;
    g_ids t_num;
    g_new t_str;

    AFTER EACH ROW IS
    BEGIN
        IF :OLD.status IN ('RESERVED', 'ISSUED') AND :NEW.status IN ('QUARANTINED', 'RECALLED', 'DISCARDED', 'EXPIRED') THEN
            g_ids(g_ids.COUNT + 1) := :NEW.bag_id;
            g_new(g_new.COUNT + 1) := :NEW.status;
        END IF;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_ids.COUNT LOOP
            pkg_cascade.bag_withdrawn(g_ids(i), g_new(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_bag_withdrawn;
/

CREATE OR REPLACE TRIGGER trg_crossmatch_reserve
AFTER INSERT ON crossmatches
FOR EACH ROW
FOLLOWS trg_decision_crossmatch   -- the inputs are frozen first, then the bag is kept
WHEN (NEW.result = 'COMPATIBLE' OR NEW.supersedes_id IS NOT NULL)
BEGIN
    IF :NEW.result = 'COMPATIBLE' THEN
        pkg_cascade.reserve_bag(:NEW.bag_id, :NEW.request_id);
    ELSE
        pkg_cascade.unreserve_bag(:NEW.bag_id, :NEW.request_id, :NEW.correction_reason);
    END IF;
END;
/

CREATE OR REPLACE TRIGGER trg_transfusion_given
FOR INSERT ON transfusions
COMPOUND TRIGGER
    TYPE t_num IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    g_ids    t_num;

    AFTER EACH ROW IS
    BEGIN
        g_ids(g_ids.COUNT + 1) := :NEW.transfusion_id;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_ids.COUNT LOOP
            pkg_cascade.transfusion_given(g_ids(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_transfusion_given;
/

CREATE OR REPLACE TRIGGER trg_fridge_temperature
FOR UPDATE OF last_temp_c ON storage_units
COMPOUND TRIGGER
    TYPE t_num IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    g_ids t_num;

    AFTER EACH ROW IS
    BEGIN
        IF :NEW.last_temp_c NOT BETWEEN :NEW.min_temp_c AND :NEW.max_temp_c THEN
            g_ids(g_ids.COUNT + 1) := :NEW.unit_id;
        END IF;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_ids.COUNT LOOP
            pkg_cascade.fridge_reading(g_ids(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_fridge_temperature;
/
