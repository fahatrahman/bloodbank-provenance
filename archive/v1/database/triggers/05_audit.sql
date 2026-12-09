/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/triggers/05_audit.sql
   Purpose : Creates the 17 generic audit triggers (TRG_AUD_<TABLE>), one
             per core table except TEMPERATURE_READINGS.
   Run as  : BLOODBANK (called by database/install.sql)

   Instead of writing 17 near-identical triggers by hand, the provenance
   package reads each table's columns from the data dictionary
   (USER_TAB_COLUMNS) and writes the trigger itself. If a column is added
   later, re-running this file updates the trigger automatically.

   Every generated trigger, on INSERT / UPDATE / DELETE:
     - builds the whole row BEFORE and AFTER the change as JSON
       (password hashes are never copied),
     - calls pkg_provenance.log_change, which stores it in AUDIT_LOG
       together with the change context (who, role, why, session, cascade).
   ====================================================================== */

PROMPT --- 05: generic audit triggers

SET SERVEROUTPUT ON
BEGIN
    pkg_provenance.generate_audit_triggers;
END;
/

-- Example of one generated trigger, for the report:
--   SELECT text FROM user_source WHERE name = 'TRG_AUD_DONORS' ORDER BY line;
