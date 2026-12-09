/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : tests/database/verify_install.sql
   Purpose : Checks the installation: object counts, invalid objects and
             that provenance was really captured.
   Run as  : BLOODBANK (called at the end of database/install.sql, or alone)
   Expected: 18 tables, 28 triggers (10 audit + 3 state + 1 test results
             + 3 decision inputs + 5 cascade + 6 locks), 7 packages,
             6 views, 1 job, 3 roles,
             0 invalid objects, and an unbroken audit hash chain.
   ====================================================================== */

SET SERVEROUTPUT ON
SET FEEDBACK OFF

PROMPT
PROMPT ================== Installation check ==================

COLUMN check_name FORMAT A40
COLUMN result     FORMAT A12
COLUMN expected   FORMAT A12

SELECT 'Tables'                      AS check_name, TO_CHAR(COUNT(*)) AS result, '18' AS expected FROM user_tables
UNION ALL
SELECT 'Triggers (total)',             TO_CHAR(COUNT(*)), '28' FROM user_triggers
UNION ALL
SELECT '  audit TRG_AUD_*',            TO_CHAR(COUNT(*)), '10' FROM user_triggers WHERE trigger_name LIKE 'TRG\_AUD\_%' ESCAPE '\'
UNION ALL
SELECT '  state TRG_STATE_*',          TO_CHAR(COUNT(*)), '3'  FROM user_triggers WHERE trigger_name LIKE 'TRG\_STATE\_%' ESCAPE '\'
UNION ALL
SELECT '  append-only TRG_LOCK_*',     TO_CHAR(COUNT(*)), '6'  FROM user_triggers WHERE trigger_name LIKE 'TRG\_LOCK\_%' ESCAPE '\'
UNION ALL
SELECT '  decision TRG_DECISION_*',    TO_CHAR(COUNT(*)), '3'  FROM user_triggers WHERE trigger_name LIKE 'TRG\_DECISION\_%' ESCAPE '\'
UNION ALL
SELECT 'Packages',                     TO_CHAR(COUNT(*)), '7'  FROM user_objects WHERE object_type = 'PACKAGE'
UNION ALL
SELECT 'Views',                        TO_CHAR(COUNT(*)), '6'  FROM user_views
UNION ALL
SELECT 'Scheduled jobs (enabled)',     TO_CHAR(COUNT(*)), '1'  FROM user_scheduler_jobs WHERE enabled = 'TRUE'
UNION ALL
SELECT 'Roles (ROLE_*)',               TO_CHAR(COUNT(*)), '3'  FROM user_role_privs WHERE granted_role LIKE 'ROLE\_%' ESCAPE '\'
UNION ALL
SELECT 'INVALID objects',              TO_CHAR(COUNT(*)), '0'  FROM user_objects WHERE status <> 'VALID'
UNION ALL
SELECT 'Audit chain (0 = unbroken)',   TO_CHAR(pkg_provenance.verify_audit_chain), '0' FROM dual;

PROMPT
PROMPT ================== Provenance captured by the sample data ==================

SELECT 'CHANGE_CONTEXT rows'        AS check_name, TO_CHAR(COUNT(*)) AS result FROM change_context
UNION ALL
SELECT '  of which automatic',       TO_CHAR(COUNT(*)) FROM change_context WHERE is_automatic = 'Y'
UNION ALL
SELECT 'AUDIT_LOG rows',             TO_CHAR(COUNT(*)) FROM audit_log
UNION ALL
SELECT 'STATUS_HISTORY rows',        TO_CHAR(COUNT(*)) FROM status_history
UNION ALL
SELECT 'TEST_RESULT_AUDIT rows',     TO_CHAR(COUNT(*)) FROM test_result_audit
UNION ALL
SELECT 'ALERTS rows',                TO_CHAR(COUNT(*)) FROM alerts
UNION ALL
SELECT 'DECISION_INPUTS rows',       TO_CHAR(COUNT(*)) FROM decision_inputs
UNION ALL
SELECT 'PAYMENTS rows',              TO_CHAR(COUNT(*)) FROM payments;

PROMPT
PROMPT Invalid objects (should be none):
COLUMN object_name FORMAT A40
SELECT object_type, object_name FROM user_objects WHERE status <> 'VALID';

PROMPT
PROMPT Donations and bags after the sample story:
COLUMN status FORMAT A15
SELECT 'DONATION' AS what, status, COUNT(*) AS n FROM donations GROUP BY status
UNION ALL
SELECT 'BAG', status, COUNT(*) FROM blood_bags GROUP BY status
UNION ALL
SELECT 'REQUEST', status, COUNT(*) FROM blood_requests GROUP BY status
ORDER BY 1, 2;
