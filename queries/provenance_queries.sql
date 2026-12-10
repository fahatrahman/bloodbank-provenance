/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : queries/provenance_queries.sql          (DELIVERABLE 2)
   Purpose : Provenance queries: WHY a value is there, WHERE it came from
             and went, and HOW it changed. Each query is followed by its
             sample output (from the sample data in 13_sample_data.sql).
   Run as  : BLOODBANK
               cd queries
               sqlplus bloodbank@localhost:1521/freepdb1 @provenance_queries.sql
   Change the DEFINE values below to ask about other bags, people or staff.

   WHY  : Q1  why is a bag quarantined (cause chain up to the person)
          Q2  why is a donor deferred
          Q3  why was a bag given to a patient (the crossmatch behind it)
          Q4  why was a bag quarantined by a fridge, and who released it
          Q14 what exactly the lab saw when it decided (frozen inputs,
              including a corrected crossmatch kept as two revisions)
   WHERE: Q5  patient -> every bag received -> donor (trace-back)
          Q6  donor -> every bag -> where it is now (look-back)
          Q7  everything one action set off (cause tree, downwards)
          Q8  what one staff member did, and what it set off
   HOW  : Q9  the full life of one bag
          Q10 every test result changed after it was entered
          Q11 a donor record before and after (rebuilt from the audit log)
          Q12 the stock at a past moment vs now (time travel)
          Q13 is the audit trail untouched? (hash chain check)
   ====================================================================== */

SET DEFINE ON
SET VERIFY OFF
SET FEEDBACK ON
SET LINESIZE 220
SET PAGESIZE 200
SET TRIMSPOOL ON

DEFINE bag_held       = 'DN1003-PLASMA'     -- quarantined when its donation failed later
DEFINE bag_given      = 'DN1003-RBC'        -- given to Hasan Ali before the donation failed
DEFINE bag_recalled   = 'DN1003-PLATELETS'  -- sent to a ward, then recalled
DEFINE bag_fridge     = 'DN1006-RBC'        -- quarantined by a warm fridge, released by the admin
DEFINE donor_nid      = '1995345678'        -- Salma Begum (donor of DN1003)
DEFINE patient_no     = 'H-1003'            -- Hasan Ali (his donor's blood failed later)
DEFINE donation_code  = 'DN1003'
DEFINE staff_username = 'lab1'              -- Dr. Nadia Islam, lab officer
DEFINE bag_corrected  = 'DN1011-RBC'        -- crossmatch for Fatema Khatun passed, then corrected to failed

COLUMN step          FORMAT 99
COLUMN when_         FORMAT A26 HEADING 'WHEN'
COLUMN action_name   FORMAT A22 HEADING 'ACTION'
COLUMN acting_role   FORMAT A11 HEADING 'ROLE'
COLUMN who           FORMAT A16
COLUMN reason        FORMAT A60 WORD_WRAPPED
COLUMN barcode       FORMAT A17 HEADING 'BAG'
COLUMN status_now    FORMAT A11 HEADING 'NOW'
COLUMN where_now     FORMAT A34 HEADING 'WHERE NOW'
COLUMN donor         FORMAT A16
COLUMN donation      FORMAT A9
COLUMN patient       FORMAT A14
COLUMN change_       FORMAT A28 HEADING 'CHANGE'
COLUMN what          FORMAT A44 WORD_WRAPPED
COLUMN result        FORMAT A12
COLUMN tree          FORMAT A40 HEADING 'ACTION (indented = automatic)'
COLUMN test_name     FORMAT A11 HEADING 'TEST'
COLUMN eligibility   FORMAT A11
COLUMN phone         FORMAT A12
COLUMN moment        FORMAT A30
COLUMN check_        FORMAT A40 HEADING 'CHECK'
COLUMN bag_group     FORMAT A5 HEADING 'GROUP'
COLUMN patient_group FORMAT A7 HEADING 'PATIENT|GROUP'
COLUMN abo_rh_ok     FORMAT A6 HEADING 'ABO/Rh|OK'
COLUMN caused_by     FORMAT A20 HEADING 'AFTER ACTION'
COLUMN donation_now  FORMAT A12 HEADING 'DONATION NOW'

/* ----------------------------------------------------------------------
   Q1 (WHY)  Why is bag &bag_held quarantined?
   Idea      : take the change context of the bag's last state change and
               walk UP the parent links (CONNECT BY) to the person whose
               action started it. Step 1 is the automatic change, the last
               step the root cause.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q1  Why is bag &bag_held quarantined? (cause chain, effect -> root cause)

SELECT LEVEL                                              AS step,
       TO_CHAR(c.started_at, 'YYYY-MM-DD HH:MI:SS.FF3 AM') AS when_,
       c.action_name, c.acting_role,
       NVL(s.full_name, '(system)')                       AS who,
       c.reason
FROM change_context c
LEFT JOIN staff s ON s.staff_id = c.staff_id
START WITH c.context_id = (
        SELECT MAX(h.context_id) FROM status_history h JOIN blood_bags b ON b.bag_id = h.entity_id
        WHERE h.entity = 'BAG' AND b.barcode = '&bag_held')
CONNECT BY c.context_id = PRIOR c.parent_context_id
ORDER BY step;
/* SAMPLE OUTPUT (Q1):
   STEP WHEN			ACTION		       ROLE	   WHO		    REASON
   ---- -------------------------- ---------------------- ----------- ---------------- ------------------------------------------------------------
      1 2026-12-10 07:28:15.335 AM DONATION_FAILED        SYSTEM	   Dr. Nadia Islam  Donation DN1003 failed after it had passed
      2 2026-12-10 07:28:15.332 AM FAIL_DONATION	       LAB_OFFICER Dr. Nadia Islam  Donor called back: diagnosed with hepatitis B one week after
   										    donating
   2 rows selected.
*/

/* ----------------------------------------------------------------------
   Q2 (WHY)  Why is donor &donor_nid deferred?
   Idea      : the generic audit trigger stored the DONORS row before and
               after; JSON_VALUE reads the eligibility out of both. The
               context tells which action changed it and why.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q2  Why is donor &donor_nid deferred?

SELECT TO_CHAR(a.changed_at, 'YYYY-MM-DD HH:MI:SS.FF3 AM')                 AS when_,
       JSON_VALUE(a.old_data, '$.ELIGIBILITY') || ' -> ' ||
       JSON_VALUE(a.new_data, '$.ELIGIBILITY')                            AS change_,
       c.action_name, NVL(s.full_name, '(system)') AS who,
       NVL(c.reason, p.reason)                                            AS reason
FROM audit_log a
JOIN change_context c      ON c.context_id = a.context_id
LEFT JOIN change_context p ON p.context_id = c.parent_context_id
LEFT JOIN staff s          ON s.staff_id = c.staff_id
WHERE a.table_name = 'DONORS'
  AND a.row_pk = (SELECT TO_CHAR(donor_id) FROM donors WHERE national_id = '&donor_nid')
  AND JSON_VALUE(a.old_data, '$.ELIGIBILITY') <> JSON_VALUE(a.new_data, '$.ELIGIBILITY');
/* SAMPLE OUTPUT (Q2):
   WHEN			   CHANGE			ACTION		       WHO		REASON
   -------------------------- ---------------------------- ---------------------- ---------------- ------------------------------------------------------------
   2026-12-10 07:28:15.353 AM ELIGIBLE -> DEFERRED 	DONATION_FAILED        Dr. Nadia Islam	Donation DN1003 failed after it had passed
   1 row selected.
*/

/* ----------------------------------------------------------------------
   Q3 (WHY)  Why was bag &bag_given given to its patient?
   Idea      : the justification at the time: the request, the patient's
               group, the crossmatch (who, result) and the ABO/Rh rule.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q3  Why was bag &bag_given given to its patient? (the crossmatch behind it)

SELECT b.barcode, b.blood_group AS bag_group, p.full_name AS patient, p.blood_group AS patient_group,
       'Request ' || r.request_id || ', ' || r.doctor_name             AS what,
       x.result, xs.full_name AS who,
       pkg_bank.compatible(b.component, b.blood_group, p.blood_group) AS abo_rh_ok,
       TO_CHAR(t.given_at, 'YYYY-MM-DD HH:MI AM')                       AS when_
FROM blood_bags b
JOIN transfusions t    ON t.bag_id = b.bag_id
JOIN blood_requests r  ON r.request_id = t.request_id
JOIN patients p        ON p.patient_id = r.patient_id
JOIN crossmatches x    ON x.request_id = r.request_id AND x.bag_id = b.bag_id
JOIN staff xs          ON xs.staff_id = x.done_by
WHERE b.barcode = '&bag_given';
/* SAMPLE OUTPUT (Q3):
   				       PATIENT										  ABO/Rh
   BAG		  GROUP PATIENT        GROUP   WHAT					    RESULT	 WHO		  OK	 WHEN
   ----------------- ----- -------------- ------- -------------------------------------------- ------------ ---------------- ------ --------------------------
   DN1003-RBC	  B+	Hasan Ali      B+      Request 2, Dr. Haque			    COMPATIBLE	 Dr. Nadia Islam  Y	 2026-12-10 07:28 AM
   1 row selected.
*/

/* ----------------------------------------------------------------------
   Q4 (WHY)  Why was bag &bag_fridge quarantined, and who let it back?
   Idea      : every state change of the bag with its context, plus the
               parent action for the automatic ones (the temperature entry).
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q4  Why was bag &bag_fridge quarantined, and who released it?

SELECT TO_CHAR(h.changed_at, 'YYYY-MM-DD HH:MI:SS.FF3 AM') AS when_,
       NVL(h.from_status, 'new') || ' -> ' || h.to_status  AS change_,
       c.action_name,
       DECODE(c.is_automatic, 'Y', 'automatic', c.acting_role) AS acting_role,
       p.action_name                                      AS caused_by,
       NVL(s.full_name, '(system)')                       AS who,
       c.reason
FROM status_history h
JOIN blood_bags b          ON b.bag_id = h.entity_id
JOIN change_context c      ON c.context_id = h.context_id
LEFT JOIN change_context p ON p.context_id = c.parent_context_id
LEFT JOIN staff s          ON s.staff_id = c.staff_id
WHERE h.entity = 'BAG' AND b.barcode = '&bag_fridge'
  AND h.to_status IN ('QUARANTINED', 'IN_STOCK', 'RESERVED')
ORDER BY h.history_id;
/* SAMPLE OUTPUT (Q4):
   WHEN			   CHANGE			ACTION		       ROLE	   AFTER ACTION 	WHO		 REASON
   -------------------------- ---------------------------- ---------------------- ----------- -------------------- ---------------- ------------------------------------------------------------
   2026-12-10 07:28:15.214 AM IN_TESTING -> IN_STOCK	BAGS_TO_STOCK	       automatic   SCREENING_DECISION	Tariq Mahmud	 Donation DN1006 passed screening
   2026-12-10 07:28:15.363 AM IN_STOCK -> QUARANTINED	FRIDGE_FAULT	       automatic   RECORD_TEMPERATURE	Dr. Nadia Islam  FR-02 read 9 C (safe 2 to 6 C)
   2026-12-10 07:28:15.371 AM QUARANTINED -> IN_STOCK	RELEASE_BAG	       ADMIN				Farhana Akter	 Out of range under 30 minutes; bag checked and safe
   2026-12-10 07:28:15.407 AM IN_STOCK -> RESERVED 	BAG_RESERVED	       automatic   CROSSMATCH_BAG	Tariq Mahmud	 Kept for Fatema Khatun (H-1002, request 5)
   4 rows selected.
*/

/* ----------------------------------------------------------------------
   Q5 (WHERE)  Patient &patient_no: every bag received and where it came from
   Idea        : trace-back patient -> transfusion -> bag -> donation -> donor,
                 with the donation's status today (a later failure shows up).
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q5  Patient &patient_no: every bag received, its donor and the donation today

SELECT b.barcode, TO_CHAR(t.given_at, 'YYYY-MM-DD HH:MI AM') AS when_,
       dn.donation_code AS donation, d.full_name AS donor, dn.status AS donation_now, d.eligibility
FROM patients p
JOIN blood_requests r ON r.patient_id = p.patient_id
JOIN transfusions t   ON t.request_id = r.request_id
JOIN blood_bags b     ON b.bag_id = t.bag_id
JOIN donations dn     ON dn.donation_id = b.donation_id
JOIN donors d         ON d.donor_id = dn.donor_id
WHERE p.hospital_no = '&patient_no'
ORDER BY t.given_at;
/* SAMPLE OUTPUT (Q5):
   BAG		  WHEN			     DONATION  DONOR		DONATION NOW ELIGIBILITY
   ----------------- -------------------------- --------- ---------------- ------------ -----------
   DN1003-RBC	  2026-12-10 07:28 AM	     DN1003    Salma Begum	FAILED	     DEFERRED
   1 row selected.
*/

/* ----------------------------------------------------------------------
   Q6 (WHERE)  Donor &donor_nid: every bag made from their blood and where
               it is now (look-back), using the V_BAG_FATE view.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q6  Donor &donor_nid: where did their blood go?

SELECT v.donation_code AS donation, v.barcode, v.status AS status_now,
       CASE v.status
         WHEN 'TRANSFUSED' THEN 'given to ' || v.patient_name || ' (' || v.hospital_no || ')'
         WHEN 'IN_STOCK'   THEN 'in fridge ' || v.unit_code
         WHEN 'RESERVED'   THEN 'kept for a patient in ' || v.unit_code
         WHEN 'ISSUED'     THEN 'on a ward'
         WHEN 'RECALLED'   THEN 'recalled from a ward'
         ELSE LOWER(v.status) || NVL2(v.unit_code, ' in ' || v.unit_code, '')
       END AS where_now
FROM v_bag_fate v
JOIN donors d ON d.donor_id = v.donor_id
WHERE d.national_id = '&donor_nid'
ORDER BY v.bag_id;
/* SAMPLE OUTPUT (Q6):
   DONATION  BAG		    NOW 	WHERE NOW
   --------- ----------------- ----------- ----------------------------------
   DN1003	  DN1003-RBC	    TRANSFUSED	given to Hasan Ali (H-1003)
   DN1003	  DN1003-PLASMA     QUARANTINED quarantined in FZ-01
   DN1003	  DN1003-PLATELETS  RECALLED	recalled from a ward
   3 rows selected.
*/

/* ----------------------------------------------------------------------
   Q7 (WHERE)  Everything the action "fail &donation_code" set off
   Idea        : walk DOWN from the person's action through its automatic
               follow-ups (CONNECT BY PRIOR context_id = parent_context_id)
               and count the rows, state changes and alerts of each.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q7  Everything the action that failed &donation_code set off (cause tree)

SELECT LPAD(' ', 4 * (LEVEL - 1)) || c.action_name                AS tree,
       NVL(s.full_name, '(system)')                              AS who,
       (SELECT COUNT(*) FROM audit_log a WHERE a.context_id = c.context_id)        AS rows_changed,
       (SELECT LISTAGG(b.barcode || ':' || h.to_status, ', ') WITHIN GROUP (ORDER BY h.history_id)
          FROM status_history h LEFT JOIN blood_bags b ON h.entity = 'BAG' AND b.bag_id = h.entity_id
         WHERE h.context_id = c.context_id AND h.entity = 'BAG')                   AS what,
       (SELECT COUNT(*) FROM alerts al WHERE al.context_id = c.context_id)          AS alerts
FROM change_context c
LEFT JOIN staff s ON s.staff_id = c.staff_id
START WITH c.context_id = (
        SELECT MIN(h.context_id) FROM status_history h JOIN donations dn ON dn.donation_id = h.entity_id
        WHERE h.entity = 'DONATION' AND dn.donation_code = '&donation_code' AND h.to_status = 'FAILED')
CONNECT BY PRIOR c.context_id = c.parent_context_id
ORDER SIBLINGS BY c.context_id;
/* SAMPLE OUTPUT (Q7):
   ACTION (indented = automatic)		 WHO		  ROWS_CHANGED WHAT						ALERTS
   ---------------------------------------- ---------------- ------------ -------------------------------------------- ----------
   FAIL_DONATION				 Dr. Nadia Islam	     1							     0
       DONATION_FAILED			 Dr. Nadia Islam	     3 DN1003-PLASMA:QUARANTINED,			     2
   								       DN1003-PLATELETS:RECALLED
   	REQUEST_REOPENED		 Dr. Nadia Islam	     1							     2
   3 rows selected.
*/

/* ----------------------------------------------------------------------
   Q8 (WHERE)  What &staff_username did: actions by type, the rows they
               changed themselves and what the database did automatically
               as a result.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q8  What &staff_username did, and what it set off

SELECT c.action_name, COUNT(*) AS times,
       SUM((SELECT COUNT(*) FROM audit_log a WHERE a.context_id = c.context_id)) AS rows_changed,
       SUM((SELECT COUNT(*) FROM change_context k START WITH k.parent_context_id = c.context_id
              CONNECT BY PRIOR k.context_id = k.parent_context_id))            AS automatic_follow_ups
FROM change_context c
JOIN staff s ON s.staff_id = c.staff_id
WHERE s.username = '&staff_username' AND c.is_automatic = 'N'
GROUP BY c.action_name
ORDER BY times DESC, c.action_name;
/* SAMPLE OUTPUT (Q8):
   ACTION			    TIMES ROWS_CHANGED AUTOMATIC_FOLLOW_UPS
   ---------------------- ---------- ------------ --------------------
   START_TESTING		       54	    54			  0
   COLLECT_BLOOD		       36	   140			  0
   RECORD_TESTS		       32	    32			 64
   CROSSMATCH_BAG			8	     8			 13
   MARK_SAMPLE_COLLECTED		8	     8			  0
   START_CROSSMATCH		6	     6			  0
   FINISH_CROSSMATCH		4	     0			  0
   ISSUE_BLOOD			4	     8			  0
   QUARANTINE_BAG			3	     3			  1
   RECORD_TEMPERATURE		2	     2			  1
   ACKNOWLEDGE_ALERT		1	     0			  0
   CORRECT_CROSSMATCH		1	     1			  1
   FAIL_DONATION			1	     1			  2
   GIVE_BLOOD			1	     5			  2
   MARK_NO_MATCH			1	     1			  1
   MOVE_BAG			1	     1			  0
   16 rows selected.
*/

/* ----------------------------------------------------------------------
   Q9 (HOW)  The full life of bag &bag_recalled
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q9  The full life of bag &bag_recalled

SELECT TO_CHAR(v.changed_at, 'YYYY-MM-DD HH:MI:SS.FF3 AM') AS when_,
       NVL(v.from_status, 'new') || ' -> ' || v.to_status  AS change_,
       v.action_name, DECODE(v.is_automatic, 'Y', 'automatic', v.acting_role) AS acting_role,
       v.who, v.reason
FROM v_status_trail v
JOIN blood_bags b ON b.bag_id = v.entity_id
WHERE v.entity = 'BAG' AND b.barcode = '&bag_recalled'
ORDER BY v.history_id;
/* SAMPLE OUTPUT (Q9):
   WHEN			   CHANGE			ACTION		       ROLE	   WHO		    REASON
   -------------------------- ---------------------------- ---------------------- ----------- ---------------- ------------------------------------------------------------
   2026-12-10 07:28:15.204 AM new -> IN_TESTING		COLLECT_BLOOD	       LAB_OFFICER Tariq Mahmud
   2026-12-10 07:28:15.206 AM IN_TESTING -> IN_STOCK	BAGS_TO_STOCK	       automatic   Tariq Mahmud     Donation DN1003 passed screening
   2026-12-10 07:28:15.326 AM IN_STOCK -> RESERVED 	BAG_RESERVED	       automatic   Dr. Nadia Islam  Kept for Shirin Akter (H-1004, request 3)
   2026-12-10 07:28:15.327 AM RESERVED -> ISSUED		ISSUE_BLOOD	       LAB_OFFICER Dr. Nadia Islam
   2026-12-10 07:28:15.343 AM ISSUED -> RECALLED		DONATION_FAILED        automatic   Dr. Nadia Islam  Donation DN1003 failed after it had passed
   5 rows selected.
*/

/* ----------------------------------------------------------------------
   Q10 (HOW)  Every test result changed after it was first entered
   Idea       : TEST_RESULT_AUDIT keeps one row per result entered or
                changed; old_result NOT NULL = a correction. The reason is
                compulsory for a correction (PKG_BANK.record_tests).
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q10 Test results changed after they were entered

SELECT TO_CHAR(t.changed_at, 'YYYY-MM-DD HH:MI:SS AM') AS when_, t.donation_code AS donation,
       t.test_name, t.old_result || ' -> ' || t.new_result AS change_, t.who, t.reason,
       (SELECT status FROM donations WHERE donation_id = t.donation_id) AS status_now
FROM v_test_changes t
WHERE t.kind = 'CHANGED'
ORDER BY t.test_audit_id;
/* SAMPLE OUTPUT (Q10):
   WHEN			   DONATION  TEST	 CHANGE 		      WHO	       REASON							    NOW
   -------------------------- --------- ----------- ---------------------------- ---------------- ------------------------------------------------------------ -----------
   2026-12-10 07:28:15 AM	   DN1004    MALARIA	 NEGATIVE -> POSITIVE	      Tariq Mahmud     Re-test of the kept sample found malaria 		    FAILED
   1 row selected.
*/

/* ----------------------------------------------------------------------
   Q11 (HOW)  Donor &donor_nid as stored at three moments, rebuilt from the
              audit log by pkg_provenance.reconstruct_as_of (time travel
              for one row): when registered, before the failure, now.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q11 Donor &donor_nid at three moments (rebuilt from the audit log)

WITH d AS (SELECT donor_id FROM donors WHERE national_id = '&donor_nid'),
     m AS (SELECT 'right after registering' AS moment,
                  (SELECT MIN(a.changed_at) FROM audit_log a, d WHERE a.table_name = 'DONORS' AND a.row_pk = TO_CHAR(d.donor_id)) AS t,
                  1 AS ord FROM dual
           UNION ALL
           SELECT 'just before the failure',
                  (SELECT MAX(a.changed_at) FROM audit_log a, d WHERE a.table_name = 'DONORS' AND a.row_pk = TO_CHAR(d.donor_id))
                    - INTERVAL '0.000001' SECOND, 2 FROM dual
           UNION ALL
           SELECT 'now', SYSTIMESTAMP, 3 FROM dual)
SELECT m.moment,
       JSON_VALUE(x.j, '$.FULL_NAME')   AS donor,
       JSON_VALUE(x.j, '$.PHONE')       AS phone,
       JSON_VALUE(x.j, '$.ELIGIBILITY') AS eligibility
FROM m, d,
     LATERAL (SELECT pkg_provenance.reconstruct_as_of('DONORS', TO_CHAR(d.donor_id), m.t) AS j FROM dual) x
ORDER BY m.ord;
/* SAMPLE OUTPUT (Q11):
   MOMENT			       DONOR		PHONE	     ELIGIBILITY
   ------------------------------ ---------------- ------------ -----------
   right after registering        Salma Begum	01711000003  ELIGIBLE
   just before the failure        Salma Begum	01811000003  ELIGIBLE
   now			       Salma Begum	01811000003  DEFERRED
   3 rows selected.
*/

/* ----------------------------------------------------------------------
   Q12 (HOW)  The stock just before &donation_code failed, and now
   Idea       : for every bag, its last STATUS_HISTORY row at or before
              the moment gives its state then (time travel over states).
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q12 Bags usable just before &donation_code failed, and their state now

WITH t0 AS (SELECT MIN(h.changed_at) - INTERVAL '0.000001' SECOND AS at_
            FROM status_history h JOIN donations dn ON dn.donation_id = h.entity_id
            WHERE h.entity = 'DONATION' AND dn.donation_code = '&donation_code' AND h.to_status = 'FAILED'),
     then_ AS (SELECT h.entity_id AS bag_id,
                      MAX(h.to_status) KEEP (DENSE_RANK LAST ORDER BY h.history_id) AS status_then
               FROM status_history h, t0
               WHERE h.entity = 'BAG' AND h.changed_at <= t0.at_
               GROUP BY h.entity_id)
SELECT b.barcode, t.status_then, b.status AS status_now,
       CASE WHEN t.status_then <> b.status THEN 'changed' END AS result
FROM then_ t JOIN blood_bags b ON b.bag_id = t.bag_id
WHERE t.status_then IN ('IN_STOCK', 'RESERVED', 'ISSUED')
ORDER BY b.barcode;
/* SAMPLE OUTPUT (Q12):
   BAG		  STATUS_THEN	   NOW	       RESULT
   ----------------- ---------------- ----------- ------------
   DN1001-PLASMA	  IN_STOCK	   IN_STOCK
   DN1003-PLASMA	  IN_STOCK	   QUARANTINED changed
   DN1003-PLATELETS  ISSUED	   RECALLED    changed
   DN1004-PLASMA	  IN_STOCK	   QUARANTINED changed
   DN1004-RBC	  IN_STOCK	   QUARANTINED changed
   DN1005-PLASMA	  IN_STOCK	   IN_STOCK
   DN1006-PLASMA	  IN_STOCK	   IN_STOCK
   DN1006-RBC	  IN_STOCK	   RESERVED    changed
   8 rows selected.
*/

/* ----------------------------------------------------------------------
   Q13 (HOW)  Is the audit trail untouched?
   Idea       : every AUDIT_LOG row stores SHA-256(previous hash + its own
              content). verify_audit_chain recomputes the chain and returns
              the first broken row (0 = intact). The append-only triggers
              (TRG_LOCK_*) refuse UPDATE and DELETE on the provenance tables.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q13 Is the audit trail untouched? (hash chain)

SELECT 'audit rows'                    AS check_, TO_CHAR(COUNT(*)) AS result FROM audit_log
UNION ALL
SELECT 'first broken row (0 = none)',  TO_CHAR(pkg_provenance.verify_audit_chain) FROM dual
UNION ALL
SELECT 'append-only lock triggers',    TO_CHAR(COUNT(*)) FROM user_triggers WHERE trigger_name LIKE 'TRG\_LOCK\_%' ESCAPE '\';
/* SAMPLE OUTPUT (Q13):
   CHECK					 RESULT
   ---------------------------------------- ------------
   audit rows				 918
   first broken row (0 = none)		 0
   append-only lock triggers		 6
   3 rows selected.
*/

/* ----------------------------------------------------------------------
   Q14 (WHY)  What exactly did the lab see when it decided about bag
              &bag_corrected?
   Idea      : at each decision the database froze its inputs in
              DECISION_INPUTS (triggers TRG_DECISION_*). A wrong crossmatch is
              not overwritten: the correction is revision 2, pointing at
              revision 1, and both keep the facts they were decided on.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q14 What did the lab see when it decided about bag &bag_corrected? (frozen inputs)

COLUMN decision   FORMAT A10
COLUMN outcome    FORMAT A12
COLUMN rev        FORMAT 99  HEADING 'REV'
COLUMN saw        FORMAT A62 WORD_WRAPPED HEADING 'WHAT IT WAS DECIDED ON (frozen then)'
SELECT TO_CHAR(i.captured_at, 'DD Mon HH:MI AM')                 AS when_,
       i.decision, i.outcome, i.revision_no AS rev,
       NVL(s.full_name, 'System')                                AS who,
       CASE i.decision
         WHEN 'SCREENING' THEN
           'tests HIV ' || JSON_VALUE(i.inputs, '$.tests.HIV') || ', HBV ' || JSON_VALUE(i.inputs, '$.tests.HBV') ||
           ', HCV ' || JSON_VALUE(i.inputs, '$.tests.HCV') || ', Syph ' || JSON_VALUE(i.inputs, '$.tests.Syphilis') ||
           ', Mal ' || JSON_VALUE(i.inputs, '$.tests.Malaria') || '; group ' || JSON_VALUE(i.inputs, '$.tests.Group') ||
           '; Hb ' || JSON_VALUE(i.inputs, '$.health_check.hemoglobin')
         ELSE
           'bag ' || JSON_VALUE(i.inputs, '$.bag_group') || ' ' || JSON_VALUE(i.inputs, '$.bag_status') ||
           ' (use by ' || JSON_VALUE(i.inputs, '$.use_by') || ') for ' || JSON_VALUE(i.inputs, '$.patient') ||
           ' ' || JSON_VALUE(i.inputs, '$.patient_group') || '; donation ' || JSON_VALUE(i.inputs, '$.donation_status') ||
           CASE WHEN JSON_VALUE(i.inputs, '$.replaces_result') IS NOT NULL
                THEN '; REPLACES ' || JSON_VALUE(i.inputs, '$.replaces_result') END
       END                                                        AS saw,
       NVL(JSON_VALUE(i.inputs, '$.correction_reason'), cc.reason) AS reason
FROM decision_inputs i
JOIN change_context cc ON cc.context_id = i.context_id
LEFT JOIN change_context pc ON pc.context_id = cc.parent_context_id
LEFT JOIN staff s ON s.staff_id = NVL(cc.staff_id, pc.staff_id)
WHERE i.bag_id = (SELECT bag_id FROM blood_bags WHERE barcode = '&bag_corrected')
   OR i.donation_id = (SELECT donation_id FROM blood_bags WHERE barcode = '&bag_corrected') AND i.decision = 'SCREENING'
ORDER BY i.input_id;
/* SAMPLE OUTPUT (Q14):
   WHEN			   DECISION   OUTCOME	   REV WHO		WHAT IT WAS DECIDED ON (frozen then)			       REASON
   -------------------------- ---------- ------------ --- ---------------- -------------------------------------------------------------- ------------------------------------------------------------
   10 Dec 07:28 AM 	   SCREENING  PASSED	     1 Tariq Mahmud	tests HIV NEGATIVE, HBV NEGATIVE, HCV NEGATIVE, Syph NEGATIVE, All tests negative on DN1011
   									Mal NEGATIVE; group A+; Hb 13.8
   10 Dec 07:28 AM 	   CROSSMATCH COMPATIBLE     1 Tariq Mahmud	bag A+ IN_STOCK (use by 21 Jan 2027 07:28 AM) for Fatema
   									Khatun A+; donation PASSED
   10 Dec 07:28 AM 	   CROSSMATCH INCOMPATIBLE   2 Dr. Nadia Islam	bag A+ RESERVED (use by 21 Jan 2027 07:28 AM) for Fatema       Repeat crossmatch showed agglutination: antibody found in
   									Khatun A+; donation PASSED; REPLACES COMPATIBLE 	       the patient's sample
   3 rows selected.
*/

