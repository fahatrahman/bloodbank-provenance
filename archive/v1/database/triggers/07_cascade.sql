/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/triggers/07_cascade.sql
   Purpose : Cascades - one change that automatically causes other changes.
             Every cascade opens a CHILD change context (role SYSTEM) whose
             parent is the action that caused it, so each automatic change
             can be traced back to its cause.
   Run as  : BLOODBANK (called by database/install.sql)
   Creates :
     - PKG_CASCADE                   the cascade logic (shared by triggers and procedures)
     - TRG_TEST_CLEARANCE            all tests negative  -> donation CLEARED, bags AVAILABLE
     - TRG_LAB_POSITIVE_LOOKBACK     positive infection test -> discard / recall / notify,
                                     defer donor, quarantine the donor's earlier bags
     - TRG_CROSSMATCH_APPROVAL       match approved      -> bag RESERVED, request APPROVED
     - TRG_TRANSFUSION_COMPLETE      transfusion recorded -> bag TRANSFUSED, request COMPLETED
     - TRG_BAG_WITHDRAWN             a reserved bag is pulled back (quarantine, discard, ...)
                                     -> request needs a new crossmatch; an issued bag is
                                     recalled -> urgent alert to the front desk
     - TRG_TEMP_EXCURSION            a fridge reading out of range (even one entered late)
                                     -> every bag that was inside AT THAT MOMENT:
                                     quarantine / recall / notify the patient's doctor
     - TRG_REACTION_TRACEBACK        serious transfusion reaction -> walk the lineage back
                                     to every donor (also through pooled bags), defer them,
                                     quarantine their other bags, flag other recipients
     - TRG_EMERGENCY_RELEASE         blood issued without crossmatch -> follow-up alerts

   Why COMPOUND triggers?
   A row-level trigger may not query the table it is defined on
   (ORA-04091 "table is mutating"). The cascades need to count rows of
   that same table (e.g. "how many crossmatches of this request are
   approved?"). A compound trigger collects the affected ids in its
   AFTER EACH ROW section and does the work in AFTER STATEMENT, when the
   table is no longer mutating.
   ====================================================================== */

PROMPT --- 07: cascade package and triggers

CREATE OR REPLACE PACKAGE pkg_cascade AS
    PROCEDURE clear_donation    (p_donation_id NUMBER);
    PROCEDURE lookback_donation (p_donation_id NUMBER, p_test_code VARCHAR2);
    PROCEDURE reserve_for_crossmatch (p_crossmatch_id NUMBER);
    PROCEDURE complete_transfusion   (p_transfusion_id NUMBER);
    PROCEDURE withdraw_bag (p_component_id NUMBER, p_old_status VARCHAR2, p_new_status VARCHAR2);
    PROCEDURE inherit_clearance     (p_component_id NUMBER, p_how VARCHAR2);
    PROCEDURE temperature_excursion (p_reading_id NUMBER);
    PROCEDURE reaction_traceback    (p_reaction_id NUMBER);
    PROCEDURE emergency_followup    (p_request_id NUMBER);
    PROCEDURE donor_hold            (p_component_id NUMBER, p_reason VARCHAR2);
END pkg_cascade;
/
SHOW ERRORS PACKAGE pkg_cascade

CREATE OR REPLACE PACKAGE BODY pkg_cascade AS

    -- ------------------------------------------------------------------
    -- TEST CLEARANCE: if every required test of a separated donation is
    -- done and none is positive, the donation is CLEARED and its bags
    -- become AVAILABLE. The ABO_RH result confirms the bags' blood group.
    -- ------------------------------------------------------------------
    PROCEDURE clear_donation (p_donation_id NUMBER) IS
        v_status   donations.status%TYPE;
        v_code     donations.donation_code%TYPE;
        v_donor    donations.donor_id%TYPE;
        v_open     NUMBER;
        v_group    lab_tests.result_value%TYPE;
    BEGIN
        SELECT status, donation_code, donor_id INTO v_status, v_code, v_donor
        FROM donations WHERE donation_id = p_donation_id;
        IF v_status <> 'SEPARATED' THEN
            RETURN;                                      -- not separated yet, or already decided
        END IF;

        -- any required test still pending, or positive?
        SELECT COUNT(*) INTO v_open
        FROM test_types tt
        LEFT JOIN lab_tests lt ON lt.test_code = tt.test_code AND lt.donation_id = p_donation_id
        WHERE tt.is_required = 'Y'
          AND (lt.test_id IS NULL OR lt.result IN ('PENDING', 'POSITIVE'));
        IF v_open > 0 THEN
            RETURN;
        END IF;

        SELECT MAX(result_value) INTO v_group
        FROM lab_tests WHERE donation_id = p_donation_id AND test_code = 'ABO_RH';

        pkg_provenance.begin_cascade('TEST_CLEARANCE',
            'All screening tests negative for donation ' || v_code);
        BEGIN
            UPDATE donations SET status = 'CLEARED' WHERE donation_id = p_donation_id;

            UPDATE blood_components
            SET status = 'AVAILABLE',
                blood_group = NVL(v_group, blood_group)
            WHERE status = 'QUARANTINED'
              AND component_id IN (SELECT child_component_id FROM component_lineage
                                   WHERE parent_donation_id = p_donation_id);

            UPDATE donors SET blood_group = v_group
            WHERE donor_id = v_donor AND blood_group IS NULL AND v_group IS NOT NULL;

            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

    -- ------------------------------------------------------------------
    -- Handles one bag affected by a safety cascade, according to its state:
    --   still in stock (QUARANTINED/AVAILABLE/RESERVED) -> discard it
    --       (or only quarantine it when p_quarantine_only: the donor's
    --       EARLIER donations, fridge excursions, reaction trace-backs;
    --       the admin then decides whether to destroy it)
    --   ISSUED (handed over, not yet used)              -> recall it
    --   TRANSFUSED (already given)                      -> cannot undo:
    --       alert so the patient's doctor is notified
    -- ------------------------------------------------------------------
    PROCEDURE handle_affected_bag (p_component_id NUMBER, p_quarantine_only BOOLEAN) IS
        v_status   blood_components.status%TYPE;
        v_barcode  blood_components.barcode%TYPE;
        v_patient  VARCHAR2(200);
    BEGIN
        SELECT status, barcode INTO v_status, v_barcode
        FROM blood_components WHERE component_id = p_component_id;

        -- (a reserved or issued bag also fires TRG_BAG_WITHDRAWN, which
        --  re-opens the request and alerts the right desk)
        IF v_status IN ('QUARANTINED', 'AVAILABLE', 'RESERVED') THEN
            IF p_quarantine_only THEN
                IF v_status <> 'QUARANTINED' THEN
                    UPDATE blood_components SET status = 'QUARANTINED' WHERE component_id = p_component_id;
                END IF;
            ELSE
                UPDATE blood_components SET status = 'DISCARDED' WHERE component_id = p_component_id;
            END IF;

        ELSIF v_status = 'ISSUED' THEN
            UPDATE blood_components SET status = 'RECALLED' WHERE component_id = p_component_id;

        ELSIF v_status = 'TRANSFUSED' THEN
            SELECT p.full_name || ' (hospital no ' || p.hospital_no || ')' INTO v_patient
            FROM transfusions t JOIN patients p ON p.patient_id = t.patient_id
            WHERE t.component_id = p_component_id;
            pkg_provenance.raise_alert('PATIENT_NOTIFY', 'CRITICAL', 'COMPONENT', p_component_id,
                'Patient ' || v_patient || ' already received bag ' || v_barcode ||
                '. Notify the treating doctor for follow-up testing.', 'ADMIN');
        END IF;
    END;

    -- ------------------------------------------------------------------
    -- LOOK-BACK: a donation tested POSITIVE for an infection.
    -- ------------------------------------------------------------------
    PROCEDURE lookback_donation (p_donation_id NUMBER, p_test_code VARCHAR2) IS
        v_infectious test_types.is_infectious%TYPE;
        v_code       donations.donation_code%TYPE;
        v_donor      donations.donor_id%TYPE;
        v_donor_name donors.full_name%TYPE;
        v_affected   NUMBER := 0;
    BEGIN
        SELECT is_infectious INTO v_infectious FROM test_types WHERE test_code = p_test_code;
        IF v_infectious <> 'Y' THEN
            RETURN;
        END IF;

        SELECT d.donation_code, d.donor_id, dn.full_name INTO v_code, v_donor, v_donor_name
        FROM donations d JOIN donors dn ON dn.donor_id = d.donor_id
        WHERE d.donation_id = p_donation_id;

        pkg_provenance.begin_cascade('LOOKBACK',
            'Positive ' || p_test_code || ' result on donation ' || v_code);
        BEGIN
            -- 1. the donation itself is rejected
            UPDATE donations SET status = 'REJECTED'
            WHERE donation_id = p_donation_id AND status IN ('COLLECTED', 'SEPARATED', 'CLEARED');

            -- 2. every bag made from it, including pooled and split bags further down the lineage
            FOR b IN (WITH tree (component_id) AS (
                          SELECT child_component_id FROM component_lineage
                          WHERE parent_donation_id = p_donation_id
                          UNION ALL
                          SELECT l.child_component_id
                          FROM component_lineage l JOIN tree t ON l.parent_component_id = t.component_id)
                      SELECT DISTINCT component_id FROM tree) LOOP
                handle_affected_bag(b.component_id, FALSE);
                v_affected := v_affected + 1;
            END LOOP;

            -- 3. the donor may never donate again
            UPDATE donors SET eligibility_status = 'PERM_DEFERRED', deferred_until = NULL
            WHERE donor_id = v_donor AND eligibility_status <> 'PERM_DEFERRED';

            -- 4. look-back on the donor's EARLIER donations: their bags are
            --    quarantined until investigated; patients who got them are flagged
            FOR b IN (WITH tree (component_id) AS (
                          SELECT l.child_component_id FROM component_lineage l
                          JOIN donations d ON d.donation_id = l.parent_donation_id
                          WHERE d.donor_id = v_donor AND d.donation_id <> p_donation_id
                          UNION ALL
                          SELECT l.child_component_id
                          FROM component_lineage l JOIN tree t ON l.parent_component_id = t.component_id)
                      SELECT DISTINCT component_id FROM tree) LOOP
                handle_affected_bag(b.component_id, TRUE);
                v_affected := v_affected + 1;
            END LOOP;

            pkg_provenance.raise_alert('LOOKBACK', 'CRITICAL', 'DONATION', p_donation_id,
                'Donor ' || v_donor_name || ': positive ' || p_test_code || ' on donation ' || v_code ||
                '. ' || v_affected || ' bag(s) affected; donor permanently deferred.', 'LAB_OFFICER');

            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

    -- ------------------------------------------------------------------
    -- CROSSMATCH APPROVED: reserve the bag; when enough bags are reserved
    -- for the request, the request becomes APPROVED.
    -- ------------------------------------------------------------------
    PROCEDURE reserve_for_crossmatch (p_crossmatch_id NUMBER) IS
        v_request  NUMBER;
        v_comp     NUMBER;
        v_needed   NUMBER;
        v_reserved NUMBER;
        v_rstatus  transfusion_requests.status%TYPE;
    BEGIN
        SELECT request_id, component_id INTO v_request, v_comp
        FROM crossmatches WHERE crossmatch_id = p_crossmatch_id;

        pkg_provenance.begin_cascade('CROSSMATCH_APPROVED',
            'Crossmatch ' || p_crossmatch_id || ' approved for request ' || v_request);
        BEGIN
            UPDATE blood_components SET status = 'RESERVED'
            WHERE component_id = v_comp AND status = 'AVAILABLE';

            SELECT units_requested, status INTO v_needed, v_rstatus
            FROM transfusion_requests WHERE request_id = v_request;

            SELECT COUNT(*) INTO v_reserved
            FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
            WHERE x.request_id = v_request AND x.approval_status = 'APPROVED' AND c.status = 'RESERVED';

            IF v_rstatus = 'CROSSMATCHING' AND v_reserved >= v_needed THEN
                UPDATE transfusion_requests SET status = 'APPROVED' WHERE request_id = v_request;
            END IF;

            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

    -- ------------------------------------------------------------------
    -- TRANSFUSION RECORDED: the bag is used up; when every requested unit
    -- has been transfused, the request is COMPLETED.
    -- ------------------------------------------------------------------
    PROCEDURE complete_transfusion (p_transfusion_id NUMBER) IS
        v_request NUMBER;
        v_comp    NUMBER;
        v_needed  NUMBER;
        v_given   NUMBER;
        v_rstatus transfusion_requests.status%TYPE;
    BEGIN
        SELECT request_id, component_id INTO v_request, v_comp
        FROM transfusions WHERE transfusion_id = p_transfusion_id;

        pkg_provenance.begin_cascade('TRANSFUSION_RECORDED',
            'Transfusion ' || p_transfusion_id || ' recorded for request ' || v_request);
        BEGIN
            UPDATE blood_components SET status = 'TRANSFUSED'
            WHERE component_id = v_comp AND status = 'ISSUED';

            SELECT units_requested, status INTO v_needed, v_rstatus
            FROM transfusion_requests WHERE request_id = v_request;
            SELECT COUNT(*) INTO v_given FROM transfusions WHERE request_id = v_request;

            IF v_rstatus = 'DELIVERED' AND v_given >= v_needed THEN
                UPDATE transfusion_requests SET status = 'COMPLETED' WHERE request_id = v_request;
            END IF;

            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

    -- ------------------------------------------------------------------
    -- BAG WITHDRAWN: a bag promised to a patient is pulled back, by a
    -- person (e.g. the lab re-quarantines it) or by another cascade.
    --   RESERVED -> anything but ISSUED : the request loses a matched bag,
    --       goes back to CROSSMATCHING and the lab is asked to rematch
    --   ISSUED   -> RECALLED            : the bag is already on the ward,
    --       the front desk must get it back before it is transfused
    -- The reason of the action that caused it is copied into the alert.
    -- ------------------------------------------------------------------
    PROCEDURE withdraw_bag (p_component_id NUMBER, p_old_status VARCHAR2, p_new_status VARCHAR2) IS
        v_request NUMBER;
        v_rstatus transfusion_requests.status%TYPE;
        v_barcode blood_components.barcode%TYPE;
        v_why     change_context.reason%TYPE := pkg_provenance.current_reason;
    BEGIN
        SELECT MAX(request_id) INTO v_request FROM crossmatches
        WHERE component_id = p_component_id AND approval_status = 'APPROVED';
        IF v_request IS NULL THEN
            RETURN;
        END IF;
        SELECT status INTO v_rstatus FROM transfusion_requests WHERE request_id = v_request;
        IF v_rstatus IN ('CANCELLED', 'COMPLETED') THEN
            RETURN;                      -- nobody is waiting for this bag any more
        END IF;
        SELECT barcode INTO v_barcode FROM blood_components WHERE component_id = p_component_id;

        pkg_provenance.begin_cascade('BAG_WITHDRAWN',
            'Bag ' || v_barcode || ' ' || p_old_status || ' -> ' || p_new_status ||
            NVL2(v_why, ' (' || v_why || ')', ''));
        BEGIN
            IF p_old_status = 'RESERVED' THEN
                IF v_rstatus = 'APPROVED' THEN
                    UPDATE transfusion_requests SET status = 'CROSSMATCHING' WHERE request_id = v_request;
                END IF;
                pkg_provenance.raise_alert('CROSSMATCH_INVALID', 'WARNING', 'REQUEST', v_request,
                    'Reserved bag ' || v_barcode || ' was withdrawn (' || p_new_status ||
                    '); request ' || v_request || ' needs a new crossmatch. Cause: ' ||
                    NVL(v_why, 'not given'), 'LAB_OFFICER');
            ELSE
                pkg_provenance.raise_alert('RECALL', 'CRITICAL', 'COMPONENT', p_component_id,
                    'RECALL: bag ' || v_barcode || ' (request ' || v_request ||
                    ') was issued but must NOT be transfused. Return it to the lab. Cause: ' ||
                    NVL(v_why, 'not given'), 'FRONT_DESK');
            END IF;
            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;


    -- ------------------------------------------------------------------
    -- A pooled or split bag is made only from CLEARED bags, so it inherits
    -- their clearance straight away (new bags always start QUARANTINED).
    -- ------------------------------------------------------------------
    PROCEDURE inherit_clearance (p_component_id NUMBER, p_how VARCHAR2) IS
        v_barcode blood_components.barcode%TYPE;
    BEGIN
        SELECT barcode INTO v_barcode FROM blood_components WHERE component_id = p_component_id;
        pkg_provenance.begin_cascade('INHERIT_CLEARANCE',
            v_barcode || ' made by ' || p_how || ' from cleared bags');
        BEGIN
            UPDATE blood_components SET status = 'AVAILABLE'
            WHERE component_id = p_component_id AND status = 'QUARANTINED';
            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

    -- ------------------------------------------------------------------
    -- FRIDGE EXCURSION: a reading outside the unit's allowed range.
    -- The reading may be entered long after it happened (a data logger is
    -- downloaded the next morning), so "which bags were inside?" is
    -- answered from provenance, not from where the bags are now:
    --   * CUSTODY_LOG tells which bags were in this unit at reading_time
    --   * AUDIT_STATUS_HISTORY tells each bag's state at reading_time; a
    --     bag that was already ISSUED had left the fridge -> not affected
    -- Bags made later from an affected bag (pool/split) are affected too.
    -- ------------------------------------------------------------------
    PROCEDURE temperature_excursion (p_reading_id NUMBER) IS
        v_unit     storage_units.unit_code%TYPE;
        v_unit_id  NUMBER;
        v_min      NUMBER;
        v_max      NUMBER;
        v_temp     NUMBER;
        v_time     TIMESTAMP WITH TIME ZONE;
        v_affected NUMBER := 0;
    BEGIN
        SELECT r.unit_id, u.unit_code, u.min_temp_c, u.max_temp_c, r.temperature_c, r.reading_time
        INTO v_unit_id, v_unit, v_min, v_max, v_temp, v_time
        FROM temperature_readings r JOIN storage_units u ON u.unit_id = r.unit_id
        WHERE r.reading_id = p_reading_id;
        IF v_temp BETWEEN v_min AND v_max THEN
            RETURN;
        END IF;

        pkg_provenance.begin_cascade('TEMP_EXCURSION',
            'Unit ' || v_unit || ' read ' || TO_CHAR(v_temp, 'FM990.0') || ' C at ' ||
            TO_CHAR(v_time, 'YYYY-MM-DD HH24:MI:SS') || ' (allowed ' || v_min || ' to ' || v_max || ' C)');
        BEGIN
            FOR b IN (
                WITH stays AS (               -- every stay of every bag in a unit
                    SELECT component_id, to_unit_id AS unit_id, moved_at AS entered_at,
                           LEAD(moved_at) OVER (PARTITION BY component_id ORDER BY moved_at, custody_id) AS left_at
                    FROM custody_log),
                inside AS (                   -- in this unit, and still in stock, at that moment
                    SELECT s.component_id FROM stays s
                    WHERE s.unit_id = v_unit_id
                      AND s.entered_at <= v_time AND (s.left_at IS NULL OR s.left_at > v_time)
                      AND (SELECT MAX(h.to_status) KEEP (DENSE_RANK LAST ORDER BY h.changed_at, h.history_id)
                           FROM audit_status_history h
                           WHERE h.entity_type = 'COMPONENT' AND h.entity_id = s.component_id
                             AND h.changed_at <= v_time) IN ('QUARANTINED', 'AVAILABLE', 'RESERVED')),
                tree (component_id) AS (      -- plus anything made from them afterwards
                    SELECT component_id FROM inside
                    UNION ALL
                    SELECT l.child_component_id FROM component_lineage l
                    JOIN tree t ON l.parent_component_id = t.component_id)
                SELECT DISTINCT component_id FROM tree) LOOP
                handle_affected_bag(b.component_id, TRUE);
                v_affected := v_affected + 1;
            END LOOP;

            pkg_provenance.raise_alert('TEMP_EXCURSION', 'CRITICAL', 'STORAGE_UNIT', v_unit_id,
                'Unit ' || v_unit || ' was at ' || TO_CHAR(v_temp, 'FM990.0') || ' C at ' ||
                TO_CHAR(v_time, 'YYYY-MM-DD HH24:MI:SS') || '. ' || v_affected ||
                ' bag(s) were inside: stock quarantined for admin review, issued bags recalled.',
                'LAB_OFFICER');
            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

    -- ------------------------------------------------------------------
    -- REACTION TRACE-BACK: a patient had a serious reaction. Walk the
    -- lineage UP from the transfused bag (through pools and splits) to
    -- every source donation and donor:
    --   * the reaction goes UNDER_INVESTIGATION
    --   * INFECTION: every contributing donor is deferred meanwhile
    --   * every other bag from those donations: in stock -> quarantined,
    --     issued -> recalled, transfused -> that patient is flagged too
    -- ------------------------------------------------------------------
    PROCEDURE reaction_traceback (p_reaction_id NUMBER) IS
        v_type     adverse_reactions.reaction_type%TYPE;
        v_severity adverse_reactions.severity%TYPE;
        v_comp     NUMBER;
        v_barcode  blood_components.barcode%TYPE;
        v_patient  patients.full_name%TYPE;
        v_sources  VARCHAR2(2000);
        v_count    NUMBER := 0;
    BEGIN
        SELECT r.reaction_type, r.severity, t.component_id, c.barcode, p.full_name
        INTO v_type, v_severity, v_comp, v_barcode, v_patient
        FROM adverse_reactions r
        JOIN transfusions t     ON t.transfusion_id = r.transfusion_id
        JOIN blood_components c ON c.component_id = t.component_id
        JOIN patients p         ON p.patient_id = t.patient_id
        WHERE r.reaction_id = p_reaction_id;

        IF v_type NOT IN ('INFECTION', 'HEMOLYTIC') AND v_severity NOT IN ('SEVERE', 'FATAL') THEN
            RETURN;                          -- mild reactions are only recorded
        END IF;

        pkg_provenance.begin_cascade('REACTION_TRACEBACK',
            v_severity || ' ' || v_type || ' reaction of ' || v_patient || ' to bag ' || v_barcode);
        BEGIN
            UPDATE adverse_reactions SET investigation_status = 'UNDER_INVESTIGATION'
            WHERE reaction_id = p_reaction_id AND investigation_status = 'OPEN';

            FOR d IN (
                WITH up (component_id) AS (   -- the bag and every bag it was made from
                    SELECT v_comp FROM dual
                    UNION ALL
                    SELECT l.parent_component_id FROM component_lineage l
                    JOIN up u ON l.child_component_id = u.component_id
                    WHERE l.parent_component_id IS NOT NULL)
                SELECT DISTINCT dn.donation_id, dn.donation_code, dn.donor_id, o.full_name AS donor_name
                FROM up
                JOIN component_lineage l ON l.child_component_id = up.component_id AND l.parent_donation_id IS NOT NULL
                JOIN donations dn ON dn.donation_id = l.parent_donation_id
                JOIN donors o     ON o.donor_id = dn.donor_id
                ORDER BY dn.donation_code) LOOP

                v_sources := v_sources || CASE WHEN v_sources IS NOT NULL THEN ', ' END ||
                             d.donation_code || ' (' || d.donor_name || ')';

                IF v_type = 'INFECTION' THEN
                    UPDATE donors
                    SET eligibility_status = 'TEMP_DEFERRED', deferred_until = TRUNC(SYSDATE) + 180
                    WHERE donor_id = d.donor_id AND eligibility_status = 'ELIGIBLE';
                END IF;

                -- every other bag made from this donation, at any depth
                FOR b IN (WITH down (component_id) AS (
                              SELECT child_component_id FROM component_lineage WHERE parent_donation_id = d.donation_id
                              UNION ALL
                              SELECT l.child_component_id FROM component_lineage l
                              JOIN down t ON l.parent_component_id = t.component_id)
                          SELECT DISTINCT component_id FROM down WHERE component_id <> v_comp) LOOP
                    handle_affected_bag(b.component_id, TRUE);
                    v_count := v_count + 1;
                END LOOP;
            END LOOP;

            pkg_provenance.raise_alert('TRACEBACK', 'CRITICAL', 'REACTION', p_reaction_id,
                'Reaction of ' || v_patient || ' to ' || v_barcode || ' traced to: ' || NVL(v_sources, 'no donation') ||
                CASE WHEN v_type = 'INFECTION' THEN '. Donors deferred pending investigation' END ||
                '. ' || v_count || ' related bag(s) checked.', 'LAB_OFFICER');
            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

    -- ------------------------------------------------------------------
    -- EMERGENCY RELEASE: blood was issued without a finished crossmatch.
    -- The lab must do the crossmatch afterwards and the admin must review.
    -- ------------------------------------------------------------------
    PROCEDURE emergency_followup (p_request_id NUMBER) IS
        v_patient patients.full_name%TYPE;
        v_bags    VARCHAR2(1000);
        v_why     change_context.reason%TYPE := pkg_provenance.current_reason;
    BEGIN
        SELECT p.full_name INTO v_patient
        FROM transfusion_requests r JOIN patients p ON p.patient_id = r.patient_id
        WHERE r.request_id = p_request_id;
        SELECT LISTAGG(c.barcode, ', ') WITHIN GROUP (ORDER BY c.barcode) INTO v_bags
        FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
        WHERE x.request_id = p_request_id AND x.lab_result = 'NOT_DONE';

        pkg_provenance.begin_cascade('EMERGENCY_FOLLOWUP',
            'Request ' || p_request_id || ' issued without crossmatch: ' || NVL(v_why, 'no reason'));
        BEGIN
            pkg_provenance.raise_alert('EMERGENCY_FOLLOWUP', 'WARNING', 'REQUEST', p_request_id,
                'Emergency release for ' || v_patient || ' (bags ' || NVL(v_bags, '-') ||
                '): do the crossmatch now and record it.', 'LAB_OFFICER');
            pkg_provenance.raise_alert('EMERGENCY_FOLLOWUP', 'INFO', 'REQUEST', p_request_id,
                'Review emergency release for ' || v_patient || '. Reason given: ' || NVL(v_why, '-'), 'ADMIN');
            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

    -- ------------------------------------------------------------------
    -- DONOR HOLD: the lab quarantined a bag because of a problem with the
    -- donor's blood (test related). Every other bag that came from the same
    -- donor(s) - any donation, including split and pooled bags - is
    -- quarantined too (issued ones recalled, given ones flagged) until the
    -- admin decides. Walks the lineage UP to the donors, then DOWN again.
    -- ------------------------------------------------------------------
    PROCEDURE donor_hold (p_component_id NUMBER, p_reason VARCHAR2) IS
        v_barcode  blood_components.barcode%TYPE;
        v_donors   VARCHAR2(1000);
        v_affected NUMBER := 0;
    BEGIN
        SELECT barcode INTO v_barcode FROM blood_components WHERE component_id = p_component_id;

        pkg_provenance.begin_cascade('DONOR_HOLD',
            'Bag ' || v_barcode || ' quarantined for a donor problem: ' || p_reason);
        BEGIN
            FOR b IN (WITH up (comp_id, don_id) AS (
                          SELECT parent_component_id, parent_donation_id FROM component_lineage
                          WHERE child_component_id = p_component_id
                          UNION ALL
                          SELECT l.parent_component_id, l.parent_donation_id
                          FROM component_lineage l JOIN up u ON l.child_component_id = u.comp_id),
                      donors_of_bag AS (
                          SELECT DISTINCT d.donor_id FROM up JOIN donations d ON d.donation_id = up.don_id),
                      down (component_id) AS (
                          SELECT l.child_component_id FROM component_lineage l
                          JOIN donations d ON d.donation_id = l.parent_donation_id
                          WHERE d.donor_id IN (SELECT donor_id FROM donors_of_bag)
                          UNION ALL
                          SELECT l.child_component_id
                          FROM component_lineage l JOIN down t ON l.parent_component_id = t.component_id)
                      SELECT DISTINCT c.component_id FROM down x
                      JOIN blood_components c ON c.component_id = x.component_id
                      WHERE c.component_id <> p_component_id
                        AND c.status IN ('AVAILABLE', 'RESERVED', 'ISSUED', 'TRANSFUSED')) LOOP
                handle_affected_bag(b.component_id, TRUE);
                v_affected := v_affected + 1;
            END LOOP;

            SELECT LISTAGG(DISTINCT dn.full_name, ', ') WITHIN GROUP (ORDER BY dn.full_name) INTO v_donors
            FROM component_lineage l
            JOIN donations d ON d.donation_id = l.parent_donation_id
            JOIN donors dn ON dn.donor_id = d.donor_id
            WHERE l.child_component_id IN (
                SELECT p_component_id FROM dual
                UNION ALL
                SELECT parent_component_id FROM component_lineage
                START WITH child_component_id = p_component_id
                CONNECT BY PRIOR parent_component_id = child_component_id);

            pkg_provenance.raise_alert('DONOR_HOLD', 'WARNING', 'COMPONENT', p_component_id,
                'Bag ' || v_barcode || ' was quarantined for a donor problem (' || p_reason || '). ' ||
                v_affected || ' other bag(s) from donor ' || NVL(v_donors, '?') ||
                ' were also quarantined. Decide whether to release or discard them.', 'ADMIN');
            pkg_provenance.end_cascade;
        EXCEPTION WHEN OTHERS THEN
            pkg_provenance.end_cascade;
            RAISE;
        END;
    END;

END pkg_cascade;
/
SHOW ERRORS PACKAGE BODY pkg_cascade

-- ---------------------------------------------------------------------
-- TRG_TEST_CLEARANCE: after test results are entered, check whether the
-- donation can be cleared.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_test_clearance
FOR INSERT OR UPDATE OF result ON lab_tests
COMPOUND TRIGGER
    TYPE t_ids IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    g_donations t_ids;

    AFTER EACH ROW IS
    BEGIN
        IF :NEW.result IN ('NEGATIVE', 'DONE') THEN
            g_donations(:NEW.donation_id) := :NEW.donation_id;   -- keyed by id = no duplicates
        END IF;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
        v_id PLS_INTEGER := g_donations.FIRST;
    BEGIN
        WHILE v_id IS NOT NULL LOOP
            pkg_cascade.clear_donation(v_id);
            v_id := g_donations.NEXT(v_id);
        END LOOP;
    END AFTER STATEMENT;
END trg_test_clearance;
/

-- ---------------------------------------------------------------------
-- TRG_LAB_POSITIVE_LOOKBACK: a result becomes POSITIVE -> look-back.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_lab_positive_lookback
FOR INSERT OR UPDATE OF result ON lab_tests
COMPOUND TRIGGER
    TYPE t_ids   IS TABLE OF NUMBER       INDEX BY PLS_INTEGER;
    TYPE t_codes IS TABLE OF VARCHAR2(10) INDEX BY PLS_INTEGER;
    g_donations t_ids;
    g_tests     t_codes;

    AFTER EACH ROW IS
    BEGIN
        IF :NEW.result = 'POSITIVE' AND (INSERTING OR :OLD.result <> 'POSITIVE') THEN
            g_donations(g_donations.COUNT + 1) := :NEW.donation_id;
            g_tests(g_tests.COUNT + 1)         := :NEW.test_code;
        END IF;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_donations.COUNT LOOP
            pkg_cascade.lookback_donation(g_donations(i), g_tests(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_lab_positive_lookback;
/

-- ---------------------------------------------------------------------
-- TRG_CROSSMATCH_APPROVAL: the lab officer pressed "Approve".
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_crossmatch_approval
FOR UPDATE OF approval_status ON crossmatches
COMPOUND TRIGGER
    TYPE t_ids IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    g_approved t_ids;

    AFTER EACH ROW IS
    BEGIN
        IF :NEW.approval_status = 'APPROVED' AND :OLD.approval_status <> 'APPROVED' THEN
            g_approved(g_approved.COUNT + 1) := :NEW.crossmatch_id;
        END IF;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_approved.COUNT LOOP
            pkg_cascade.reserve_for_crossmatch(g_approved(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_crossmatch_approval;
/

-- ---------------------------------------------------------------------
-- TRG_TRANSFUSION_COMPLETE: the front desk recorded a transfusion.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_transfusion_complete
FOR INSERT ON transfusions
COMPOUND TRIGGER
    TYPE t_ids IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    g_new t_ids;

    AFTER EACH ROW IS
    BEGIN
        g_new(g_new.COUNT + 1) := :NEW.transfusion_id;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_new.COUNT LOOP
            pkg_cascade.complete_transfusion(g_new(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_transfusion_complete;
/

-- ---------------------------------------------------------------------
-- TRG_BAG_WITHDRAWN: a reserved bag left the reservation without being
-- issued, or an issued bag was recalled.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_bag_withdrawn
FOR UPDATE OF status ON blood_components
COMPOUND TRIGGER
    TYPE t_ids  IS TABLE OF NUMBER       INDEX BY PLS_INTEGER;
    TYPE t_stat IS TABLE OF VARCHAR2(20) INDEX BY PLS_INTEGER;
    g_ids t_ids;
    g_old t_stat;
    g_new t_stat;

    AFTER EACH ROW IS
    BEGIN
        IF (:OLD.status = 'RESERVED' AND :NEW.status <> 'ISSUED')
           OR (:OLD.status = 'ISSUED' AND :NEW.status = 'RECALLED') THEN
            g_ids(g_ids.COUNT + 1) := :NEW.component_id;
            g_old(g_old.COUNT + 1) := :OLD.status;
            g_new(g_new.COUNT + 1) := :NEW.status;
        END IF;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_ids.COUNT LOOP
            pkg_cascade.withdraw_bag(g_ids(i), g_old(i), g_new(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_bag_withdrawn;
/

-- ---------------------------------------------------------------------
-- TRG_TEMP_EXCURSION: a temperature reading outside the unit's range.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_temp_excursion
FOR INSERT ON temperature_readings
COMPOUND TRIGGER
    TYPE t_ids IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    g_new t_ids;

    AFTER EACH ROW IS
    BEGIN
        g_new(g_new.COUNT + 1) := :NEW.reading_id;   -- the range is checked in the cascade
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_new.COUNT LOOP
            pkg_cascade.temperature_excursion(g_new(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_temp_excursion;
/

-- ---------------------------------------------------------------------
-- TRG_REACTION_TRACEBACK: a transfusion reaction was reported.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_reaction_traceback
FOR INSERT ON adverse_reactions
COMPOUND TRIGGER
    TYPE t_ids IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    g_new t_ids;

    AFTER EACH ROW IS
    BEGIN
        g_new(g_new.COUNT + 1) := :NEW.reaction_id;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_new.COUNT LOOP
            pkg_cascade.reaction_traceback(g_new(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_reaction_traceback;
/

-- ---------------------------------------------------------------------
-- TRG_EMERGENCY_RELEASE: a request jumped to ISSUED without the normal
-- APPROVED step (emergency release).
-- ---------------------------------------------------------------------
CREATE OR REPLACE TRIGGER trg_emergency_release
FOR UPDATE OF status ON transfusion_requests
COMPOUND TRIGGER
    TYPE t_ids IS TABLE OF NUMBER INDEX BY PLS_INTEGER;
    g_req t_ids;

    AFTER EACH ROW IS
    BEGIN
        IF :NEW.status = 'ISSUED' AND :OLD.status IN ('REQUESTED', 'SAMPLE_COLLECTED', 'NO_MATCH') THEN
            g_req(g_req.COUNT + 1) := :NEW.request_id;
        END IF;
    END AFTER EACH ROW;

    AFTER STATEMENT IS
    BEGIN
        FOR i IN 1 .. g_req.COUNT LOOP
            pkg_cascade.emergency_followup(g_req(i));
        END LOOP;
    END AFTER STATEMENT;
END trg_emergency_release;
/
