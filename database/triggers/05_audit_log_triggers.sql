/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/triggers/05_audit_log_triggers.sql
   Purpose : Generates the 10 audit triggers TRG_AUD_<table> (one per
             business table) from the data dictionary. Each stores the whole
             row before and after every insert, update and delete in
             AUDIT_LOG, stamped with the action (CHANGE_CONTEXT) and chained
             by hash.
   Run as  : BLOODBANK (called by database/install.sql)
   ====================================================================== */

PROMPT --- 05: generated audit triggers

BEGIN
    pkg_provenance.generate_audit_triggers;
END;
/
