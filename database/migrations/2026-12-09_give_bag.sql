/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/migrations/2026-12-09_give_bag.sql
   Purpose : Each bag of a request is issued on its own (PKG_BANK.GIVE_BAG):
             a request is completed only when every bag asked for was given,
             and a request with a bag already given can no longer be
             cancelled. No data changes; a fresh install.sql has all of this.
   Run as  : BLOODBANK, from database\migrations (scripts\migrate_give_bag.ps1)
   ====================================================================== */
SET DEFINE OFF SERVEROUTPUT ON
@@../triggers/07_cascade.sql
@@../packages/08_pkg_bank.sql
@@../packages/09_role_packages.sql
@@../security/12_roles_grants.sql
EXEC DBMS_UTILITY.compile_schema(USER, FALSE)
SELECT object_type, object_name FROM user_objects WHERE status = 'INVALID';
EXIT
