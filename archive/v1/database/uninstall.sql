/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/uninstall.sql
   Purpose : Removes every project object from the BLOODBANK schema so
             install.sql can be run again from a clean state.
             The users themselves are kept.
   Run as  : BLOODBANK
               sqlplus bloodbank@localhost:1521/freepdb1 @uninstall.sql
   ====================================================================== */

SET SERVEROUTPUT ON
SET FEEDBACK OFF
WHENEVER SQLERROR EXIT FAILURE

DECLARE
    PROCEDURE run (p_sql VARCHAR2) IS
    BEGIN
        EXECUTE IMMEDIATE p_sql;
    EXCEPTION WHEN OTHERS THEN
        DBMS_OUTPUT.PUT_LINE('  skipped: ' || p_sql || ' (' || SQLERRM || ')');
    END;
BEGIN
    IF USER <> 'BLOODBANK' THEN
        RAISE_APPLICATION_ERROR(-20000, 'Run uninstall.sql as BLOODBANK, not ' || USER);
    END IF;

    FOR j IN (SELECT job_name FROM user_scheduler_jobs) LOOP
        DBMS_SCHEDULER.DROP_JOB(j.job_name, force => TRUE);
    END LOOP;

    FOR r IN (SELECT 'ROLE_FRONT_DESK' AS role FROM dual UNION ALL
              SELECT 'ROLE_LAB' FROM dual UNION ALL SELECT 'ROLE_ADMIN' FROM dual) LOOP
        run('DROP ROLE ' || r.role);
    END LOOP;

    FOR o IN (SELECT object_name, object_type FROM user_objects
              WHERE object_type IN ('TRIGGER', 'PACKAGE', 'PROCEDURE', 'FUNCTION', 'VIEW', 'SEQUENCE', 'TYPE')
              ORDER BY DECODE(object_type, 'TRIGGER', 1, 'VIEW', 2, 'PACKAGE', 3, 4)) LOOP
        run('DROP ' || o.object_type || ' "' || o.object_name || '"');
    END LOOP;

    FOR t IN (SELECT table_name FROM user_tables) LOOP
        run('DROP TABLE "' || t.table_name || '" CASCADE CONSTRAINTS PURGE');
    END LOOP;

    DBMS_OUTPUT.PUT_LINE('All project objects removed from schema BLOODBANK.');
END;
/
EXIT
