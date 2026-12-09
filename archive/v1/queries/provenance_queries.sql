/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : queries/provenance_queries.sql          (DELIVERABLE 2)
   Purpose : Provenance queries: WHY a value is there, WHERE it came from,
             and HOW it changed. Each query is followed by its sample
             output (from the sample data in seed/13_sample_data.sql).
   Run as  : BLOODBANK
               sqlplus bloodbank@localhost:1521/freepdb1 @queries/provenance_queries.sql
   Change the DEFINE values below to ask about other bags, patients,
   donors or staff.

   WHY  : Q1  why was a bag discarded (cause chain)
          Q2  why is a donor deferred (chain through a reaction trace-back)
          Q3  why was a bag given to a patient (justification at approval time)
          Q4  why were bags taken out of use after a fridge excursion
   WHERE: Q5  trace-back patient -> donors
          Q6  look-back donor -> every bag -> where now
          Q7  lineage of a pooled bag and a split bag (PKG_TRACE)
          Q8  what a staff member changed, including cascades
   HOW  : Q9  full life of one bag
          Q10 a record rebuilt before and after an admin correction / delete
          Q11 the whole stock at a past moment vs now (time travel)
          Q12 every correction, reversal, override and emergency decision
   ====================================================================== */

SET DEFINE ON
SET VERIFY OFF
SET FEEDBACK ON
SET LINESIZE 250
SET PAGESIZE 200
SET TRIMSPOOL ON

DEFINE bag_discarded   = 'DN1002-PLASMA'      -- a bag thrown away by the look-back
DEFINE bag_transfused  = 'DN1002-RBC'         -- a bag given to a patient
DEFINE bag_recalled    = 'DN1002-PLATELETS'   -- a bag issued, then recalled
DEFINE patient_no      = 'DGH-24-0101'        -- Ayesha Siddiqua
DEFINE donor_nid       = 'NID1990015838'      -- Rubina Yasmin (donor of DN1002)
DEFINE staff_username  = 'lab4'               -- Arif Chowdhury, lab officer
DEFINE audit_table     = 'BLOOD_COMPONENTS'
DEFINE days_back       = 7
DEFINE donor_deferred  = 'NID1990031676'      -- Sadia Afrin (deferred by the reaction trace-back)
DEFINE fridge          = 'CBC-FR-02'          -- fridge with a late-found temperature excursion
DEFINE pooled_bag      = 'PL0001'             -- platelets pooled from two donors
DEFINE split_bag       = 'DN1010-RBC'         -- red cells split into two small bags
DEFINE corrected_table = 'DONORS'             -- table with admin corrections

COLUMN when_         FORMAT A23 HEADING 'WHEN'
COLUMN action_name   FORMAT A24
COLUMN acting_role   FORMAT A11 HEADING 'ROLE'
COLUMN who           FORMAT A16
COLUMN reason        FORMAT A62 WORD_WRAPPED
COLUMN detail        FORMAT A70 WORD_WRAPPED
COLUMN entered_by    FORMAT A16
COLUMN patient       FORMAT A22
COLUMN bag           FORMAT A20
COLUMN crossmatched_by FORMAT A16
COLUMN approved_by   FORMAT A16
COLUMN compatibility_rule FORMAT A28
COLUMN result_change FORMAT A22
COLUMN transfused_bag FORMAT A14
COLUMN donation_code FORMAT A9 HEADING 'DONATION'
COLUMN collected     FORMAT A16
COLUMN collected_at  FORMAT A22
COLUMN collected_by  FORMAT A16
COLUMN donor         FORMAT A20
COLUMN donor_status_today FORMAT A15 HEADING 'DONOR_NOW'
COLUMN barcode       FORMAT A18
COLUMN type_code     FORMAT A10
COLUMN status_now    FORMAT A11
COLUMN now_in_patient_or_unit FORMAT A32 HEADING 'NOW IN (PATIENT OR UNIT)'
COLUMN meaning       FORMAT A16
COLUMN reason_q3     FORMAT A40 WORD_WRAPPED
COLUMN change_       FORMAT A30 HEADING 'CHANGE'
COLUMN until_        FORMAT A20 HEADING 'DEFERRED UNTIL'
COLUMN unit_code     FORMAT A10 HEADING 'UNIT'
COLUMN reading_at    FORMAT A19
COLUMN found_at      FORMAT A23
COLUMN allowed       FORMAT A10
COLUMN entered_by    FORMAT A16
COLUMN in_at         FORMAT A23 HEADING 'ENTERED UNIT'
COLUMN out_at        FORMAT A23 HEADING 'LEFT STOCK/UNIT'
COLUMN action_taken  FORMAT A26
COLUMN role_in_tree  FORMAT A10 HEADING 'ROLE'
COLUMN made_by       FORMAT A9
COLUMN row_pk        FORMAT A6 HEADING 'ROW'
COLUMN name_before   FORMAT A16
COLUMN phone_before  FORMAT A12
COLUMN phone_after   FORMAT A12
COLUMN row_after     FORMAT A13
COLUMN status_then   FORMAT A11
COLUMN unit_then     FORMAT A10
COLUMN what          FORMAT A28

/* ----------------------------------------------------------------------
   Q1 (WHY)  Why was bag &bag_discarded discarded?
   Type      : WHY-provenance (justification of a value)
   Idea      : Find the status change that discarded the bag, then walk UP
               the chain of change contexts (CONNECT BY on parent_context_id)
               to the human action that started it. Level 1 is the automatic
               change, the last level is the root cause.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q1  Why was bag &bag_discarded discarded? (cause chain, from effect up to root cause)

SELECT LEVEL                                             AS step,
       TO_CHAR(c.started_at, 'YYYY-MM-DD HH24:MI:SS.FF3') AS when_,
       c.action_name,
       NVL(c.acting_role, '-')                           AS acting_role,
       NVL(s.full_name, '(system)')                      AS who,
       c.reason
FROM change_context c
LEFT JOIN staff s ON s.staff_id = c.staff_id
START WITH c.context_id = (
        SELECT MAX(h.context_id)
        FROM audit_status_history h
        JOIN blood_components b ON b.component_id = h.entity_id
        WHERE h.entity_type = 'COMPONENT' AND b.barcode = '&bag_discarded'
          AND h.to_status IN ('DISCARDED', 'RECALLED', 'QUARANTINED'))
CONNECT BY c.context_id = PRIOR c.parent_context_id
ORDER BY step;
/* SAMPLE OUTPUT (Q1):
         STEP WHEN 		   ACTION_NAME		    ROLE	WHO		 REASON
   ---------- ----------------------- ------------------------ ----------- ---------------- --------------------------------------------------------------
   	 1 2026-12-08 08:01:38.649 LOOKBACK		    SYSTEM	Arif Chowdhury	 Positive HCV result on donation DN1002
   	 2 2026-12-08 08:01:38.649 RECORD_TEST_RESULT	    LAB_OFFICER Arif Chowdhury	 Confirmatory NAT test from reference lab came back reactive
   2 rows selected.
*/

-- Q1b: the evidence behind the root cause (the lab result that changed)
PROMPT
PROMPT ===== Q1b Evidence: the lab result change at the root of that chain

SELECT r.test_code,
       r.old_result || ' -> ' || r.new_result                 AS result_change,
       s.full_name                                             AS entered_by,
       TO_CHAR(r.changed_at, 'YYYY-MM-DD HH24:MI:SS.FF3')      AS when_,
       c.reason
FROM audit_lab_results r
JOIN change_context c ON c.context_id = r.context_id
LEFT JOIN staff s     ON s.staff_id   = r.tested_by
WHERE r.donation_id = (SELECT l.parent_donation_id
                       FROM component_lineage l JOIN blood_components b ON b.component_id = l.child_component_id
                       WHERE b.barcode = '&bag_discarded' AND l.relation = 'SEPARATED')
  AND r.new_result = 'POSITIVE';
/* SAMPLE OUTPUT (Q1b):
   TEST_CODE  RESULT_CHANGE	  ENTERED_BY	   WHEN 		   REASON
   ---------- ---------------------- ---------------- ----------------------- --------------------------------------------------------------
   HCV	   NEGATIVE -> POSITIVE   Arif Chowdhury   2026-12-08 08:01:38.649 Confirmatory NAT test from reference lab came back reactive
   1 row selected.
*/

/* ----------------------------------------------------------------------
   Q2 (WHY)  Why is donor &donor_deferred deferred?
   Type      : WHY-provenance through a multi-step cascade
   Idea      : The eligibility change was made by a cascade. Walk UP the
               change contexts from it: deferral <- reaction trace-back <-
               the front desk reporting the patient's reaction. The donor
               never gave the "bad" bag directly: it was a POOLED bag.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q2  Why is donor &donor_deferred deferred? (cause chain)

SELECT LEVEL                                             AS step,
       TO_CHAR(c.started_at, 'YYYY-MM-DD HH24:MI:SS.FF3') AS when_,
       c.action_name,
       NVL(c.acting_role, '-')                           AS acting_role,
       NVL(s.full_name, '(system)')                      AS who,
       c.reason
FROM change_context c
LEFT JOIN staff s ON s.staff_id = c.staff_id
START WITH c.context_id = (
        SELECT MAX(e.context_id)
        FROM audit_donor_eligibility e JOIN donors d ON d.donor_id = e.donor_id
        WHERE d.national_id = '&donor_deferred')
CONNECT BY c.context_id = PRIOR c.parent_context_id
ORDER BY step;
/* SAMPLE OUTPUT (Q2):
         STEP WHEN 		   ACTION_NAME		    ROLE	WHO		 REASON
   ---------- ----------------------- ------------------------ ----------- ---------------- --------------------------------------------------------------
   	 1 2026-12-08 08:01:40.693 REACTION_TRACEBACK	    SYSTEM	Sabbir Hossain	 SEVERE INFECTION reaction of Rahim Mia to bag PL0001
   	 2 2026-12-08 08:01:40.687 REPORT_REACTION	    FRONT_DESK	Sabbir Hossain	 Fever 39.8 C and rigors 2 hours after platelets; blood culture
   											 positive
   2 rows selected.
*/

-- Q2b: the donor's eligibility history (every change, old -> new)
PROMPT
PROMPT ===== Q2b Eligibility history of donor &donor_deferred

SELECT TO_CHAR(e.changed_at, 'YYYY-MM-DD HH24:MI:SS.FF3') AS when_,
       e.old_status || ' -> ' || e.new_status              AS change_,
       TO_CHAR(e.new_deferred_until, 'YYYY-MM-DD')         AS until_,
       c.action_name
FROM audit_donor_eligibility e
JOIN donors d         ON d.donor_id = e.donor_id
JOIN change_context c ON c.context_id = e.context_id
WHERE d.national_id = '&donor_deferred'
ORDER BY e.changed_at;
/* SAMPLE OUTPUT (Q2b):
   WHEN			CHANGE			       DEFERRED UNTIL	    ACTION_NAME
   ----------------------- ------------------------------ -------------------- ------------------------
   2026-12-08 08:01:40.702 ELIGIBLE -> TEMP_DEFERRED      2027-06-06	    REACTION_TRACEBACK
   1 row selected.
*/

/* ----------------------------------------------------------------------
   Q3 (WHY)  Why was bag &bag_transfused given to patient &patient_no?
   Type      : WHY-provenance
   Idea      : The justification is (1) the crossmatch the lab approved, who
               approved it and why, (2) the compatibility rule that allowed
               it, and (3) the screening results AS THEY WERE AT APPROVAL
               TIME (rebuilt from AUDIT_LAB_RESULTS, not today's values -
               a later correction does not rewrite what was known then).
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q3a Why was &bag_transfused given to patient &patient_no? - the approved crossmatch

SELECT p.full_name || ' (' || p.blood_group || ')'          AS patient,
       b.barcode || ' (' || b.blood_group || ' ' || b.type_code || ')' AS bag,
       x.system_check, x.lab_result,
       pf.full_name                                         AS crossmatched_by,
       ap.full_name                                         AS approved_by,
       TO_CHAR(x.approved_at, 'YYYY-MM-DD HH24:MI:SS.FF3')   AS when_,
       x.approval_reason                                    AS reason_q3,
       CASE WHEN EXISTS (SELECT 1 FROM blood_compatibility bc
                         WHERE bc.type_code = b.type_code AND bc.donor_group = b.blood_group
                           AND bc.patient_group = p.blood_group)
            THEN 'rule ' || b.type_code || ': ' || b.blood_group || ' -> ' || p.blood_group || ' allowed'
            ELSE 'NO RULE' END                              AS compatibility_rule
FROM transfusions t
JOIN patients p          ON p.patient_id = t.patient_id
JOIN blood_components b  ON b.component_id = t.component_id
JOIN crossmatches x      ON x.request_id = t.request_id AND x.component_id = t.component_id
JOIN staff pf            ON pf.staff_id = x.performed_by
JOIN staff ap            ON ap.staff_id = x.approved_by
WHERE b.barcode = '&bag_transfused' AND p.hospital_no = '&patient_no';
/* SAMPLE OUTPUT (Q3a):
   PATIENT 	       BAG		    SYSTEM_CHECK LAB_RESULT   CROSSMATCHED_BY  APPROVED_BY	WHEN			REASON_Q3				 COMPATIBILITY_RULE
   ---------------------- -------------------- ------------ ------------ ---------------- ---------------- ----------------------- ---------------------------------------- ----------------------------
   Ayesha Siddiqua (A+)   DN1002-RBC (O+ RBC)  COMPATIBLE	 COMPATIBLE   Rumana Begum     Dr. Nadia Islam	2026-12-08 08:01:37.574 O+ red cells compatible with A+ patient; rule RBC: O+ -> A+ allowed
   																antibody screen negative
   1 row selected.
*/

PROMPT
PROMPT ===== Q3b Screening results of the source donation as known AT APPROVAL TIME vs today

SELECT r.test_code,
       MAX(r.new_result || NVL2(r.new_value, ' ' || r.new_value, ''))
           KEEP (DENSE_RANK LAST ORDER BY r.changed_at)          AS result_at_approval,
       (SELECT lt.result || NVL2(lt.result_value, ' ' || lt.result_value, '')
        FROM lab_tests lt WHERE lt.test_id = r.test_id)           AS result_today
FROM audit_lab_results r
WHERE r.donation_id = (SELECT l.parent_donation_id
                       FROM component_lineage l JOIN blood_components b ON b.component_id = l.child_component_id
                       WHERE b.barcode = '&bag_transfused' AND l.relation = 'SEPARATED')
  AND r.changed_at <= (SELECT x.approved_at
                       FROM crossmatches x JOIN blood_components b ON b.component_id = x.component_id
                       WHERE b.barcode = '&bag_transfused' AND x.approval_status = 'APPROVED')
GROUP BY r.test_code, r.test_id
ORDER BY r.test_code;
/* SAMPLE OUTPUT (Q3b):
   TEST_CODE  RESULT_AT_APPROVAL	 RESULT_TODAY
   ---------- --------------------- ---------------------
   ABO_RH	   DONE O+		 DONE O+
   HBV	   NEGATIVE		 NEGATIVE
   HCV	   NEGATIVE		 POSITIVE
   HIV	   NEGATIVE		 NEGATIVE
   MALARIA    NEGATIVE		 NEGATIVE
   SYPHILIS   NEGATIVE		 NEGATIVE
   6 rows selected.
*/

/* ----------------------------------------------------------------------
   Q4 (WHY)  Why were bags taken out of use after the excursion of &fridge?
   Type      : WHY-provenance with time travel
   Idea      : The out-of-range reading was entered LATER than it happened
               (data logger). The bags affected are not "the bags in the
               fridge now" but the bags that were inside AT THAT MOMENT and
               still in stock - rebuilt from CUSTODY_LOG and the status
               history by pkg_trace.bags_in_unit_during.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q4a The evidence: out-of-range reading(s) of &fridge

SELECT u.unit_code,
       TO_CHAR(r.reading_time, 'YYYY-MM-DD HH24:MI:SS')   AS reading_at,
       r.temperature_c,
       u.min_temp_c || ' to ' || u.max_temp_c             AS allowed,
       NVL(s.full_name, '(sensor)')                       AS entered_by,
       (SELECT TO_CHAR(MIN(c.started_at), 'YYYY-MM-DD HH24:MI:SS.FF3')
        FROM change_context c
        WHERE c.action_name = 'TEMP_EXCURSION' AND c.reason LIKE 'Unit ' || u.unit_code || ' %'
          AND c.started_at >= r.reading_time)             AS found_at
FROM temperature_readings r
JOIN storage_units u ON u.unit_id = r.unit_id
LEFT JOIN staff s    ON s.staff_id = r.recorded_by
WHERE u.unit_code = '&fridge'
  AND r.temperature_c NOT BETWEEN u.min_temp_c AND u.max_temp_c;
/* SAMPLE OUTPUT (Q4a):
   UNIT	   READING_AT	       TEMPERATURE_C ALLOWED	ENTERED_BY	 FOUND_AT
   ---------- ------------------- ------------- ---------- ---------------- -----------------------
   CBC-FR-02  2026-12-08 08:01:36		 9.5 2 to 6	Tariq Mahmud	 2026-12-08 08:01:39.669
   1 row selected.
*/

PROMPT
PROMPT ===== Q4b Bags inside &fridge at that moment, and what the cascade did

SELECT b.barcode,
       TO_CHAR(b.entered_at, 'YYYY-MM-DD HH24:MI:SS.FF3') AS in_at,
       TO_CHAR(b.left_at,    'YYYY-MM-DD HH24:MI:SS.FF3') AS out_at,
       h.from_status || ' -> ' || h.to_status             AS action_taken,
       b.status_now
FROM pkg_trace.bags_in_unit_during(
         (SELECT unit_id FROM storage_units WHERE unit_code = '&fridge'),
         (SELECT MAX(r.reading_time) FROM temperature_readings r JOIN storage_units u ON u.unit_id = r.unit_id
          WHERE u.unit_code = '&fridge' AND r.temperature_c NOT BETWEEN u.min_temp_c AND u.max_temp_c),
         (SELECT MAX(r.reading_time) FROM temperature_readings r JOIN storage_units u ON u.unit_id = r.unit_id
          WHERE u.unit_code = '&fridge' AND r.temperature_c NOT BETWEEN u.min_temp_c AND u.max_temp_c)) b
JOIN blood_components c ON c.barcode = b.barcode
LEFT JOIN audit_status_history h
       ON h.entity_type = 'COMPONENT' AND h.entity_id = c.component_id
      AND h.context_id IN (SELECT context_id FROM change_context WHERE action_name = 'TEMP_EXCURSION')
ORDER BY b.barcode;
/* SAMPLE OUTPUT (Q4b):
   BARCODE 	   ENTERED UNIT 	   LEFT STOCK/UNIT	   ACTION_TAKEN 	      STATUS_NOW
   ------------------ ----------------------- ----------------------- -------------------------- -----------
   DN1003-RBC	   2026-12-08 08:01:35.528			   AVAILABLE -> QUARANTINED   QUARANTINED
   DN1009-RBC	   2026-12-08 08:01:35.528 2026-12-08 08:01:37.612 ISSUED -> RECALLED	      RECALLED
   2 rows selected.
*/

/* ----------------------------------------------------------------------
   Q5 (WHERE)  Where did the blood given to patient &patient_no come from?
   Type        : WHERE-provenance (lineage / source), traced BACKWARD
   Idea        : Start at the patient's transfusions and climb the lineage
               with a recursive query. Pooled or split bags have parent BAGS;
               the climb stops at the donation each bag was separated from,
               then joins to the donor, the collecting facility and staff.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q5  Trace-back: patient &patient_no -> bags -> donations -> donors

WITH up (transfusion_id, component_id, depth) AS (
    SELECT t.transfusion_id, t.component_id, 0
    FROM transfusions t JOIN patients p ON p.patient_id = t.patient_id
    WHERE p.hospital_no = '&patient_no'
    UNION ALL
    SELECT u.transfusion_id, l.parent_component_id, u.depth + 1
    FROM up u JOIN component_lineage l ON l.child_component_id = u.component_id
    WHERE l.parent_component_id IS NOT NULL
)
SELECT u.transfusion_id,
       tb.barcode                                         AS transfused_bag,
       u.depth                                            AS lineage_depth,
       d.donation_code,
       TO_CHAR(d.collection_time, 'YYYY-MM-DD HH24:MI')    AS collected,
       f.facility_name                                    AS collected_at,
       cs.full_name                                       AS collected_by,
       dn.full_name || ' (' || dn.blood_group || ')'      AS donor,
       dn.eligibility_status                              AS donor_status_today
FROM up u
JOIN transfusions t       ON t.transfusion_id = u.transfusion_id
JOIN blood_components tb  ON tb.component_id = t.component_id
JOIN component_lineage l  ON l.child_component_id = u.component_id AND l.relation = 'SEPARATED'
JOIN donations d          ON d.donation_id = l.parent_donation_id
JOIN donors dn            ON dn.donor_id = d.donor_id
JOIN facilities f         ON f.facility_id = d.facility_id
LEFT JOIN staff cs        ON cs.staff_id = d.collected_by
ORDER BY u.transfusion_id, u.depth;
/* SAMPLE OUTPUT (Q5):
   TRANSFUSION_ID TRANSFUSED_BAG LINEAGE_DEPTH DONATION  COLLECTED        COLLECTED_AT	      COLLECTED_BY     DONOR		    DONOR_NOW
   -------------- -------------- ------------- --------- ---------------- ---------------------- ---------------- -------------------- ---------------
   	     1 DN1002-RBC		  0 DN1002    2026-12-08 08:01 Central Blood Centre   Dr. Nadia Islam  Rubina Yasmin (O+)   PERM_DEFERRED
   1 row selected.
*/

/* ----------------------------------------------------------------------
   Q6 (WHERE)  Look-back: where did the blood of donor &donor_nid go?
   Type        : WHERE-provenance, traced FORWARD
   Idea        : From the donor's donations, walk DOWN the lineage (including
               pooled/split bags) to every bag, and show where each one is
               now: still in a fridge, discarded, recalled, or in a patient.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q6  Look-back: donor &donor_nid -> every bag -> where it is now

WITH down (donation_id, component_id, depth) AS (
    SELECT d.donation_id, l.child_component_id, 1
    FROM donors dn
    JOIN donations d         ON d.donor_id = dn.donor_id
    JOIN component_lineage l ON l.parent_donation_id = d.donation_id
    WHERE dn.national_id = '&donor_nid'
    UNION ALL
    SELECT dw.donation_id, l.child_component_id, dw.depth + 1
    FROM down dw JOIN component_lineage l ON l.parent_component_id = dw.component_id
)
SELECT d.donation_code,
       b.barcode,
       b.type_code,
       b.status                                            AS status_now,
       CASE WHEN p.patient_id IS NOT NULL
            THEN p.full_name || ' (' || p.hospital_no || ')'
            ELSE NVL(su.unit_code, '-') END                AS now_in_patient_or_unit,
       CASE b.status
           WHEN 'TRANSFUSED' THEN 'Notify doctor'
           WHEN 'RECALLED'   THEN 'Must be returned'
           WHEN 'DISCARDED'  THEN 'Destroyed'
           ELSE 'In stock' END                             AS meaning
FROM down dw
JOIN donations d             ON d.donation_id = dw.donation_id
JOIN blood_components b      ON b.component_id = dw.component_id
LEFT JOIN transfusions t     ON t.component_id = b.component_id
LEFT JOIN patients p         ON p.patient_id = t.patient_id
LEFT JOIN storage_units su   ON su.unit_id = b.current_unit_id
ORDER BY d.donation_code, b.barcode;
/* SAMPLE OUTPUT (Q6):
   DONATION  BARCODE	     TYPE_CODE	STATUS_NOW  NOW IN (PATIENT OR UNIT)	     MEANING
   --------- ------------------ ---------- ----------- -------------------------------- ----------------
   DN1002	  DN1002-PLASMA      PLASMA	DISCARDED   CBC-FZ-01			     Destroyed
   DN1002	  DN1002-PLATELETS   PLATELETS	RECALLED    CBC-AG-01			     Must be returned
   DN1002	  DN1002-RBC	     RBC	TRANSFUSED  Ayesha Siddiqua (DGH-24-0101)    Notify doctor
   3 rows selected.
*/

/* ----------------------------------------------------------------------
   Q7 (WHERE)  Where did pooled bag &pooled_bag come from, and what was
               made from &split_bag?
   Type      : WHERE-provenance over the lineage graph (many-to-one and
               one-to-many), using the PKG_TRACE table macro lineage_tree.
               Negative levels = ancestors, positive = descendants.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q7a Lineage of pooled bag &pooled_bag (one bag, several donors)

SELECT lvl, role_in_tree, made_by, barcode, type_code, blood_group, volume_ml, status, donation_code, donor
FROM pkg_trace.lineage_tree('&pooled_bag')
ORDER BY lvl, barcode;
/* SAMPLE OUTPUT (Q7a):
          LVL ROLE       MADE_BY	BARCODE 	   TYPE_CODE  BLO  VOLUME_ML STATUS		  DONATION  DONOR
   ---------- ---------- --------- ------------------ ---------- --- ---------- -------------------- --------- --------------------
   	-1 ANCESTOR   POOLED	DN1004-PLATELETS   PLATELETS  B+	  50 PROCESSED		  DN1004    Sadia Afrin
   	-1 ANCESTOR   POOLED	DN1008-PLATELETS   PLATELETS  B+	  50 PROCESSED		  DN1008    Moumita Das
   	 0 THIS BAG		PL0001		   PLATELETS  B+	 100 TRANSFUSED
   3 rows selected.
*/

PROMPT
PROMPT ===== Q7b Lineage of split bag &split_bag (one bag, several children)

SELECT lvl, role_in_tree, made_by, barcode, type_code, blood_group, volume_ml, status, donation_code, donor
FROM pkg_trace.lineage_tree('&split_bag')
ORDER BY lvl, barcode;
/* SAMPLE OUTPUT (Q7b):
          LVL ROLE       MADE_BY	BARCODE 	   TYPE_CODE  BLO  VOLUME_ML STATUS		  DONATION  DONOR
   ---------- ---------- --------- ------------------ ---------- --- ---------- -------------------- --------- --------------------
   	 0 THIS BAG		DN1010-RBC	   RBC	      O+	 280 PROCESSED		  DN1010    Priya Saha
   	 1 DESCENDANT SPLIT	DN1010-RBC-S1	   RBC	      O+	 140 AVAILABLE
   	 1 DESCENDANT SPLIT	DN1010-RBC-S2	   RBC	      O+	 140 AVAILABLE
   3 rows selected.
*/

/* ----------------------------------------------------------------------
   Q8 (WHERE)  What did staff member &staff_username change in &audit_table
               during the last &days_back days?
   Type        : WHERE-provenance (actor / source of changes)
   Idea        : Join the change contexts of that person to the generic
               AUDIT_LOG. Changes made by cascades they started are included
               and flagged (is_cascade = Y), so the person is accountable for
               the automatic effects of their action too. Old/new status is
               read straight out of the JSON snapshots.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q8  Actions by &staff_username on &audit_table in the last &days_back days

COLUMN row_pk     FORMAT A8
COLUMN change     FORMAT A26
COLUMN via        FORMAT A12
SELECT TO_CHAR(a.changed_at, 'YYYY-MM-DD HH24:MI:SS.FF3')           AS when_,
       c.action_name,
       CASE c.is_cascade WHEN 'Y' THEN 'cascade' ELSE 'direct' END    AS via,
       a.operation,
       a.row_pk,
       JSON_VALUE(a.new_data, '$.BARCODE')                            AS bag,
       JSON_VALUE(a.old_data, '$.STATUS') || ' -> ' ||
       JSON_VALUE(a.new_data, '$.STATUS')                            AS change
FROM audit_log a
JOIN change_context c ON c.context_id = a.context_id
JOIN staff s          ON s.staff_id   = c.staff_id
WHERE s.username   = '&staff_username'
  AND a.table_name = '&audit_table'
  AND a.changed_at >= SYSTIMESTAMP - NUMTODSINTERVAL(&days_back, 'DAY')
ORDER BY a.changed_at;
/* SAMPLE OUTPUT (Q8):
   WHEN			ACTION_NAME		 VIA	      OPERAT ROW      BAG		   CHANGE
   ----------------------- ------------------------ ------------ ------ -------- -------------------- --------------------------
   2026-12-08 08:01:35.438 TEST_CLEARANCE		 cascade      UPDATE 1	      DN1001-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.438 TEST_CLEARANCE		 cascade      UPDATE 3	      DN1001-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.438 TEST_CLEARANCE		 cascade      UPDATE 2	      DN1001-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.447 TEST_CLEARANCE		 cascade      UPDATE 4	      DN1002-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.447 TEST_CLEARANCE		 cascade      UPDATE 6	      DN1002-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.447 TEST_CLEARANCE		 cascade      UPDATE 5	      DN1002-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.452 TEST_CLEARANCE		 cascade      UPDATE 7	      DN1003-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.452 TEST_CLEARANCE		 cascade      UPDATE 8	      DN1003-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.453 TEST_CLEARANCE		 cascade      UPDATE 9	      DN1003-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.458 TEST_CLEARANCE		 cascade      UPDATE 10       DN1004-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.458 TEST_CLEARANCE		 cascade      UPDATE 12       DN1004-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.458 TEST_CLEARANCE		 cascade      UPDATE 11       DN1004-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.465 TEST_CLEARANCE		 cascade      UPDATE 13       DN1005-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.465 TEST_CLEARANCE		 cascade      UPDATE 15       DN1005-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.465 TEST_CLEARANCE		 cascade      UPDATE 14       DN1005-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.470 TEST_CLEARANCE		 cascade      UPDATE 16       DN1006-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.470 TEST_CLEARANCE		 cascade      UPDATE 18       DN1006-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.470 TEST_CLEARANCE		 cascade      UPDATE 17       DN1006-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.476 TEST_CLEARANCE		 cascade      UPDATE 19       DN1007-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.476 TEST_CLEARANCE		 cascade      UPDATE 21       DN1007-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.476 TEST_CLEARANCE		 cascade      UPDATE 20       DN1007-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.483 TEST_CLEARANCE		 cascade      UPDATE 22       DN1008-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.483 TEST_CLEARANCE		 cascade      UPDATE 24       DN1008-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.483 TEST_CLEARANCE		 cascade      UPDATE 23       DN1008-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.488 TEST_CLEARANCE		 cascade      UPDATE 25       DN1009-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.488 TEST_CLEARANCE		 cascade      UPDATE 27       DN1009-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.488 TEST_CLEARANCE		 cascade      UPDATE 26       DN1009-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.495 TEST_CLEARANCE		 cascade      UPDATE 28       DN1010-RBC	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.495 TEST_CLEARANCE		 cascade      UPDATE 30       DN1010-PLATELETS	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:35.495 TEST_CLEARANCE		 cascade      UPDATE 29       DN1010-PLASMA	   QUARANTINED -> AVAILABLE
   2026-12-08 08:01:38.653 LOOKBACK		 cascade      UPDATE 5	      DN1002-PLASMA	   AVAILABLE -> DISCARDED
   2026-12-08 08:01:38.654 LOOKBACK		 cascade      UPDATE 6	      DN1002-PLATELETS	   ISSUED -> RECALLED
   32 rows selected.
*/

/* ----------------------------------------------------------------------
   Q9 (HOW)  How did bag &bag_recalled get to where it is now?
   Type      : HOW-provenance (derivation / transformation history)
   Idea      : One timeline that merges every kind of event for the bag:
               state changes, moves between fridges, crossmatch decisions
               and alerts - each with who did it and why.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q9  Full life of bag &bag_recalled

COLUMN event FORMAT A12
WITH bag AS (SELECT component_id FROM blood_components WHERE barcode = '&bag_recalled')
SELECT TO_CHAR(e.at, 'YYYY-MM-DD HH24:MI:SS.FF3') AS when_, e.event, e.detail, e.who, e.reason
FROM (
    SELECT h.changed_at AS at, 'STATUS' AS event,
           NVL(h.from_status, '(created)') || ' -> ' || h.to_status ||
           CASE WHEN h.acting_role = 'SYSTEM' THEN '  [automatic]' END AS detail,
           NVL(s.full_name, '(system)') AS who, h.reason
    FROM audit_status_history h LEFT JOIN staff s ON s.staff_id = h.staff_id
    WHERE h.entity_type = 'COMPONENT' AND h.entity_id = (SELECT component_id FROM bag)
    UNION ALL
    SELECT cl.moved_at, 'LOCATION',
           NVL(fu.unit_code, '(new)') || ' -> ' || NVL(tu.unit_code, '-'),
           NVL(s.full_name, '(system)'), c.reason
    FROM custody_log cl
    JOIN change_context c       ON c.context_id = cl.context_id
    LEFT JOIN storage_units fu  ON fu.unit_id = cl.from_unit_id
    LEFT JOIN storage_units tu  ON tu.unit_id = cl.to_unit_id
    LEFT JOIN staff s           ON s.staff_id = cl.moved_by
    WHERE cl.component_id = (SELECT component_id FROM bag)
    UNION ALL
    SELECT x.performed_at, 'CROSSMATCH',
           'request ' || x.request_id || ': rules ' || x.system_check || ', lab ' || x.lab_result,
           s.full_name, NULL
    FROM crossmatches x JOIN staff s ON s.staff_id = x.performed_by
    WHERE x.component_id = (SELECT component_id FROM bag)
    UNION ALL
    SELECT x.approved_at, 'DECISION', 'crossmatch ' || x.approval_status, s.full_name, x.approval_reason
    FROM crossmatches x JOIN staff s ON s.staff_id = x.approved_by
    WHERE x.component_id = (SELECT component_id FROM bag) AND x.approved_at IS NOT NULL
    UNION ALL
    SELECT al.created_at, 'ALERT', al.severity || ' to ' || al.target_role || ': ' || al.message, '(system)', NULL
    FROM alerts al
    WHERE al.entity_type = 'COMPONENT' AND al.entity_id = (SELECT component_id FROM bag)
) e
ORDER BY e.at, e.event;
/* SAMPLE OUTPUT (Q9):
   WHEN			EVENT	     DETAIL								    WHO 	     REASON
   ----------------------- ------------ ---------------------------------------------------------------------- ---------------- --------------------------------------------------------------
   2026-12-08 08:01:35.444 LOCATION     (new) -> CBC-AG-01 						    Tariq Mahmud
   2026-12-08 08:01:35.444 STATUS	     (created) -> QUARANTINED						    Tariq Mahmud
   2026-12-08 08:01:35.447 STATUS	     QUARANTINED -> AVAILABLE  [automatic]				    Arif Chowdhury   All screening tests negative for donation DN1002
   2026-12-08 08:01:37.597 CROSSMATCH   request 2: rules COMPATIBLE, lab COMPATIBLE			    Rumana Begum
   2026-12-08 08:01:37.598 DECISION     crossmatch APPROVED						    Dr. Nadia Islam
   2026-12-08 08:01:37.598 STATUS	     AVAILABLE -> RESERVED  [automatic] 				    Dr. Nadia Islam  Crossmatch 2 approved for request 2
   2026-12-08 08:01:37.599 STATUS	     RESERVED -> ISSUED 						    Rumana Begum
   2026-12-08 08:01:38.654 STATUS	     ISSUED -> RECALLED  [automatic]					    Arif Chowdhury   Positive HCV result on donation DN1002
   2026-12-08 08:01:38.655 ALERT	     CRITICAL to FRONT_DESK: RECALL: bag DN1002-PLATELETS (request 2) was   (system)
   				     issued but must NOT be transfused. Return it to the lab. Cause:
   				     Positive HCV result on donation DN1002
   9 rows selected.
*/

/* ----------------------------------------------------------------------
   Q10 (HOW)  How did &corrected_table records look before and after the
              admin changed them?
   Type      : HOW-provenance / time travel on single rows
   Idea      : pkg_provenance.reconstruct_as_of(table, row, moment) rebuilds
               the whole row from AUDIT_LOG. Asked for one microsecond
               before and at the admin's change, it shows the old and new
               value - and that a deleted row is gone but still recoverable.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q10 &corrected_table rows changed by an admin: rebuilt just before and just after

SELECT TO_CHAR(a.changed_at, 'YYYY-MM-DD HH24:MI:SS.FF3') AS when_,
       c.action_name,
       a.row_pk,
       JSON_VALUE(pkg_provenance.reconstruct_as_of(a.table_name, a.row_pk,
                  a.changed_at - INTERVAL '0.000001' SECOND), '$.FULL_NAME') AS name_before,
       JSON_VALUE(pkg_provenance.reconstruct_as_of(a.table_name, a.row_pk,
                  a.changed_at - INTERVAL '0.000001' SECOND), '$.PHONE')     AS phone_before,
       JSON_VALUE(pkg_provenance.reconstruct_as_of(a.table_name, a.row_pk, a.changed_at), '$.PHONE') AS phone_after,
       CASE WHEN pkg_provenance.reconstruct_as_of(a.table_name, a.row_pk, a.changed_at) IS NULL
            THEN 'DELETED' ELSE 'still exists' END       AS row_after,
       c.reason
FROM audit_log a
JOIN change_context c ON c.context_id = a.context_id
WHERE a.table_name = '&corrected_table' AND c.acting_role = 'ADMIN'
ORDER BY a.changed_at;
/* SAMPLE OUTPUT (Q10):
   WHEN			ACTION_NAME		 ROW	  NAME_BEFORE	   PHONE_BEFORE PHONE_AFTER  ROW_AFTER	   REASON
   ----------------------- ------------------------ -------- ---------------- ------------ ------------ ------------- --------------------------------------------------------------
   2026-12-08 08:01:37.640 ADMIN_CORRECT_RECORD	 7	  Rakib Hasan	   01711008638	01711999888  still exists  Donor phoned in: the number was mistyped at registration
   2026-12-08 08:01:37.642 ADMIN_DELETE_RECORD	 13	  Hasan Mahmud	   01711001234		     DELETED	   Duplicate of donor Hasan Mahmud, registered again with a
   														   mistyped NID
   2 rows selected.
*/

/* ----------------------------------------------------------------------
   Q11 (HOW)  How has the stock changed since just before the HCV result?
   Type      : HOW-provenance / time travel on a whole table
   Idea      : pkg_trace.inventory_as_of(moment) rebuilds every bag's state
               and storage unit at that moment from the status history and
               the custody log; listed next to today's state, it shows
               exactly what the later events did to the stock.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q11 Bags whose state changed since just before the HCV result was entered

SELECT barcode, type_code, blood_group, status_then, unit_then, status_now
FROM pkg_trace.inventory_as_of(
         (SELECT MIN(started_at) - INTERVAL '0.000001' SECOND FROM change_context
          WHERE action_name = 'RECORD_TEST_RESULT' AND reason LIKE 'Confirmatory%'))
WHERE status_then <> status_now
ORDER BY status_now, barcode;
/* SAMPLE OUTPUT (Q11):
   BARCODE 	   TYPE_CODE  BLO STATUS_THEN UNIT_THEN  STATUS_NOW
   ------------------ ---------- --- ----------- ---------- -----------
   DN1002-PLASMA	   PLASMA     O+  AVAILABLE   CBC-FZ-01  DISCARDED
   DN1003-RBC	   RBC	      A+  AVAILABLE   CBC-FR-02  QUARANTINED
   DN1004-PLASMA	   PLASMA     B+  AVAILABLE   CBC-FZ-01  QUARANTINED
   DN1004-RBC	   RBC	      B+  RESERVED    CBC-FR-01  QUARANTINED
   DN1008-PLASMA	   PLASMA     B+  AVAILABLE   CBC-FZ-01  QUARANTINED
   DN1002-PLATELETS   PLATELETS  O+  ISSUED      CBC-AG-01  RECALLED
   DN1009-RBC	   RBC	      A+  ISSUED      CBC-FR-02  RECALLED
   7 rows selected.
*/

/* ----------------------------------------------------------------------
   Q12 (HOW)  How was earlier data corrected, reversed or overruled?
   Type      : HOW-provenance (audit of human corrections)
   Idea      : One list of every action that changed an earlier decision:
               lab results changed after entry, clearances taken back by
               the lab, admin decisions (discard, release, correct, delete),
               admin overrides of the state machine, emergency releases.
               Each row has who, in which role, and the reason they gave.
   ---------------------------------------------------------------------- */
PROMPT
PROMPT ===== Q12 Corrections, reversals, overrides and emergency decisions

SELECT TO_CHAR(e.at, 'YYYY-MM-DD HH24:MI:SS.FF3') AS when_, e.what, e.detail, e.acting_role, e.who, e.reason
FROM (
    -- a lab result changed after it was first entered
    SELECT r.changed_at AS at, 'Lab result corrected' AS what,
           d.donation_code || ' ' || r.test_code || ': ' || r.old_result || ' -> ' || r.new_result AS detail,
           c.acting_role, s.full_name AS who, c.reason
    FROM audit_lab_results r
    JOIN donations d      ON d.donation_id = r.donation_id
    JOIN change_context c ON c.context_id = r.context_id
    LEFT JOIN staff s     ON s.staff_id = c.staff_id
    WHERE r.old_result IS NOT NULL AND r.old_result <> 'PENDING'
    UNION ALL
    -- state changes made by people that undo or overrule an earlier state
    SELECT h.changed_at,
           CASE WHEN h.is_override = 'Y'          THEN 'ADMIN OVERRIDE'
                WHEN c.action_name LIKE 'EMERGENCY%' THEN 'Emergency release'
                WHEN h.acting_role = 'ADMIN'      THEN 'Admin decision'
                ELSE 'Clearance taken back' END,
           h.entity_type || ' ' || NVL(b.barcode, TO_CHAR(h.entity_id)) || ': ' ||
           h.from_status || ' -> ' || h.to_status,
           h.acting_role, s.full_name, NVL(h.reason, c.reason)
    FROM audit_status_history h
    JOIN change_context c        ON c.context_id = h.context_id
    LEFT JOIN staff s            ON s.staff_id = h.staff_id
    LEFT JOIN blood_components b ON h.entity_type = 'COMPONENT' AND b.component_id = h.entity_id
    WHERE h.acting_role IN ('ADMIN', 'LAB_OFFICER', 'FRONT_DESK')
      AND (h.is_override = 'Y'
           OR c.action_name IN ('QUARANTINE_COMPONENT', 'DISCARD_COMPONENT', 'RELEASE_COMPONENT')
           OR (c.action_name = 'EMERGENCY_RELEASE' AND h.entity_type = 'COMPONENT'))
    UNION ALL
    -- direct record corrections and deletions by an admin
    SELECT a.changed_at, 'Admin ' || LOWER(a.operation) || ' of record',
           a.table_name || ' row ' || a.row_pk, c.acting_role, s.full_name, c.reason
    FROM audit_log a
    JOIN change_context c ON c.context_id = a.context_id
    LEFT JOIN staff s     ON s.staff_id = c.staff_id
    WHERE c.action_name IN ('ADMIN_CORRECT_RECORD', 'ADMIN_DELETE_RECORD')
) e
ORDER BY e.at;
/* SAMPLE OUTPUT (Q12):
   WHEN			WHAT			     DETAIL								    ROLE	WHO		 REASON
   ----------------------- ---------------------------- ---------------------------------------------------------------------- ----------- ---------------- --------------------------------------------------------------
   2026-12-08 08:01:37.627 Emergency release	     COMPONENT DN1006-RBC: AVAILABLE -> ISSUED				    LAB_OFFICER Kamal Uddin	 Massive bleeding after a road accident; patient cannot wait
   																			 for a crossmatch
   2026-12-08 08:01:37.640 Admin update of record	     DONORS row 7							    ADMIN	Farhana Admin	 Donor phoned in: the number was mistyped at registration
   2026-12-08 08:01:37.642 Admin delete of record	     DONORS row 13							    ADMIN	Farhana Admin	 Duplicate of donor Hasan Mahmud, registered again with a
   																			 mistyped NID
   2026-12-08 08:01:37.643 Clearance taken back	     COMPONENT DN1008-RBC: RESERVED -> QUARANTINED			    LAB_OFFICER Tariq Mahmud	 Re-inspection before issue: haemolysis visible in the attached
   																			 segment
   2026-12-08 08:01:37.648 Admin decision		     COMPONENT DN1005-PLASMA: QUARANTINED -> AVAILABLE			    ADMIN	Farhana Admin	 Label checked against the donation record and re-printed
   2026-12-08 08:01:37.648 Admin decision		     COMPONENT DN1008-RBC: QUARANTINED -> DISCARDED			    ADMIN	Farhana Admin	 Reviewed lab2's report: haemolysed unit is not safe to
   																			 transfuse
   2026-12-08 08:01:37.648 Clearance taken back	     COMPONENT DN1005-PLASMA: AVAILABLE -> QUARANTINED			    LAB_OFFICER Sumaiya Khan	 Label smudged: donation number not readable
   2026-12-08 08:01:38.649 Lab result corrected	     DN1002 HCV: NEGATIVE -> POSITIVE					    LAB_OFFICER Arif Chowdhury	 Confirmatory NAT test from reference lab came back reactive
   8 rows selected.
*/
