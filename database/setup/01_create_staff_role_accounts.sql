/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/setup/01_create_staff_role_accounts.sql
   Purpose : One database account per kind of staff, so the DATABASE (not
             only the app) stops a front-desk session from running a lab or
             admin action:
               BB_DESK  -> ROLE_FRONT_DESK -> EXECUTE on PKG_DESK only
               BB_LAB   -> ROLE_LAB        -> EXECUTE on PKG_LAB only
               BB_ADMIN -> ROLE_ADMIN      -> PKG_ADMIN (+ the other two)
             (the roles and grants themselves are made by BLOODBANK in
             security/12_views_roles_permissions.sql).
             The three accounts have NO password (schema-only accounts):
             nobody can sign in to them directly. Only BB_APP may open a
             session as one of them (proxy authentication):
               connect as  bb_app[bb_desk]  with BB_APP's password.
   Run as  : SYSDBA or SYSTEM, once (00_create_database_accounts.sql runs it too).
             Re-running is safe.
   ====================================================================== */

SET VERIFY OFF
SET SERVEROUTPUT ON
WHENEVER SQLERROR CONTINUE
ALTER SESSION SET CONTAINER = FREEPDB1;
WHENEVER SQLERROR EXIT FAILURE

DECLARE
    PROCEDURE make (p_user VARCHAR2) IS
        v_count NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v_count FROM dba_users WHERE username = p_user;
        IF v_count = 0 THEN
            EXECUTE IMMEDIATE 'CREATE USER ' || p_user || ' NO AUTHENTICATION';
            DBMS_OUTPUT.PUT_LINE('Created ' || p_user || ' (no password: proxy only)');
        ELSE
            DBMS_OUTPUT.PUT_LINE(p_user || ' already exists');
        END IF;
        EXECUTE IMMEDIATE 'GRANT CREATE SESSION TO ' || p_user;
        EXECUTE IMMEDIATE 'ALTER USER ' || p_user || ' GRANT CONNECT THROUGH bb_app';
    END;
BEGIN
    make('BB_DESK');
    make('BB_LAB');
    make('BB_ADMIN');
END;
/
PROMPT Role accounts ready. (Re)run database/install.sql as BLOODBANK to grant their roles.
