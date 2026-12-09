/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/packages/04_provenance_recorder.sql
   Purpose : PKG_PROVENANCE - the provenance engine every trigger and
             procedure uses to record WHO, WHY and WHAT CAUSED each change.
   Run as  : BLOODBANK (called by database/install.sql)

   Main ideas
   ----------
   * set_context(staff, action, reason) starts every action: one
     CHANGE_CONTEXT row, remembered for the rest of the transaction.
   * Triggers stamp their rows with current_context_id. A change made with
     plain SQL (no context) gets an "UNATTRIBUTED_DIRECT_SQL" context, so
     even edits outside the app leave a trace.
   * begin_automatic / end_automatic wrap the database's own follow-ups:
     a CHILD context (role SYSTEM) pointing at the action that caused it.
   * log_change writes AUDIT_LOG with a SHA-256 hash chain;
     verify_audit_chain finds the first row that was tampered with.
   * check_transition enforces STATUS_RULES; log_status writes STATUS_HISTORY.
   * generate_audit_triggers writes one audit trigger per business table
     from the data dictionary.
   * reconstruct_as_of rebuilds any row as it was at a past moment.
   ====================================================================== */

PROMPT --- 04: PKG_PROVENANCE

CREATE OR REPLACE PACKAGE pkg_provenance AS
    -- who and why
    PROCEDURE set_context (p_staff_id NUMBER, p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE set_system_context (p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE end_context;
    FUNCTION  current_context_id RETURN NUMBER;
    FUNCTION  current_role       RETURN VARCHAR2;
    FUNCTION  current_staff_id   RETURN NUMBER;
    FUNCTION  current_reason     RETURN VARCHAR2;

    -- the database's own follow-ups
    PROCEDURE begin_automatic (p_action VARCHAR2, p_reason VARCHAR2);
    PROCEDURE end_automatic;

    -- writers used by the triggers
    PROCEDURE log_change (p_table VARCHAR2, p_row_pk VARCHAR2, p_operation VARCHAR2, p_old CLOB, p_new CLOB);
    PROCEDURE check_transition (p_entity VARCHAR2, p_from VARCHAR2, p_to VARCHAR2);
    PROCEDURE log_status (p_entity VARCHAR2, p_entity_id NUMBER, p_from VARCHAR2, p_to VARCHAR2);
    PROCEDURE raise_alert (p_severity VARCHAR2, p_target_role VARCHAR2, p_entity VARCHAR2,
                           p_entity_id NUMBER, p_message VARCHAR2);

    -- sign-ins to the web app (a CHANGE_CONTEXT row each)
    PROCEDURE log_sign_in (p_staff_id NUMBER, p_username VARCHAR2, p_ok BOOLEAN);

    -- generator, time travel, tamper check
    PROCEDURE generate_audit_triggers;
    FUNCTION  reconstruct_as_of (p_table VARCHAR2, p_row_pk VARCHAR2, p_as_of TIMESTAMP WITH TIME ZONE) RETURN CLOB;
    FUNCTION  row_digest (p_prev VARCHAR2, p_context NUMBER, p_table VARCHAR2, p_row_pk VARCHAR2,
                          p_operation VARCHAR2, p_old CLOB, p_new CLOB) RETURN VARCHAR2;
    -- 0 = chain intact; otherwise the audit_id of the first broken row
    FUNCTION  verify_audit_chain RETURN NUMBER;
END pkg_provenance;
/
SHOW ERRORS PACKAGE pkg_provenance

CREATE OR REPLACE PACKAGE BODY pkg_provenance AS

    TYPE t_frame IS RECORD (context_id NUMBER, staff_id NUMBER, acting_role VARCHAR2(20),
                            reason VARCHAR2(400), txn_id VARCHAR2(100));
    TYPE t_stack IS TABLE OF t_frame INDEX BY PLS_INTEGER;
    g_cur   t_frame;
    g_stack t_stack;

    -- The 10 business tables that get an audit trigger (STATUS_RULES and
    -- CHARGE_RATES are reference data, not edited by the application).
    c_audited CONSTANT SYS.ODCIVARCHAR2LIST := SYS.ODCIVARCHAR2LIST(
        'STAFF', 'DONORS', 'PATIENTS', 'STORAGE_UNITS', 'DONATIONS', 'BLOOD_BAGS',
        'BLOOD_REQUESTS', 'CROSSMATCHES', 'TRANSFUSIONS', 'PAYMENTS');
    c_secret CONSTANT VARCHAR2(30) := 'PASSWORD_HASH';

    FUNCTION txn RETURN VARCHAR2 IS
    BEGIN
        RETURN DBMS_TRANSACTION.LOCAL_TRANSACTION_ID;
    END;

    PROCEDURE open_context (p_parent NUMBER, p_staff NUMBER, p_role VARCHAR2,
                            p_action VARCHAR2, p_reason VARCHAR2, p_auto CHAR) IS
    BEGIN
        INSERT INTO change_context (parent_context_id, staff_id, acting_role, action_name, reason, is_automatic)
        VALUES (p_parent, p_staff, p_role, p_action, p_reason, p_auto)
        RETURNING context_id INTO g_cur.context_id;
        g_cur.staff_id    := p_staff;
        g_cur.acting_role := p_role;
        g_cur.reason      := p_reason;
        g_cur.txn_id      := txn;
    END;

    -- ------------------------------------------------------------------ who and why
    PROCEDURE set_context (p_staff_id NUMBER, p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL) IS
        v_role   staff.staff_role%TYPE;
        v_active staff.is_active%TYPE;
        v_user   staff.username%TYPE;
    BEGIN
        BEGIN
            SELECT staff_role, is_active, username INTO v_role, v_active, v_user
            FROM staff WHERE staff_id = p_staff_id;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20101, 'Unknown staff member ' || p_staff_id);
        END;
        IF v_active <> 'Y' THEN
            RAISE_APPLICATION_ERROR(-20102, 'The account ' || v_user || ' is disabled');
        END IF;
        g_stack.DELETE;
        DBMS_SESSION.SET_IDENTIFIER(v_user);
        open_context(NULL, p_staff_id, v_role, p_action, TRIM(p_reason), 'N');
    END;

    PROCEDURE set_system_context (p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL) IS
    BEGIN
        g_stack.DELETE;
        DBMS_SESSION.SET_IDENTIFIER('SYSTEM');
        open_context(NULL, NULL, 'SYSTEM', p_action, p_reason, 'N');
    END;

    PROCEDURE end_context IS
    BEGIN
        g_cur := NULL;
        g_stack.DELETE;
        DBMS_SESSION.CLEAR_IDENTIFIER;
    END;

    -- A context belongs to one transaction. No context = the change was made
    -- with plain SQL, outside the application: record that too.
    FUNCTION current_context_id RETURN NUMBER IS
    BEGIN
        IF g_cur.context_id IS NULL OR NVL(g_cur.txn_id, '-') <> NVL(txn, '?') THEN
            g_stack.DELETE;
            open_context(NULL, NULL, NULL, 'UNATTRIBUTED_DIRECT_SQL',
                         'Changed with plain SQL, not through the application', 'N');
        END IF;
        RETURN g_cur.context_id;
    END;

    FUNCTION current_role RETURN VARCHAR2 IS
        v NUMBER := current_context_id;
    BEGIN
        RETURN g_cur.acting_role;
    END;

    FUNCTION current_staff_id RETURN NUMBER IS
        v NUMBER := current_context_id;
    BEGIN
        RETURN g_cur.staff_id;
    END;

    FUNCTION current_reason RETURN VARCHAR2 IS
        v NUMBER := current_context_id;
    BEGIN
        RETURN g_cur.reason;
    END;

    -- ------------------------------------------------------------------ automatic follow-ups
    PROCEDURE begin_automatic (p_action VARCHAR2, p_reason VARCHAR2) IS
        v_parent NUMBER := current_context_id;
    BEGIN
        g_stack(g_stack.COUNT + 1) := g_cur;
        open_context(v_parent, g_cur.staff_id, 'SYSTEM', p_action, p_reason, 'Y');
    END;

    PROCEDURE end_automatic IS
    BEGIN
        IF g_stack.COUNT > 0 THEN
            g_cur := g_stack(g_stack.COUNT);
            g_stack.DELETE(g_stack.COUNT);
        END IF;
    END;

    -- ------------------------------------------------------------------ audit log + hash chain
    FUNCTION row_digest (p_prev VARCHAR2, p_context NUMBER, p_table VARCHAR2, p_row_pk VARCHAR2,
                         p_operation VARCHAR2, p_old CLOB, p_new CLOB) RETURN VARCHAR2 IS
        v_hash VARCHAR2(64);
    BEGIN
        SELECT LOWER(RAWTOHEX(STANDARD_HASH(
                   NVL(p_prev, 'GENESIS') || '|' || p_context || '|' || p_table || '|' || p_row_pk || '|' ||
                   p_operation || '|' || DBMS_LOB.SUBSTR(p_old, 1800, 1) || '|' ||
                   DBMS_LOB.SUBSTR(p_new, 1800, 1), 'SHA256')))
        INTO v_hash FROM dual;
        RETURN v_hash;
    END;

    PROCEDURE log_change (p_table VARCHAR2, p_row_pk VARCHAR2, p_operation VARCHAR2, p_old CLOB, p_new CLOB) IS
        v_ctx  NUMBER := current_context_id;
        v_prev audit_log.row_hash%TYPE;
    BEGIN
        BEGIN
            SELECT row_hash INTO v_prev FROM audit_log ORDER BY audit_id DESC FETCH FIRST 1 ROW ONLY;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            v_prev := NULL;
        END;
        INSERT INTO audit_log (context_id, table_name, row_pk, operation, old_data, new_data, prev_hash, row_hash)
        VALUES (v_ctx, p_table, p_row_pk, p_operation, p_old, p_new, v_prev,
                row_digest(v_prev, v_ctx, p_table, p_row_pk, p_operation, p_old, p_new));
    END;

    FUNCTION verify_audit_chain RETURN NUMBER IS
        v_prev audit_log.row_hash%TYPE;
    BEGIN
        FOR r IN (SELECT * FROM audit_log ORDER BY audit_id) LOOP
            IF NVL(r.prev_hash, '-') <> NVL(v_prev, '-')
               OR r.row_hash <> row_digest(r.prev_hash, r.context_id, r.table_name, r.row_pk,
                                           r.operation, r.old_data, r.new_data) THEN
                RETURN r.audit_id;
            END IF;
            v_prev := r.row_hash;
        END LOOP;
        RETURN 0;
    END;

    -- ------------------------------------------------------------------ state rules
    PROCEDURE check_transition (p_entity VARCHAR2, p_from VARCHAR2, p_to VARCHAR2) IS
        v_role    VARCHAR2(20) := current_role;
        v_needs   status_rules.reason_required%TYPE;
        v_initial VARCHAR2(16);
    BEGIN
        IF v_role IS NULL THEN
            RAISE_APPLICATION_ERROR(-20001, 'A ' || LOWER(p_entity) ||
                                            ' state can only be changed through the application');
        END IF;
        IF p_from IS NULL THEN                       -- a new record starts in its first state
            v_initial := CASE p_entity WHEN 'DONATION' THEN 'COLLECTED' WHEN 'BAG' THEN 'IN_TESTING'
                                       ELSE 'REQUESTED' END;
            IF p_to <> v_initial THEN
                RAISE_APPLICATION_ERROR(-20004, 'A new ' || LOWER(p_entity) || ' must start as ' || v_initial);
            END IF;
            RETURN;
        END IF;
        IF p_from = p_to THEN
            RETURN;
        END IF;

        -- the admin may make any move a person may make
        SELECT MAX(reason_required) INTO v_needs
        FROM status_rules
        WHERE entity = p_entity AND from_status = p_from AND to_status = p_to
          AND (allowed_role = v_role OR (v_role = 'ADMIN' AND allowed_role <> 'SYSTEM'));
        IF v_needs IS NULL THEN
            RAISE_APPLICATION_ERROR(-20002, INITCAP(p_entity) || ' cannot go from ' || p_from || ' to ' || p_to ||
                                            ' (role ' || v_role || ')');
        END IF;
        IF v_needs = 'Y' AND g_cur.reason IS NULL THEN
            RAISE_APPLICATION_ERROR(-20003, 'Moving a ' || LOWER(p_entity) || ' from ' || p_from || ' to ' ||
                                            p_to || ' needs a reason');
        END IF;
    END;

    PROCEDURE log_status (p_entity VARCHAR2, p_entity_id NUMBER, p_from VARCHAR2, p_to VARCHAR2) IS
    BEGIN
        INSERT INTO status_history (context_id, entity, entity_id, from_status, to_status)
        VALUES (current_context_id, p_entity, p_entity_id, p_from, p_to);
    END;

    PROCEDURE raise_alert (p_severity VARCHAR2, p_target_role VARCHAR2, p_entity VARCHAR2,
                           p_entity_id NUMBER, p_message VARCHAR2) IS
    BEGIN
        INSERT INTO alerts (context_id, severity, target_role, entity, entity_id, message)
        VALUES (current_context_id, p_severity, p_target_role, p_entity, p_entity_id, SUBSTR(p_message, 1, 600));
    END;

    PROCEDURE log_sign_in (p_staff_id NUMBER, p_username VARCHAR2, p_ok BOOLEAN) IS
        v_role staff.staff_role%TYPE;
    BEGIN
        IF p_staff_id IS NOT NULL THEN
            SELECT staff_role INTO v_role FROM staff WHERE staff_id = p_staff_id;
        END IF;
        INSERT INTO change_context (staff_id, acting_role, action_name, reason)
        VALUES (p_staff_id, v_role, CASE WHEN p_ok THEN 'SIGN_IN' ELSE 'SIGN_IN_FAILED' END,
                CASE WHEN NOT p_ok THEN 'Wrong password or disabled account for "' || SUBSTR(p_username, 1, 30) || '"' END);
        COMMIT;
    END;

    -- ------------------------------------------------------------------ generator
    -- TRG_AUD_<table>: the whole row before and after each change, as JSON.
    PROCEDURE generate_audit_triggers IS
        v_new VARCHAR2(32767);
        v_old VARCHAR2(32767);
        v_pk  VARCHAR2(200);
    BEGIN
        FOR i IN 1 .. c_audited.COUNT LOOP
            v_new := NULL;
            v_old := NULL;
            FOR c IN (SELECT column_name FROM user_tab_columns
                      WHERE table_name = c_audited(i) AND column_name <> c_secret ORDER BY column_id) LOOP
                v_new := v_new || CASE WHEN v_new IS NOT NULL THEN ', ' END || '''' || c.column_name || ''' VALUE :NEW.' || c.column_name;
                v_old := v_old || CASE WHEN v_old IS NOT NULL THEN ', ' END || '''' || c.column_name || ''' VALUE :OLD.' || c.column_name;
            END LOOP;
            SELECT MIN(cc.column_name) INTO v_pk
            FROM user_constraints uc JOIN user_cons_columns cc ON cc.constraint_name = uc.constraint_name
            WHERE uc.table_name = c_audited(i) AND uc.constraint_type = 'P';

            EXECUTE IMMEDIATE
                'CREATE OR REPLACE TRIGGER trg_aud_' || LOWER(c_audited(i)) || CHR(10) ||
                'AFTER INSERT OR UPDATE OR DELETE ON ' || LOWER(c_audited(i)) || CHR(10) ||
                'FOR EACH ROW' || CHR(10) ||
                '-- Generated by pkg_provenance.generate_audit_triggers. Do not edit by hand.' || CHR(10) ||
                'DECLARE' || CHR(10) ||
                '    v_old CLOB;' || CHR(10) ||
                '    v_new CLOB;' || CHR(10) ||
                'BEGIN' || CHR(10) ||
                '    IF INSERTING OR UPDATING THEN SELECT JSON_OBJECT(' || v_new || ' RETURNING CLOB) INTO v_new FROM dual; END IF;' || CHR(10) ||
                '    IF UPDATING OR DELETING THEN SELECT JSON_OBJECT(' || v_old || ' RETURNING CLOB) INTO v_old FROM dual; END IF;' || CHR(10) ||
                '    pkg_provenance.log_change(''' || c_audited(i) || ''',' || CHR(10) ||
                '        TO_CHAR(CASE WHEN DELETING THEN :OLD.' || v_pk || ' ELSE :NEW.' || v_pk || ' END),' || CHR(10) ||
                '        CASE WHEN INSERTING THEN ''INSERT'' WHEN UPDATING THEN ''UPDATE'' ELSE ''DELETE'' END, v_old, v_new);' || CHR(10) ||
                'END;';
            DBMS_OUTPUT.PUT_LINE('Created TRG_AUD_' || c_audited(i));
        END LOOP;
    END;

    -- Every change stores the complete row after it, so a row's state at
    -- any moment is the newest entry at or before that moment.
    FUNCTION reconstruct_as_of (p_table VARCHAR2, p_row_pk VARCHAR2, p_as_of TIMESTAMP WITH TIME ZONE) RETURN CLOB IS
        v_op   audit_log.operation%TYPE;
        v_data CLOB;
    BEGIN
        SELECT operation, new_data INTO v_op, v_data
        FROM audit_log
        WHERE table_name = UPPER(p_table) AND row_pk = p_row_pk AND changed_at <= p_as_of
        ORDER BY changed_at DESC, audit_id DESC FETCH FIRST 1 ROW ONLY;
        RETURN CASE WHEN v_op = 'DELETE' THEN NULL ELSE v_data END;
    EXCEPTION WHEN NO_DATA_FOUND THEN
        RETURN NULL;
    END;

END pkg_provenance;
/
SHOW ERRORS PACKAGE BODY pkg_provenance
