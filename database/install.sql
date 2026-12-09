/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/install.sql
   Purpose : MASTER SCRIPT. Running this one file builds the whole
             database: tables, reference data, provenance engine, triggers,
             procedures and sample data, then verifies the result.
   Run as  : BLOODBANK, from inside the database folder:
               cd database
               sqlplus bloodbank@localhost:1521/freepdb1 @install.sql
   Before  : database/setup/00_create_database_accounts.sql (once, as SYSDBA/SYSTEM)
   Re-run  : run uninstall.sql first (or scripts/reset_db.ps1)
   Output  : install.log in the database folder
   ====================================================================== */

SET ECHO OFF
SET FEEDBACK ON
SET SERVEROUTPUT ON SIZE UNLIMITED
SET DEFINE OFF
SET LINESIZE 200
SET PAGESIZE 100
WHENEVER SQLERROR EXIT FAILURE ROLLBACK

SPOOL install.log

PROMPT ================================================================
PROMPT  Blood Bank Provenance System - installing into schema BLOODBANK
PROMPT ================================================================

-- 1. Tables (18): 12 business (incl. CHARGE_RATES, PAYMENTS), then 6 provenance
@@schema/01_blood_bank_tables.sql
@@schema/02_provenance_history_tables.sql

-- 2. Reference data (before the audit triggers exist = baseline)
@@seed/03_status_rules_staff_fridges.sql

-- 3. Provenance engine and the 28 triggers
@@packages/04_provenance_recorder.sql
@@triggers/05_audit_log_triggers.sql
@@triggers/06_status_test_lock_triggers.sql
@@triggers/07_cascade_followup_triggers.sql

-- 4. Every action staff can take
@@packages/08_blood_bank_actions.sql
@@packages/09_staff_role_actions.sql

-- 5. Jobs, views and security
@@jobs/11_expire_bags_job.sql
@@security/12_views_roles_permissions.sql

-- 6. Sample data (through the procedures, so it has real provenance):
--    13 the demo stories, 14 enough records for every page and a full stock
@@seed/13_sample_data.sql
@@seed/14_more_sample_data.sql

-- 7. Check the result
@@../tests/database/verify_install.sql

SPOOL OFF
EXIT
