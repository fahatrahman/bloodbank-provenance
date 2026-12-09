/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/migrations/auto_crossmatch_done.sql
   Purpose : A request now becomes CROSSMATCH_DONE by itself when the last
             bag it needs passes the crossmatch (before, it stayed at
             CROSSMATCHING until the blood was issued). For a database that
             is already installed (a fresh install.sql has all of this):
               1. the SYSTEM rule CROSSMATCHING -> CROSSMATCH_DONE
               2. PKG_BANK with the automatic step
               3. requests that already have all their bags passed are
                  moved on once, recorded as an automatic step with a reason
   Run as  : BLOODBANK, from database\migrations (scripts\migrate_crossmatch_done.ps1)
   ====================================================================== */
SET DEFINE OFF SERVEROUTPUT ON
WHENEVER SQLERROR EXIT FAILURE ROLLBACK

PROMPT --- 1: rule
MERGE INTO status_rules r
USING (SELECT 'REQUEST' entity, 'CROSSMATCHING' from_status, 'CROSSMATCH_DONE' to_status, 'SYSTEM' allowed_role FROM dual) n
ON (r.entity = n.entity AND r.from_status = n.from_status AND r.to_status = n.to_status AND r.allowed_role = n.allowed_role)
WHEN NOT MATCHED THEN INSERT (entity, from_status, to_status, allowed_role, reason_required, meaning)
VALUES (n.entity, n.from_status, n.to_status, n.allowed_role, 'N', 'The last bag needed passed the crossmatch');
COMMIT;

PROMPT --- 2: PKG_BANK
WHENEVER SQLERROR CONTINUE
@@../packages/08_blood_bank_actions.sql
EXEC DBMS_UTILITY.compile_schema(USER, FALSE)
WHENEVER SQLERROR EXIT FAILURE ROLLBACK

PROMPT --- 3: requests already crossmatched in full
BEGIN
    FOR q IN (SELECT r.request_id, r.units_needed,
                     (SELECT COUNT(*) FROM v_crossmatch_now x JOIN blood_bags b ON b.bag_id = x.bag_id
                      WHERE x.request_id = r.request_id AND x.result = 'COMPATIBLE'
                        AND b.status IN ('RESERVED', 'ISSUED', 'TRANSFUSED')) AS kept
              FROM blood_requests r WHERE r.status = 'CROSSMATCHING') LOOP
        IF q.kept >= q.units_needed THEN
            pkg_provenance.set_system_context('CROSSMATCH_COMPLETE',
                q.kept || ' of ' || q.units_needed || ' bag(s) had passed the crossmatch: request ' ||
                q.request_id || ' is ready to issue (status brought up to date)');
            UPDATE blood_requests SET status = 'CROSSMATCH_DONE' WHERE request_id = q.request_id;
            pkg_provenance.end_context;
            DBMS_OUTPUT.PUT_LINE('Request ' || q.request_id || ': CROSSMATCHING -> CROSSMATCH_DONE');
        END IF;
    END LOOP;
    COMMIT;
END;
/
SELECT object_name FROM user_objects WHERE status = 'INVALID';
SELECT request_id, status FROM blood_requests WHERE status IN ('CROSSMATCHING', 'CROSSMATCH_DONE') ORDER BY 1;
EXIT
