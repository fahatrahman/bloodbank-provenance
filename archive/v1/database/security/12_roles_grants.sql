/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/security/12_roles_grants.sql
   Purpose : Role-based security inside the database. Nobody except the
             schema owner may INSERT, UPDATE or DELETE a table directly.
   Run as  : BLOODBANK (called by database/install.sql)
   Creates :
     - Views : V_INVENTORY, V_PENDING_REQUESTS, V_OPEN_ALERTS, V_DONORS,
               V_PATIENTS, V_LAB_WORKLIST, V_AUDIT_TRAIL
     - Roles : ROLE_FRONT_DESK, ROLE_LAB, ROLE_ADMIN (granted to BB_APP)

   Who may do what
   ---------------
                      business      lineage   correct /   read every   read the
                      procedures    queries   delete      table        audit trail
     ROLE_FRONT_DESK      yes          -          -           -            -
     ROLE_LAB             yes         yes         -     lineage tables     -
     ROLE_ADMIN           yes         yes        yes         yes          yes

   Two layers work together:
     1. Oracle roles decide which PACKAGES and VIEWS a database session
        may use at all (e.g. only ROLE_ADMIN can run PKG_ADMIN, and no
        role has direct INSERT/UPDATE/DELETE on any table).
     2. Inside the packages, begin_action checks the STAFF member's role
        and STATUS_TRANSITIONS checks every state change, so a lab officer
        cannot discard a bag even though the lab may run PKG_BLOOD_OPS.
   ====================================================================== */

PROMPT --- 12: views, roles and grants

-- ---------------------------------------------------------------------
-- Views (what the screens show)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_inventory AS
SELECT c.component_id, c.barcode, c.type_code, c.blood_group, c.volume_ml, c.status,
       u.unit_code, f.facility_name, c.expires_at,
       ROUND(CAST(c.expires_at AS DATE) - SYSDATE, 1) AS days_left
FROM blood_components c
JOIN facilities f         ON f.facility_id = c.facility_id
LEFT JOIN storage_units u ON u.unit_id = c.current_unit_id
WHERE c.status IN ('QUARANTINED', 'AVAILABLE', 'RESERVED', 'ISSUED', 'RECALLED');

CREATE OR REPLACE VIEW v_pending_requests AS
SELECT r.request_id, p.hospital_no, p.full_name AS patient, p.blood_group AS patient_group,
       r.type_code, r.units_requested, r.urgency, r.status, r.requesting_doctor, r.requested_at,
       (SELECT COUNT(*) FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
        WHERE x.request_id = r.request_id AND x.approval_status = 'APPROVED'
          AND c.status IN ('RESERVED', 'ISSUED')) AS units_ready
FROM transfusion_requests r JOIN patients p ON p.patient_id = r.patient_id
WHERE r.status NOT IN ('COMPLETED', 'CANCELLED');

CREATE OR REPLACE VIEW v_open_alerts AS
SELECT alert_id, alert_type, severity, target_role, entity_type, entity_id, message, created_at
FROM alerts
WHERE alert_status = 'OPEN';

CREATE OR REPLACE VIEW v_donors AS
SELECT d.donor_id, d.national_id, d.full_name, d.blood_group, d.eligibility_status, d.deferred_until,
       (SELECT MAX(x.collection_time) FROM donations x WHERE x.donor_id = d.donor_id) AS last_donation
FROM donors d;

CREATE OR REPLACE VIEW v_patients AS
SELECT p.patient_id, p.hospital_no, p.full_name, p.blood_group, p.ward, f.facility_name
FROM patients p JOIN facilities f ON f.facility_id = p.facility_id;

CREATE OR REPLACE VIEW v_lab_worklist AS
SELECT d.donation_code, t.test_code, t.result, d.status AS donation_status, d.collection_time
FROM lab_tests t JOIN donations d ON d.donation_id = t.donation_id
WHERE t.result = 'PENDING';

-- one line per logged change: who, as what, why, what changed
CREATE OR REPLACE VIEW v_audit_trail AS
SELECT a.audit_id, a.changed_at, a.table_name, a.row_pk, a.operation,
       cc.context_id, cc.parent_context_id, cc.action_name, cc.acting_role,
       NVL(s.full_name, cc.db_user) AS who, cc.reason, cc.is_cascade,
       a.old_data, a.new_data
FROM audit_log a
JOIN change_context cc ON cc.context_id = a.context_id
LEFT JOIN staff s      ON s.staff_id = cc.staff_id;

-- ---------------------------------------------------------------------
-- Roles. Re-running is safe: an existing role is dropped first.
-- ---------------------------------------------------------------------
DECLARE
    PROCEDURE run (p_sql VARCHAR2) IS
    BEGIN
        EXECUTE IMMEDIATE p_sql;
    END;
    PROCEDURE make_role (p_role VARCHAR2) IS
    BEGIN
        BEGIN
            EXECUTE IMMEDIATE 'DROP ROLE ' || p_role;
        EXCEPTION WHEN OTHERS THEN
            IF SQLCODE NOT IN (-1919, -1924) THEN RAISE; END IF;   -- role does not exist yet
        END;
        EXECUTE IMMEDIATE 'CREATE ROLE ' || p_role;
    END;
BEGIN
    make_role('ROLE_FRONT_DESK');
    make_role('ROLE_LAB');
    make_role('ROLE_ADMIN');

    -- front desk: its procedures and the screens it needs
    run('GRANT EXECUTE ON pkg_blood_ops TO role_front_desk');
    FOR v IN (SELECT column_value AS name FROM TABLE(SYS.ODCIVARCHAR2LIST(
                  'V_INVENTORY', 'V_PENDING_REQUESTS', 'V_OPEN_ALERTS', 'V_DONORS', 'V_PATIENTS'))) LOOP
        run('GRANT SELECT ON ' || v.name || ' TO role_front_desk');
    END LOOP;

    -- lab: the same, plus lineage queries and the test worklist
    run('GRANT EXECUTE ON pkg_blood_ops TO role_lab');
    run('GRANT EXECUTE ON pkg_trace TO role_lab');
    -- the PKG_TRACE macros are expanded into the caller's own query, so the
    -- caller needs to read the tables they walk (read only)
    FOR t IN (SELECT column_value AS name FROM TABLE(SYS.ODCIVARCHAR2LIST(
                  'BLOOD_COMPONENTS', 'COMPONENT_LINEAGE', 'DONATIONS', 'DONORS', 'TRANSFUSIONS',
                  'PATIENTS', 'STORAGE_UNITS', 'CUSTODY_LOG', 'AUDIT_STATUS_HISTORY'))) LOOP
        run('GRANT SELECT ON ' || t.name || ' TO role_lab');
    END LOOP;
    FOR v IN (SELECT column_value AS name FROM TABLE(SYS.ODCIVARCHAR2LIST(
                  'V_INVENTORY', 'V_PENDING_REQUESTS', 'V_OPEN_ALERTS', 'V_DONORS', 'V_PATIENTS',
                  'V_LAB_WORKLIST'))) LOOP
        run('GRANT SELECT ON ' || v.name || ' TO role_lab');
    END LOOP;

    -- admin: everything the others have, corrections, and read access to
    -- every table and the full audit trail - but still no direct DML
    run('GRANT role_front_desk, role_lab TO role_admin');
    run('GRANT EXECUTE ON pkg_admin TO role_admin');
    run('GRANT EXECUTE ON pkg_provenance TO role_admin');
    run('GRANT SELECT ON v_audit_trail TO role_admin');
    FOR t IN (SELECT table_name FROM user_tables ORDER BY table_name) LOOP
        run('GRANT SELECT ON ' || t.table_name || ' TO role_admin');
    END LOOP;

    -- the web app's database user acts for all three kinds of staff; the
    -- packages then check which staff member is acting
    run('GRANT role_admin TO bb_app');
END;
/
