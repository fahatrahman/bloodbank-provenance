/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/install.sql
   Purpose : MASTER SCRIPT. Running this one file builds the whole
             database: tables, reference data, provenance engine, triggers,
             procedures and sample data, then verifies the result.
   Run as  : BLOODBANK, from inside the database folder:
               cd database
               sqlplus bloodbank@localhost:1521/freepdb1 @install.sql
   Before  : database/setup/00_create_users.sql (once, as SYSDBA/SYSTEM)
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

-- 1. Tables (26), in foreign-key order
@@schema/01a_staff_facilities.sql
@@schema/01b_reference.sql
@@schema/01c_donors_donations.sql
@@schema/01d_components.sql
@@schema/01e_patients_transfusion.sql
@@schema/02a_provenance_core.sql
@@schema/02b_provenance_detail.sql

-- 2. Reference data (before the audit triggers exist = baseline)
@@seed/03_reference_data.sql

-- 3. Provenance engine and triggers
@@packages/04_pkg_provenance.sql
@@triggers/05_audit.sql
@@triggers/06_provenance.sql
@@triggers/07_cascade.sql
@@triggers/08_integrity.sql

-- 4. Business procedures
@@packages/09_pkg_blood_ops.sql
@@packages/09b_pkg_admin.sql
@@packages/10_pkg_trace.sql

-- 5. Jobs and security
@@jobs/11_jobs.sql
@@security/12_roles_grants.sql

-- 6. Sample data (through the procedures, so it has real provenance)
@@seed/13_sample_data.sql

-- 7. Check the result
@@../tests/database/verify_install.sql

SPOOL OFF
EXIT
