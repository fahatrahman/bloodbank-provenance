/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/security/12_views_roles_permissions.sql
   Purpose : Views the screens read, and role-based security. Nobody
             except the schema owner may INSERT, UPDATE or DELETE a table:
             every change goes through PKG_BANK.
   Run as  : BLOODBANK (called by database/install.sql)
   Creates :
     - Views : V_BAG_FATE     every bag with its donor and where it went
               V_STATUS_TRAIL every state change with who / role / why
               V_TEST_CHANGES every test result entered or changed
               V_AUDIT_TRAIL  every row change (before / after JSON)
               V_OPEN_ALERTS  alerts still waiting for someone
     - Roles : ROLE_FRONT_DESK -> BB_DESK  (EXECUTE on PKG_DESK)
               ROLE_LAB        -> BB_LAB   (EXECUTE on PKG_LAB)
               ROLE_ADMIN      -> BB_ADMIN (PKG_ADMIN + both roles above)
               BB_APP (signs staff in) only reads STAFF and runs PKG_COMMON

   Two layers work together:
     1. Oracle decides which package a session may run: each role account
        has EXECUTE on its own package only.
     2. Inside PKG_BANK, begin_action checks the staff member's role and
        STATUS_RULES checks every state change.
   ====================================================================== */

PROMPT --- 12: views, roles and grants

-- every bag, its donor, and what happened to it in the end
CREATE OR REPLACE VIEW v_bag_fate AS
SELECT b.bag_id, b.barcode, b.component, b.blood_group, b.volume_ml, b.status, b.expires_at,
       u.unit_code, dn.donation_id, dn.donation_code, dn.status AS donation_status,
       d.donor_id, d.full_name AS donor_name,
       t.transfusion_id, t.given_at,
       p.patient_id, p.hospital_no, p.full_name AS patient_name
FROM blood_bags b
JOIN donations dn         ON dn.donation_id = b.donation_id
JOIN donors d             ON d.donor_id = dn.donor_id
LEFT JOIN storage_units u ON u.unit_id = b.unit_id
LEFT JOIN transfusions t  ON t.bag_id = b.bag_id
LEFT JOIN blood_requests r ON r.request_id = t.request_id
LEFT JOIN patients p      ON p.patient_id = r.patient_id;

-- one line per state change: who, as what, why, and what caused it
CREATE OR REPLACE VIEW v_status_trail AS
SELECT h.history_id, h.changed_at, h.entity, h.entity_id, h.from_status, h.to_status,
       cc.context_id, cc.parent_context_id, cc.action_name, cc.acting_role, cc.is_automatic,
       NVL(s.full_name, CASE WHEN cc.acting_role = 'SYSTEM' THEN 'System' ELSE cc.db_user END) AS who,
       NVL(cc.reason, (SELECT pc.reason FROM change_context pc WHERE pc.context_id = cc.parent_context_id)) AS reason
FROM status_history h
JOIN change_context cc ON cc.context_id = h.context_id
LEFT JOIN staff s      ON s.staff_id = cc.staff_id;

CREATE OR REPLACE VIEW v_test_changes AS
SELECT t.test_audit_id, t.changed_at, t.donation_id, dn.donation_code, dn.donor_id,
       t.test_name, t.old_result, t.new_result,
       CASE WHEN t.old_result IS NULL THEN 'ENTERED' ELSE 'CHANGED' END AS kind,
       cc.context_id, cc.action_name, cc.acting_role,
       NVL(s.full_name, cc.db_user) AS who, cc.reason
FROM test_result_audit t
JOIN donations dn      ON dn.donation_id = t.donation_id
JOIN change_context cc ON cc.context_id = t.context_id
LEFT JOIN staff s      ON s.staff_id = cc.staff_id;

CREATE OR REPLACE VIEW v_audit_trail AS
SELECT a.audit_id, a.changed_at, a.table_name, a.row_pk, a.operation,
       cc.context_id, cc.parent_context_id, cc.action_name, cc.acting_role, cc.is_automatic,
       NVL(s.full_name, CASE WHEN cc.acting_role = 'SYSTEM' THEN 'System' ELSE cc.db_user END) AS who,
       cc.reason, a.old_data, a.new_data
FROM audit_log a
JOIN change_context cc ON cc.context_id = a.context_id
LEFT JOIN staff s      ON s.staff_id = cc.staff_id;

CREATE OR REPLACE VIEW v_open_alerts AS
SELECT alert_id, severity, target_role, entity, entity_id, message, created_at
FROM alerts
WHERE alert_status = 'OPEN';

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

    -- Reading: every role may read the tables and views the screens show
    -- (reading changes nothing). Writing: only through the role's OWN
    -- package; no role has INSERT / UPDATE / DELETE on any table.
    FOR t IN (SELECT table_name AS name FROM user_tables
              UNION ALL SELECT view_name FROM user_views) LOOP
        run('GRANT SELECT ON ' || t.name || ' TO role_front_desk');
        run('GRANT SELECT ON ' || t.name || ' TO role_lab');
    END LOOP;
    run('GRANT EXECUTE ON pkg_common TO role_front_desk');
    run('GRANT EXECUTE ON pkg_common TO role_lab');

    -- front desk: PKG_DESK only (not PKG_LAB, PKG_ADMIN or PKG_BANK)
    run('GRANT EXECUTE ON pkg_desk TO role_front_desk');
    -- lab: PKG_LAB only
    run('GRANT EXECUTE ON pkg_lab TO role_lab');
    -- admin: PKG_ADMIN and the provenance tools (time travel, chain check);
    -- the admin may also act for the desk and the lab (as PKG_BANK allows)
    run('GRANT role_front_desk, role_lab TO role_admin');
    run('GRANT EXECUTE ON pkg_admin TO role_admin');
    run('GRANT EXECUTE ON pkg_provenance TO role_admin');

    -- One database account per role (created by an administrator in
    -- database/setup/01_create_staff_role_accounts.sql; the web app reaches them through
    -- BB_APP as a proxy). Skipped with a note if they do not exist yet.
    FOR a IN (SELECT 'BB_DESK' AS usr, 'ROLE_FRONT_DESK' AS role FROM dual UNION ALL
              SELECT 'BB_LAB', 'ROLE_LAB' FROM dual UNION ALL
              SELECT 'BB_ADMIN', 'ROLE_ADMIN' FROM dual) LOOP
        BEGIN
            run('GRANT ' || a.role || ' TO ' || a.usr);
        EXCEPTION WHEN OTHERS THEN
            IF SQLCODE <> -1917 THEN RAISE; END IF;   -- user does not exist
            DBMS_OUTPUT.PUT_LINE('Note: ' || a.usr || ' does not exist yet: run database/setup/01_create_staff_role_accounts.sql as SYSDBA');
        END;
    END LOOP;

    -- BB_APP itself only signs staff in: it reads STAFF and logs the
    -- sign-in. It can no longer run any action.
    run('GRANT SELECT ON staff TO bb_app');
    run('GRANT EXECUTE ON pkg_common TO bb_app');
END;
/
