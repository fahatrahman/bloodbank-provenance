/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/00_create_database_accounts.sql
   Purpose : One-time setup. Creates the database accounts the project uses.
   Run as  : SYSDBA or SYSTEM (run ONCE, before install.sql)
               sqlplus / as sysdba @database/00_create_database_accounts.sql
   Creates :
     - BLOODBANK : schema owner (every table, trigger and package lives here)
     - BB_APP    : account used by the web app. It gets EXECUTE on the
                   packages only (granted in 12_views_roles_permissions.sql), never direct
                   INSERT/UPDATE/DELETE, so every change goes through the
                   audited procedures. It signs staff in; for every action
                   it then opens a session AS the staff member's role account:
     - BB_DESK, BB_LAB, BB_ADMIN : one account per role, no password,
                   reachable only through BB_APP (01_create_staff_role_accounts.sql)
   Notes   : Passwords are typed at the prompt (hidden), never stored here.
             Re-running is safe: existing users just get the new password.
   ====================================================================== */

SET VERIFY OFF
SET FEEDBACK ON
-- 1. Make sure we are inside the pluggable database FREEPDB1.
--    (Connected as SYSDBA we start in the root container CDB$ROOT;
--    connected to freepdb1 directly we are already there.)
WHENEVER SQLERROR CONTINUE
ALTER SESSION SET CONTAINER = FREEPDB1;
WHENEVER SQLERROR EXIT FAILURE
BEGIN
    IF SYS_CONTEXT('USERENV', 'CON_NAME') <> 'FREEPDB1' THEN
        RAISE_APPLICATION_ERROR(-20000, 'Not connected to FREEPDB1 (current container: ' ||
                                        SYS_CONTEXT('USERENV', 'CON_NAME') || ')');
    END IF;
END;
/

-- 2. Ask for the two passwords (input is hidden).
ACCEPT bb_pwd  CHAR PROMPT 'Choose a password for BLOODBANK (schema owner): ' HIDE
ACCEPT app_pwd CHAR PROMPT 'Choose a password for BB_APP (web app account): ' HIDE

-- 3. Create the users, or reset their passwords if they already exist.
DECLARE
    PROCEDURE create_or_reset(p_user VARCHAR2, p_pwd VARCHAR2) IS
        v_count NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v_count FROM dba_users WHERE username = p_user;
        IF v_count = 0 THEN
            EXECUTE IMMEDIATE 'CREATE USER ' || p_user || ' IDENTIFIED BY "' || p_pwd ||
                              '" DEFAULT TABLESPACE users QUOTA UNLIMITED ON users';
            DBMS_OUTPUT.PUT_LINE('Created user ' || p_user);
        ELSE
            EXECUTE IMMEDIATE 'ALTER USER ' || p_user || ' IDENTIFIED BY "' || p_pwd || '" ACCOUNT UNLOCK';
            DBMS_OUTPUT.PUT_LINE('User ' || p_user || ' already existed: password reset');
        END IF;
    END;
BEGIN
    create_or_reset('BLOODBANK', '&bb_pwd');
    create_or_reset('BB_APP',    '&app_pwd');
END;
/

-- 4. Privileges for the schema owner.
--    Granted directly (not through a role) because PL/SQL and
--    EXECUTE IMMEDIATE ignore privileges that come from roles.
GRANT CREATE SESSION, CREATE TABLE, CREATE VIEW, CREATE SEQUENCE,
      CREATE PROCEDURE, CREATE TRIGGER, CREATE TYPE, CREATE JOB,
      CREATE SYNONYM
   TO bloodbank;
-- for ROLE_FRONT_DESK / ROLE_LAB / ROLE_ADMIN (12_views_roles_permissions.sql)
GRANT CREATE ROLE TO bloodbank;

-- 5. The web app account may only log in. Everything else is granted
--    by BLOODBANK in 12_views_roles_permissions.sql.
GRANT CREATE SESSION TO bb_app;

UNDEFINE bb_pwd
UNDEFINE app_pwd

-- 6. One account per role (no password; BB_APP connects through them).
@@01_create_staff_role_accounts.sql

PROMPT
PROMPT Users ready. Next: connect as BLOODBANK and run database/install.sql
EXIT
