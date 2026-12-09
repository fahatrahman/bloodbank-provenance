/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : tests/database/verify_install.sql
   Purpose : Checks the installation: object counts, invalid objects and
             that provenance was really captured.
   Run as  : BLOODBANK (called at the end of database/install.sql, or alone)
   Expected after stage 2: 26 tables, 42 triggers (17 audit + 6 provenance
             + 8 cascade + 3 status rules + 8 immutable), 5 packages,
             7 views, 1 scheduled job, 3 roles, 0 invalid objects.
   ====================================================================== */

SET SERVEROUTPUT ON
SET FEEDBACK OFF

PROMPT
PROMPT ================== Installation check ==================

COLUMN check_name FORMAT A40
COLUMN result     FORMAT A12
COLUMN expected   FORMAT A12

SELECT 'Tables'                       AS check_name, TO_CHAR(COUNT(*)) AS result, '26' AS expected FROM user_tables
UNION ALL
SELECT 'Triggers (total)',              TO_CHAR(COUNT(*)), '42' FROM user_triggers
UNION ALL
SELECT '  generic audit TRG_AUD_*',     TO_CHAR(COUNT(*)), '17' FROM user_triggers WHERE trigger_name LIKE 'TRG\_AUD\_%' ESCAPE '\'
UNION ALL
SELECT '  compound (cascade) triggers', TO_CHAR(COUNT(*)), '8'  FROM user_triggers WHERE trigger_type = 'COMPOUND'
UNION ALL
SELECT '  append-only TRG_IMMUTABLE_*', TO_CHAR(COUNT(*)), '8'  FROM user_triggers WHERE trigger_name LIKE 'TRG\_IMMUTABLE\_%' ESCAPE '\'
UNION ALL
SELECT 'Packages',                      TO_CHAR(COUNT(*)), '5'  FROM user_objects WHERE object_type = 'PACKAGE'
UNION ALL
SELECT 'Views',                         TO_CHAR(COUNT(*)), '7'  FROM user_views
UNION ALL
SELECT 'Scheduled jobs (enabled)',      TO_CHAR(COUNT(*)), '1'  FROM user_scheduler_jobs WHERE enabled = 'TRUE'
UNION ALL
SELECT 'Roles (ROLE_*)',                TO_CHAR(COUNT(*)), '3'  FROM user_role_privs WHERE granted_role LIKE 'ROLE\_%' ESCAPE '\'
UNION ALL
SELECT 'INVALID objects',               TO_CHAR(COUNT(*)), '0'  FROM user_objects WHERE status <> 'VALID';

PROMPT
PROMPT ================== Provenance captured by the sample data ==================

SELECT 'CHANGE_CONTEXT rows'           AS check_name, TO_CHAR(COUNT(*)) AS result FROM change_context
UNION ALL
SELECT '  of which cascades',           TO_CHAR(COUNT(*)) FROM change_context WHERE is_cascade = 'Y'
UNION ALL
SELECT 'AUDIT_LOG rows',                TO_CHAR(COUNT(*)) FROM audit_log
UNION ALL
SELECT 'AUDIT_STATUS_HISTORY rows',     TO_CHAR(COUNT(*)) FROM audit_status_history
UNION ALL
SELECT 'AUDIT_LAB_RESULTS rows',        TO_CHAR(COUNT(*)) FROM audit_lab_results
UNION ALL
SELECT 'CUSTODY_LOG rows',              TO_CHAR(COUNT(*)) FROM custody_log
UNION ALL
SELECT 'AUDIT_DONOR_ELIGIBILITY rows',  TO_CHAR(COUNT(*)) FROM audit_donor_eligibility
UNION ALL
SELECT 'ALERTS rows',                   TO_CHAR(COUNT(*)) FROM alerts;

PROMPT
PROMPT Invalid objects (should be none):
COLUMN object_name FORMAT A40
SELECT object_type, object_name FROM user_objects WHERE status <> 'VALID';

PROMPT
PROMPT Bag states after the sample story:
COLUMN status FORMAT A15
SELECT status, COUNT(*) AS bags FROM blood_components GROUP BY status ORDER BY status;
