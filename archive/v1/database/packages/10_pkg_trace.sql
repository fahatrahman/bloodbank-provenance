/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/packages/10_pkg_trace.sql
   Purpose : PKG_TRACE - lineage and time-travel questions, packaged so
             the GUI and the provenance queries can use them like tables:

                 SELECT * FROM pkg_trace.lookback(7);

   Run as  : BLOODBANK (called by database/install.sql)
   Creates :
     - lineage_tree(barcode)            every ancestor and descendant of a bag
     - lookback(donor_id)               donor -> donations -> every bag -> where now
     - traceback(patient_id)            patient -> bags -> source bags -> donors
     - bags_in_unit_during(unit, t1, t2) which bags were in a fridge in a window
     - inventory_as_of(ts)              the whole stock as it was at a past moment

   How: each function is an Oracle SQL TABLE MACRO (SQL_MACRO(TABLE)).
   It returns the text of a query; Oracle pastes that query into the
   caller's SQL at parse time, with the arguments put in. So there are no
   object types, no loops and no context switches: the optimiser sees one
   plain SQL statement (CONNECT BY walks the lineage).
   ====================================================================== */

PROMPT --- 10: PKG_TRACE

CREATE OR REPLACE PACKAGE pkg_trace AS
    FUNCTION lineage_tree        (p_barcode VARCHAR2)  RETURN VARCHAR2 SQL_MACRO(TABLE);
    FUNCTION lookback            (p_donor_id NUMBER)   RETURN VARCHAR2 SQL_MACRO(TABLE);
    FUNCTION traceback           (p_patient_id NUMBER) RETURN VARCHAR2 SQL_MACRO(TABLE);
    FUNCTION bags_in_unit_during (p_unit_id NUMBER, p_from TIMESTAMP WITH TIME ZONE,
                                  p_to TIMESTAMP WITH TIME ZONE) RETURN VARCHAR2 SQL_MACRO(TABLE);
    FUNCTION inventory_as_of     (p_as_of TIMESTAMP WITH TIME ZONE) RETURN VARCHAR2 SQL_MACRO(TABLE);
END pkg_trace;
/
SHOW ERRORS PACKAGE pkg_trace

CREATE OR REPLACE PACKAGE BODY pkg_trace AS

    -- The text a macro returns is parsed in the CALLER's schema (e.g. the
    -- web app's BB_APP), so every table is written as {o}.name and {o} is
    -- replaced by the owner of this package.
    FUNCTION own (p_sql VARCHAR2) RETURN VARCHAR2 IS
    BEGIN
        RETURN REPLACE(p_sql, '{o}.', $$PLSQL_UNIT_OWNER || '.');
    END;

    -- ------------------------------------------------------------------
    -- Ancestors (negative levels) and descendants (positive levels) of a
    -- bag. Level 0 is the bag itself. A bag made directly from a donation
    -- also shows that donation and its donor.
    -- (CONNECT BY walks the lineage; macro arguments cannot be used inside
    --  a WITH clause, so the hierarchy is written without one.)
    -- ------------------------------------------------------------------
    FUNCTION lineage_tree (p_barcode VARCHAR2) RETURN VARCHAR2 SQL_MACRO(TABLE) IS
    BEGIN
        RETURN own(q'[
            SELECT n.lvl,
                   CASE WHEN n.lvl < 0 THEN 'ANCESTOR' WHEN n.lvl = 0 THEN 'THIS BAG' ELSE 'DESCENDANT' END AS role_in_tree,
                   n.relation AS made_by,
                   c.barcode, c.type_code, c.blood_group, c.volume_ml, c.status,
                   dn.donation_code, o.full_name AS donor
            FROM (SELECT parent_component_id AS component_id, -LEVEL AS lvl, relation
                  FROM {o}.component_lineage
                  START WITH child_component_id = (SELECT component_id FROM {o}.blood_components WHERE barcode = p_barcode)
                         AND parent_component_id IS NOT NULL
                  CONNECT BY child_component_id = PRIOR parent_component_id AND parent_component_id IS NOT NULL
                  UNION
                  SELECT component_id, 0, CAST(NULL AS VARCHAR2(10)) FROM {o}.blood_components WHERE barcode = p_barcode
                  UNION
                  SELECT child_component_id, LEVEL, relation
                  FROM {o}.component_lineage
                  START WITH parent_component_id = (SELECT component_id FROM {o}.blood_components WHERE barcode = p_barcode)
                  CONNECT BY parent_component_id = PRIOR child_component_id) n
            JOIN {o}.blood_components c ON c.component_id = n.component_id
            LEFT JOIN {o}.component_lineage s ON s.child_component_id = c.component_id AND s.relation = 'SEPARATED'
            LEFT JOIN {o}.donations dn ON dn.donation_id = s.parent_donation_id
            LEFT JOIN {o}.donors o     ON o.donor_id = dn.donor_id]');
    END;

    -- ------------------------------------------------------------------
    -- LOOK-BACK (forward lineage): everything ever made from a donor's
    -- blood, at any depth, and where each bag is now (patient or unit).
    -- ------------------------------------------------------------------
    FUNCTION lookback (p_donor_id NUMBER) RETURN VARCHAR2 SQL_MACRO(TABLE) IS
    BEGIN
        RETURN own(q'[
            SELECT d.donation_code, t.depth, t.made_from, c.barcode, c.type_code, c.status,
                   CASE WHEN p.patient_id IS NOT NULL THEN p.full_name || ' (' || p.hospital_no || ')'
                        ELSE u.unit_code END AS now_with
            FROM (SELECT CONNECT_BY_ROOT parent_donation_id AS donation_id,
                         child_component_id AS component_id, LEVEL AS depth,
                         LTRIM(SYS_CONNECT_BY_PATH(parent_barcode, ' > '), ' >') AS made_from
                  FROM (SELECT l.*, pb.barcode AS parent_barcode
                        FROM {o}.component_lineage l
                        LEFT JOIN {o}.blood_components pb ON pb.component_id = l.parent_component_id)
                  START WITH parent_donation_id IN (SELECT donation_id FROM {o}.donations WHERE donor_id = p_donor_id)
                  CONNECT BY parent_component_id = PRIOR child_component_id) t
            JOIN {o}.donations d        ON d.donation_id = t.donation_id
            JOIN {o}.blood_components c ON c.component_id = t.component_id
            LEFT JOIN {o}.transfusions x  ON x.component_id = c.component_id
            LEFT JOIN {o}.patients p      ON p.patient_id = x.patient_id
            LEFT JOIN {o}.storage_units u ON u.unit_id = c.current_unit_id]');
    END;

    -- ------------------------------------------------------------------
    -- TRACE-BACK (backward lineage): from every bag a patient received,
    -- up through pools and splits, to every donation and donor.
    -- ------------------------------------------------------------------
    FUNCTION traceback (p_patient_id NUMBER) RETURN VARCHAR2 SQL_MACRO(TABLE) IS
    BEGIN
        RETURN own(q'[
            SELECT tb.barcode AS transfused_bag, x.started_at AS transfused_at, x.is_emergency,
                   sb.barcode AS source_bag, u.steps_back,
                   d.donation_code, d.collection_time AS collected_at, o.full_name AS donor,
                   o.blood_group AS donor_group, o.eligibility_status AS donor_status_now
            FROM (SELECT CONNECT_BY_ROOT child_component_id AS transfused_id,
                         child_component_id AS component_id, parent_donation_id, LEVEL - 1 AS steps_back
                  FROM {o}.component_lineage
                  START WITH child_component_id IN (SELECT component_id FROM {o}.transfusions WHERE patient_id = p_patient_id)
                  CONNECT BY child_component_id = PRIOR parent_component_id) u
            JOIN {o}.transfusions x      ON x.component_id = u.transfused_id
            JOIN {o}.blood_components tb ON tb.component_id = x.component_id
            JOIN {o}.blood_components sb ON sb.component_id = u.component_id
            JOIN {o}.donations d ON d.donation_id = u.parent_donation_id
            JOIN {o}.donors o    ON o.donor_id = d.donor_id]');
    END;

    -- ------------------------------------------------------------------
    -- Which bags were inside a storage unit at any time in [p_from, p_to]?
    -- A stay starts when CUSTODY_LOG puts the bag in the unit and ends at
    -- the next move OR when the bag leaves stock (issued, processed,
    -- discarded, ...) according to AUDIT_STATUS_HISTORY.
    -- ------------------------------------------------------------------
    FUNCTION bags_in_unit_during (p_unit_id NUMBER, p_from TIMESTAMP WITH TIME ZONE,
                                  p_to TIMESTAMP WITH TIME ZONE) RETURN VARCHAR2 SQL_MACRO(TABLE) IS
    BEGIN
        RETURN own(q'[
            SELECT c.barcode, c.type_code, c.blood_group, b.entered_at,
                   CASE WHEN b.left_at < TIMESTAMP '9999-01-01 00:00:00 +00:00' THEN b.left_at END AS left_at,
                   c.status AS status_now
            FROM (SELECT s.component_id, s.entered_at,
                         LEAST(NVL(s.next_move, TIMESTAMP '9999-12-31 00:00:00 +00:00'),
                               NVL((SELECT MIN(h.changed_at) FROM {o}.audit_status_history h
                                    WHERE h.entity_type = 'COMPONENT' AND h.entity_id = s.component_id
                                      AND h.changed_at >= s.entered_at
                                      AND h.to_status NOT IN ('QUARANTINED', 'AVAILABLE', 'RESERVED')),
                                   TIMESTAMP '9999-12-31 00:00:00 +00:00')) AS left_at
                  FROM (SELECT k.component_id, k.to_unit_id, k.moved_at AS entered_at,
                               LEAD(k.moved_at) OVER (PARTITION BY k.component_id
                                                      ORDER BY k.moved_at, k.custody_id) AS next_move
                        FROM {o}.custody_log k) s
                  WHERE s.to_unit_id = p_unit_id) b
            JOIN {o}.blood_components c ON c.component_id = b.component_id
            WHERE b.entered_at <= p_to AND b.left_at > p_from]');
    END;

    -- ------------------------------------------------------------------
    -- The stock as it was at p_as_of: each bag that existed then, with the
    -- state and the storage unit it had at that moment, next to today's.
    -- ------------------------------------------------------------------
    FUNCTION inventory_as_of (p_as_of TIMESTAMP WITH TIME ZONE) RETURN VARCHAR2 SQL_MACRO(TABLE) IS
    BEGIN
        RETURN own(q'[
            SELECT c.barcode, c.type_code, c.blood_group, st.status_then, u.unit_code AS unit_then,
                   c.status AS status_now
            FROM {o}.blood_components c
            JOIN (SELECT entity_id,
                         MAX(to_status) KEEP (DENSE_RANK LAST ORDER BY changed_at, history_id) AS status_then
                  FROM {o}.audit_status_history
                  WHERE entity_type = 'COMPONENT' AND changed_at <= p_as_of
                  GROUP BY entity_id) st ON st.entity_id = c.component_id
            LEFT JOIN (SELECT component_id,
                              MAX(to_unit_id) KEEP (DENSE_RANK LAST ORDER BY moved_at, custody_id) AS unit_id
                       FROM {o}.custody_log WHERE moved_at <= p_as_of
                       GROUP BY component_id) cu ON cu.component_id = c.component_id
            LEFT JOIN {o}.storage_units u ON u.unit_id = cu.unit_id]');
    END;

END pkg_trace;
/
SHOW ERRORS PACKAGE BODY pkg_trace
