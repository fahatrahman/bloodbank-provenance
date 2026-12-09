/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/triggers/06_status_test_lock_triggers.sql
   Purpose : 13 hand-written provenance triggers.
               TRG_STATE_DONATION / _BAG / _REQUEST
                   check the move against STATUS_RULES, block unsafe moves,
                   and write STATUS_HISTORY
               TRG_TEST_RESULTS_AUDIT
                   one TEST_RESULT_AUDIT row per test result entered or changed
               TRG_LOCK_* (6)
                   the provenance tables are append-only
               TRG_DECISION_CROSSMATCH / _SCREENING / _ISSUE
                   freeze what each decision was made on in DECISION_INPUTS
   Run as  : BLOODBANK (called by database/install.sql)
   ====================================================================== */

PROMPT --- 06: state, test and lock triggers

CREATE OR REPLACE TRIGGER trg_state_donation
BEFORE INSERT OR UPDATE OF status ON donations
FOR EACH ROW
BEGIN
    pkg_provenance.check_transition('DONATION', :OLD.status, :NEW.status);
    IF INSERTING OR :OLD.status <> :NEW.status THEN
        pkg_provenance.log_status('DONATION', :NEW.donation_id, :OLD.status, :NEW.status);
    END IF;
END;
/

CREATE OR REPLACE TRIGGER trg_state_bag
BEFORE INSERT OR UPDATE OF status ON blood_bags
FOR EACH ROW
BEGIN
    pkg_provenance.check_transition('BAG', :OLD.status, :NEW.status);
    -- safety: an expired bag can never go to stock or to a patient
    IF :NEW.status IN ('IN_STOCK', 'RESERVED', 'ISSUED') AND :NEW.expires_at <= SYSTIMESTAMP
       AND NVL(:OLD.status, '-') <> :NEW.status THEN
        RAISE_APPLICATION_ERROR(-20010, 'Bag ' || :NEW.barcode || ' is past its use-by date');
    END IF;
    -- a bag that leaves the lab, or is destroyed, is in no fridge any more
    IF :NEW.status IN ('ISSUED', 'TRANSFUSED', 'RECALLED', 'DISCARDED', 'EXPIRED') THEN
        :NEW.unit_id := NULL;
    END IF;
    IF INSERTING OR :OLD.status <> :NEW.status THEN
        pkg_provenance.log_status('BAG', :NEW.bag_id, :OLD.status, :NEW.status);
    END IF;
END;
/

CREATE OR REPLACE TRIGGER trg_state_request
BEFORE INSERT OR UPDATE OF status ON blood_requests
FOR EACH ROW
BEGIN
    pkg_provenance.check_transition('REQUEST', :OLD.status, :NEW.status);
    IF INSERTING OR :OLD.status <> :NEW.status THEN
        pkg_provenance.log_status('REQUEST', :NEW.request_id, :OLD.status, :NEW.status);
    END IF;
END;
/

-- Every test result entered or changed, with the action (who, why) behind it.
CREATE OR REPLACE TRIGGER trg_test_results_audit
AFTER UPDATE OF test_hiv, test_hbv, test_hcv, test_syphilis, test_malaria, test_blood_group ON donations
FOR EACH ROW
DECLARE
    PROCEDURE one (p_test VARCHAR2, p_old VARCHAR2, p_new VARCHAR2) IS
    BEGIN
        IF NVL(p_old, '-') <> NVL(p_new, '-') THEN
            INSERT INTO test_result_audit (context_id, donation_id, test_name, old_result, new_result)
            VALUES (pkg_provenance.current_context_id, :NEW.donation_id, p_test, p_old, p_new);
        END IF;
    END;
BEGIN
    one('HIV',         :OLD.test_hiv,         :NEW.test_hiv);
    one('HBV',         :OLD.test_hbv,         :NEW.test_hbv);
    one('HCV',         :OLD.test_hcv,         :NEW.test_hcv);
    one('SYPHILIS',    :OLD.test_syphilis,    :NEW.test_syphilis);
    one('MALARIA',     :OLD.test_malaria,     :NEW.test_malaria);
    one('BLOOD_GROUP', :OLD.test_blood_group, :NEW.test_blood_group);
END;
/

-- ---------------------------------------------------------------------
-- Append-only provenance: nothing recorded can be changed or removed.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_lock_change_context
BEFORE UPDATE OR DELETE ON change_context
BEGIN
    RAISE_APPLICATION_ERROR(-20020, 'CHANGE_CONTEXT is append-only');
END;
/

CREATE OR REPLACE TRIGGER trg_lock_audit_log
BEFORE UPDATE OR DELETE ON audit_log
BEGIN
    RAISE_APPLICATION_ERROR(-20020, 'AUDIT_LOG is append-only');
END;
/

CREATE OR REPLACE TRIGGER trg_lock_status_history
BEFORE UPDATE OR DELETE ON status_history
BEGIN
    RAISE_APPLICATION_ERROR(-20020, 'STATUS_HISTORY is append-only');
END;
/

CREATE OR REPLACE TRIGGER trg_lock_test_result_audit
BEFORE UPDATE OR DELETE ON test_result_audit
BEGIN
    RAISE_APPLICATION_ERROR(-20020, 'TEST_RESULT_AUDIT is append-only');
END;
/

-- An alert may be acknowledged; the alert itself never changes.
CREATE OR REPLACE TRIGGER trg_lock_alerts
BEFORE UPDATE OR DELETE ON alerts
FOR EACH ROW
BEGIN
    IF DELETING OR :OLD.message <> :NEW.message OR :OLD.context_id <> :NEW.context_id
       OR :OLD.severity <> :NEW.severity OR :OLD.target_role <> :NEW.target_role
       OR :OLD.created_at <> :NEW.created_at OR :OLD.alert_status = 'ACKNOWLEDGED' THEN
        RAISE_APPLICATION_ERROR(-20020, 'An alert can only be acknowledged, once');
    END IF;
END;
/

CREATE OR REPLACE TRIGGER trg_lock_decision_inputs
BEFORE UPDATE OR DELETE ON decision_inputs
BEGIN
    RAISE_APPLICATION_ERROR(-20020, 'DECISION_INPUTS is append-only');
END;
/

-- ---------------------------------------------------------------------
-- Frozen decision inputs. Each trigger copies the facts the decision was
-- made on, at that moment, into DECISION_INPUTS (stamped with the action).
-- ---------------------------------------------------------------------

-- A crossmatch (or a correction of one): the bag, its tests, the patient.
-- Runs before TRG_CROSSMATCH_RESERVE (which FOLLOWS it), so the bag is
-- captured as the lab saw it, before it was kept for the patient.
CREATE OR REPLACE TRIGGER trg_decision_crossmatch
AFTER INSERT ON crossmatches
FOR EACH ROW
DECLARE
    v_inputs CLOB;
BEGIN
    SELECT JSON_OBJECT(
             'result'          VALUE :NEW.result,
             'revision'        VALUE :NEW.revision_no,
             'replaces_result' VALUE CASE WHEN :NEW.supersedes_id IS NOT NULL
                                         THEN DECODE(:NEW.result, 'COMPATIBLE', 'INCOMPATIBLE', 'COMPATIBLE') END,
             'correction_reason' VALUE :NEW.correction_reason,
             'bag'             VALUE b.barcode,
             'component'       VALUE b.component,
             'bag_group'       VALUE b.blood_group,
             'bag_status'      VALUE b.status,
             'use_by'          VALUE TO_CHAR(b.expires_at, 'DD Mon YYYY HH:MI AM'),
             'fridge'          VALUE u.unit_code,
             'fridge_temp_c'   VALUE u.last_temp_c,
             'donation'        VALUE dn.donation_code,
             'donation_status' VALUE dn.status,
             'donor'           VALUE d.full_name,
             'tests'           VALUE JSON_OBJECT('HIV' VALUE dn.test_hiv, 'HBV' VALUE dn.test_hbv,
                                                 'HCV' VALUE dn.test_hcv, 'Syphilis' VALUE dn.test_syphilis,
                                                 'Malaria' VALUE dn.test_malaria, 'Group' VALUE dn.test_blood_group),
             'patient'         VALUE p.full_name,
             'hospital_no'     VALUE p.hospital_no,
             'patient_group'   VALUE p.blood_group,
             'needs'           VALUE r.units_needed || ' ' || r.component,
             'urgency'         VALUE r.urgency
             RETURNING CLOB)
    INTO v_inputs
    FROM blood_bags b
    JOIN donations dn ON dn.donation_id = b.donation_id
    JOIN donors d     ON d.donor_id = dn.donor_id
    LEFT JOIN storage_units u ON u.unit_id = b.unit_id
    CROSS JOIN blood_requests r
    JOIN patients p   ON p.patient_id = r.patient_id
    WHERE b.bag_id = :NEW.bag_id AND r.request_id = :NEW.request_id;

    INSERT INTO decision_inputs (context_id, decision, outcome, revision_no, donation_id, bag_id,
                                 request_id, crossmatch_id, inputs)
    SELECT pkg_provenance.current_context_id, 'CROSSMATCH', :NEW.result, :NEW.revision_no, b.donation_id,
           :NEW.bag_id, :NEW.request_id, :NEW.crossmatch_id, v_inputs
    FROM blood_bags b WHERE b.bag_id = :NEW.bag_id;
END;
/

-- A donation passed or failed screening: the six results and the health check.
CREATE OR REPLACE TRIGGER trg_decision_screening
AFTER UPDATE OF status ON donations
FOR EACH ROW
WHEN (NEW.status IN ('PASSED', 'FAILED') AND OLD.status <> NEW.status)
DECLARE
    v_inputs CLOB;
BEGIN
    SELECT JSON_OBJECT(
             'result'          VALUE :NEW.status,
             'was'             VALUE :OLD.status,
             'donation'        VALUE :NEW.donation_code,
             'donor'           VALUE d.full_name,
             'national_id'     VALUE d.national_id,
             'tests'           VALUE JSON_OBJECT('HIV' VALUE :NEW.test_hiv, 'HBV' VALUE :NEW.test_hbv,
                                                 'HCV' VALUE :NEW.test_hcv, 'Syphilis' VALUE :NEW.test_syphilis,
                                                 'Malaria' VALUE :NEW.test_malaria, 'Group' VALUE :NEW.test_blood_group),
             'health_check'    VALUE JSON_OBJECT('hemoglobin' VALUE :NEW.hemoglobin, 'weight_kg' VALUE :NEW.weight_kg,
                                                 'bp' VALUE :NEW.bp_systolic || '/' || :NEW.bp_diastolic,
                                                 'pulse' VALUE :NEW.pulse, 'temperature_c' VALUE :NEW.temperature_c,
                                                 'volume_ml' VALUE :NEW.volume_ml)
             RETURNING CLOB)
    INTO v_inputs
    FROM donors d WHERE d.donor_id = :NEW.donor_id;

    INSERT INTO decision_inputs (context_id, decision, outcome, donation_id, inputs)
    VALUES (pkg_provenance.current_context_id, 'SCREENING', :NEW.status, :NEW.donation_id, v_inputs);
END;
/

-- A bag given to a patient: the bag as it was, its tests and the crossmatch
-- that cleared it.
CREATE OR REPLACE TRIGGER trg_decision_issue
AFTER INSERT ON transfusions
FOR EACH ROW
DECLARE
    v_inputs CLOB;
BEGIN
    SELECT JSON_OBJECT(
             'result'          VALUE 'GIVEN',
             'bag'             VALUE b.barcode,
             'component'       VALUE b.component,
             'bag_group'       VALUE b.blood_group,
             'bag_status'      VALUE b.status,
             'use_by'          VALUE TO_CHAR(b.expires_at, 'DD Mon YYYY HH:MI AM'),
             'in_date'         VALUE CASE WHEN b.expires_at > SYSTIMESTAMP THEN 'YES' ELSE 'NO' END,
             'donation'        VALUE dn.donation_code,
             'donation_status' VALUE dn.status,
             'donor'           VALUE d.full_name,
             'tests'           VALUE JSON_OBJECT('HIV' VALUE dn.test_hiv, 'HBV' VALUE dn.test_hbv,
                                                 'HCV' VALUE dn.test_hcv, 'Syphilis' VALUE dn.test_syphilis,
                                                 'Malaria' VALUE dn.test_malaria, 'Group' VALUE dn.test_blood_group),
             'crossmatch'      VALUE (SELECT x.result || ' by ' || s.full_name || ' at ' ||
                                             TO_CHAR(x.done_at, 'DD Mon YYYY HH:MI AM') ||
                                             CASE WHEN x.revision_no > 1 THEN ' (revision ' || x.revision_no || ')' END
                                      FROM v_crossmatch_now x JOIN staff s ON s.staff_id = x.done_by
                                      WHERE x.request_id = :NEW.request_id AND x.bag_id = :NEW.bag_id),
             'patient'         VALUE p.full_name,
             'hospital_no'     VALUE p.hospital_no,
             'patient_group'   VALUE p.blood_group,
             'ward'            VALUE p.ward
             RETURNING CLOB)
    INTO v_inputs
    FROM blood_bags b
    JOIN donations dn ON dn.donation_id = b.donation_id
    JOIN donors d     ON d.donor_id = dn.donor_id
    CROSS JOIN blood_requests r
    JOIN patients p   ON p.patient_id = r.patient_id
    WHERE b.bag_id = :NEW.bag_id AND r.request_id = :NEW.request_id;

    INSERT INTO decision_inputs (context_id, decision, outcome, donation_id, bag_id, request_id,
                                 transfusion_id, inputs)
    SELECT pkg_provenance.current_context_id, 'ISSUE', 'GIVEN', b.donation_id, :NEW.bag_id,
           :NEW.request_id, :NEW.transfusion_id, v_inputs
    FROM blood_bags b WHERE b.bag_id = :NEW.bag_id;
END;
/
