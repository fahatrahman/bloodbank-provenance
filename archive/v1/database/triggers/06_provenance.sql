/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/triggers/06_provenance.sql
   Purpose : 6 specific provenance triggers. AUDIT_LOG already has every
             change as JSON; these triggers copy the most important ones
             into plain columns so provenance queries are simple.
   Run as  : BLOODBANK (called by database/install.sql)
   Creates :
     - TRG_DONATION_STATUS_HIST     donation state changes  -> AUDIT_STATUS_HISTORY
     - TRG_COMPONENT_STATUS_HIST    bag state changes       -> AUDIT_STATUS_HISTORY
     - TRG_REQUEST_STATUS_HIST      request state changes   -> AUDIT_STATUS_HISTORY
     - TRG_LAB_RESULT_AUDIT         test results entered    -> AUDIT_LAB_RESULTS
     - TRG_COMPONENT_CUSTODY        bag moved between units -> CUSTODY_LOG
     - TRG_DONOR_ELIGIBILITY_AUDIT  donor eligibility       -> AUDIT_DONOR_ELIGIBILITY
   ====================================================================== */

PROMPT --- 06: provenance triggers

-- ---------------------------------------------------------------------
-- State history (how-provenance). The creation of a record is logged too
-- (from_status NULL), so the history starts at the very first state.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_donation_status_hist
AFTER INSERT OR UPDATE OF status ON donations
FOR EACH ROW
BEGIN
    IF INSERTING THEN
        pkg_provenance.log_status('DONATION', :NEW.donation_id, NULL, :NEW.status);
    ELSIF :OLD.status <> :NEW.status THEN
        pkg_provenance.log_status('DONATION', :NEW.donation_id, :OLD.status, :NEW.status);
    END IF;
END;
/

CREATE OR REPLACE TRIGGER trg_component_status_hist
AFTER INSERT OR UPDATE OF status ON blood_components
FOR EACH ROW
BEGIN
    IF INSERTING THEN
        pkg_provenance.log_status('COMPONENT', :NEW.component_id, NULL, :NEW.status);
    ELSIF :OLD.status <> :NEW.status THEN
        pkg_provenance.log_status('COMPONENT', :NEW.component_id, :OLD.status, :NEW.status);
    END IF;
END;
/

CREATE OR REPLACE TRIGGER trg_request_status_hist
AFTER INSERT OR UPDATE OF status ON transfusion_requests
FOR EACH ROW
BEGIN
    IF INSERTING THEN
        pkg_provenance.log_status('REQUEST', :NEW.request_id, NULL, :NEW.status);
    ELSIF :OLD.status <> :NEW.status THEN
        pkg_provenance.log_status('REQUEST', :NEW.request_id, :OLD.status, :NEW.status);
    END IF;
END;
/

-- ---------------------------------------------------------------------
-- Lab results: who entered which result, and every later correction.
-- The empty PENDING rows created at collection time are not logged.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_lab_result_audit
AFTER INSERT OR UPDATE OF result, result_value ON lab_tests
FOR EACH ROW
DECLARE
    v_old_result lab_tests.result%TYPE;          -- INSERTING/UPDATING cannot be used inside SQL,
    v_old_value  lab_tests.result_value%TYPE;    -- so the old values are worked out here first
BEGIN
    IF INSERTING AND :NEW.result = 'PENDING' THEN
        RETURN;
    END IF;
    IF UPDATING THEN
        IF :OLD.result = :NEW.result AND NVL(:OLD.result_value, '~') = NVL(:NEW.result_value, '~') THEN
            RETURN;
        END IF;
        v_old_result := :OLD.result;
        v_old_value  := :OLD.result_value;
    END IF;

    INSERT INTO audit_lab_results
        (context_id, test_id, donation_id, test_code, old_result, new_result,
         old_value, new_value, tested_by, verified_by)
    VALUES
        (pkg_provenance.current_context_id, :NEW.test_id, :NEW.donation_id, :NEW.test_code,
         v_old_result, :NEW.result, v_old_value, :NEW.result_value,
         :NEW.tested_by, :NEW.verified_by);
END;
/

-- ---------------------------------------------------------------------
-- Chain of custody (where-provenance): every time a bag is placed in or
-- moved to another storage unit or facility.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_component_custody
AFTER INSERT OR UPDATE OF current_unit_id, facility_id ON blood_components
FOR EACH ROW
DECLARE
    v_from_unit     NUMBER;      -- NULL when the bag is first created
    v_from_facility NUMBER;
BEGIN
    IF UPDATING THEN
        IF NVL(:OLD.current_unit_id, -1) = NVL(:NEW.current_unit_id, -1)
           AND :OLD.facility_id = :NEW.facility_id THEN
            RETURN;                  -- nothing moved
        END IF;
        v_from_unit     := :OLD.current_unit_id;
        v_from_facility := :OLD.facility_id;
    END IF;

    INSERT INTO custody_log
        (context_id, component_id, from_unit_id, to_unit_id,
         from_facility_id, to_facility_id, moved_by)
    VALUES
        (pkg_provenance.current_context_id, :NEW.component_id,
         v_from_unit, :NEW.current_unit_id, v_from_facility, :NEW.facility_id,
         pkg_provenance.current_staff_id);
END;
/

-- ---------------------------------------------------------------------
-- Donor eligibility: every deferral and what caused it (the context
-- links to the cascade, e.g. a positive test).
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_donor_eligibility_audit
AFTER UPDATE OF eligibility_status, deferred_until ON donors
FOR EACH ROW
WHEN (OLD.eligibility_status <> NEW.eligibility_status
      OR NVL(OLD.deferred_until, DATE '1900-01-01') <> NVL(NEW.deferred_until, DATE '1900-01-01'))
BEGIN
    INSERT INTO audit_donor_eligibility
        (context_id, donor_id, old_status, new_status, old_deferred_until, new_deferred_until)
    VALUES
        (pkg_provenance.current_context_id, :NEW.donor_id, :OLD.eligibility_status,
         :NEW.eligibility_status, :OLD.deferred_until, :NEW.deferred_until);
END;
/
