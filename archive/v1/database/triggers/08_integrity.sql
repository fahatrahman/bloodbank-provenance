/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/triggers/08_integrity.sql
   Purpose : Rule and protection triggers.
   Run as  : BLOODBANK (called by database/install.sql)
   Creates (stage 1):
     - TRG_DONATION_STATUS_RULES, TRG_COMPONENT_STATUS_RULES,
       TRG_REQUEST_STATUS_RULES   : enforce the STATUS_TRANSITIONS state machine
     - TRG_IMMUTABLE_* (x 8)      : provenance tables are append-only
   Stage 3 adds: TRG_EXPIRY_GUARD, TRG_DONATION_INTERVAL, TRG_ISSUE_SAFETY,
                 TRG_AUDIT_HASH_CHAIN.
   ====================================================================== */

PROMPT --- 08: status rules and audit protection

-- ---------------------------------------------------------------------
-- State machine. BEFORE triggers, so a forbidden change is stopped
-- before anything is written. The allowed moves are DATA in
-- STATUS_TRANSITIONS, checked by pkg_provenance.check_transition.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_donation_status_rules
BEFORE INSERT OR UPDATE OF status ON donations
FOR EACH ROW
BEGIN
    IF INSERTING THEN
        pkg_provenance.check_transition('DONATION', NULL, :NEW.status);
    ELSIF :OLD.status <> :NEW.status THEN
        pkg_provenance.check_transition('DONATION', :OLD.status, :NEW.status);
    END IF;
END;
/

CREATE OR REPLACE TRIGGER trg_component_status_rules
BEFORE INSERT OR UPDATE OF status ON blood_components
FOR EACH ROW
BEGIN
    IF INSERTING THEN
        pkg_provenance.check_transition('COMPONENT', NULL, :NEW.status);
    ELSIF :OLD.status <> :NEW.status THEN
        pkg_provenance.check_transition('COMPONENT', :OLD.status, :NEW.status);
    END IF;
END;
/

CREATE OR REPLACE TRIGGER trg_request_status_rules
BEFORE INSERT OR UPDATE OF status ON transfusion_requests
FOR EACH ROW
BEGIN
    IF INSERTING THEN
        pkg_provenance.check_transition('REQUEST', NULL, :NEW.status);
    ELSIF :OLD.status <> :NEW.status THEN
        pkg_provenance.check_transition('REQUEST', :OLD.status, :NEW.status);
    END IF;
END;
/

-- ---------------------------------------------------------------------
-- Append-only provenance. Nobody (not even the schema owner through the
-- application) may rewrite or delete history.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_immutable_change_context
BEFORE UPDATE OR DELETE ON change_context
BEGIN
    RAISE_APPLICATION_ERROR(-20010, 'CHANGE_CONTEXT is append-only: provenance cannot be changed or deleted');
END;
/

CREATE OR REPLACE TRIGGER trg_immutable_audit_log
BEFORE UPDATE OR DELETE ON audit_log
BEGIN
    RAISE_APPLICATION_ERROR(-20010, 'AUDIT_LOG is append-only: provenance cannot be changed or deleted');
END;
/

CREATE OR REPLACE TRIGGER trg_immutable_status_history
BEFORE UPDATE OR DELETE ON audit_status_history
BEGIN
    RAISE_APPLICATION_ERROR(-20010, 'AUDIT_STATUS_HISTORY is append-only: provenance cannot be changed or deleted');
END;
/

CREATE OR REPLACE TRIGGER trg_immutable_lab_results
BEFORE UPDATE OR DELETE ON audit_lab_results
BEGIN
    RAISE_APPLICATION_ERROR(-20010, 'AUDIT_LAB_RESULTS is append-only: provenance cannot be changed or deleted');
END;
/

CREATE OR REPLACE TRIGGER trg_immutable_custody_log
BEFORE UPDATE OR DELETE ON custody_log
BEGIN
    RAISE_APPLICATION_ERROR(-20010, 'CUSTODY_LOG is append-only: provenance cannot be changed or deleted');
END;
/

CREATE OR REPLACE TRIGGER trg_immutable_donor_elig
BEFORE UPDATE OR DELETE ON audit_donor_eligibility
BEGIN
    RAISE_APPLICATION_ERROR(-20010, 'AUDIT_DONOR_ELIGIBILITY is append-only: provenance cannot be changed or deleted');
END;
/

CREATE OR REPLACE TRIGGER trg_immutable_login_audit
BEFORE UPDATE OR DELETE ON login_audit
BEGIN
    RAISE_APPLICATION_ERROR(-20010, 'LOGIN_AUDIT is append-only: provenance cannot be changed or deleted');
END;
/

-- ALERTS: may be acknowledged, but the alert itself may never change.
CREATE OR REPLACE TRIGGER trg_immutable_alerts
BEFORE UPDATE OR DELETE ON alerts
FOR EACH ROW
BEGIN
    IF DELETING THEN
        RAISE_APPLICATION_ERROR(-20010, 'ALERTS cannot be deleted');
    END IF;
    IF :OLD.context_id <> :NEW.context_id OR :OLD.alert_type <> :NEW.alert_type
       OR :OLD.severity <> :NEW.severity OR :OLD.message <> :NEW.message
       OR NVL(:OLD.entity_id, -1) <> NVL(:NEW.entity_id, -1)
       OR NVL(:OLD.entity_type, '-') <> NVL(:NEW.entity_type, '-')
       OR NVL(:OLD.target_role, '-') <> NVL(:NEW.target_role, '-')
       OR :OLD.created_at <> :NEW.created_at THEN
        RAISE_APPLICATION_ERROR(-20010, 'Only the acknowledgement of an alert may be updated');
    END IF;
END;
/
