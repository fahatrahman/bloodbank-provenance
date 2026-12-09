/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/packages/04_pkg_provenance.sql
   Purpose : PKG_PROVENANCE - the shared provenance engine. Every trigger
             and business procedure uses it to answer WHO, WHY and
             WHICH CASCADE for each change.
   Run as  : BLOODBANK (called by database/install.sql)

   Main ideas
   ----------
   * set_context(staff, action, reason) is called at the start of every
     business procedure. It writes one CHANGE_CONTEXT row and remembers it
     for the rest of the transaction.
   * Triggers call current_context_id to stamp their audit rows.
     If no context was set (someone changed data with plain SQL), an
     "UNATTRIBUTED" context is created automatically with the database
     user, OS user and machine, so even direct edits leave provenance.
   * begin_cascade / end_cascade open and close a CHILD context (role
     SYSTEM) whose parent is the action that caused the cascade.
   * check_transition enforces the STATUS_TRANSITIONS state machine.
   * generate_audit_triggers writes the generic audit trigger of every
     core table from the data dictionary (no hand-written copies).
   ====================================================================== */

PROMPT --- 04: PKG_PROVENANCE

CREATE OR REPLACE PACKAGE pkg_provenance AS

    -- Context management ------------------------------------------------
    PROCEDURE set_context (p_staff_id NUMBER, p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE set_system_context (p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE end_context;

    FUNCTION current_context_id RETURN NUMBER;
    FUNCTION current_role       RETURN VARCHAR2;
    FUNCTION current_staff_id   RETURN NUMBER;
    FUNCTION current_reason     RETURN VARCHAR2;

    -- Cascades -------------------------------------------------------------
    PROCEDURE begin_cascade (p_action VARCHAR2, p_reason VARCHAR2);
    PROCEDURE end_cascade;

    -- Writers used by triggers ---------------------------------------------
    PROCEDURE log_change (p_table VARCHAR2, p_row_pk VARCHAR2, p_operation VARCHAR2,
                          p_old CLOB, p_new CLOB);
    PROCEDURE check_transition (p_entity VARCHAR2, p_from VARCHAR2, p_to VARCHAR2);
    PROCEDURE log_status (p_entity VARCHAR2, p_entity_id NUMBER, p_from VARCHAR2, p_to VARCHAR2);
    PROCEDURE raise_alert (p_type VARCHAR2, p_severity VARCHAR2, p_entity_type VARCHAR2,
                           p_entity_id NUMBER, p_message VARCHAR2, p_target_role VARCHAR2);

    -- Generator --------------------------------------------------------------
    PROCEDURE generate_audit_triggers;

    -- Time travel --------------------------------------------------------------
    -- The whole row (JSON) as it was at p_as_of, rebuilt from AUDIT_LOG.
    -- NULL = the row did not exist at that moment (or was deleted).
    FUNCTION reconstruct_as_of (p_table VARCHAR2, p_row_pk VARCHAR2,
                                p_as_of TIMESTAMP WITH TIME ZONE) RETURN CLOB;

    -- Web app sign-in events -> LOGIN_AUDIT (append-only)
    PROCEDURE log_login (p_staff_id NUMBER, p_username VARCHAR2, p_event VARCHAR2,
                         p_client_ip VARCHAR2, p_user_agent VARCHAR2);

END pkg_provenance;
/
SHOW ERRORS PACKAGE pkg_provenance

CREATE OR REPLACE PACKAGE BODY pkg_provenance AS

    -- The context in force, plus a stack so cascades can nest and restore.
    TYPE t_frame IS RECORD (
        context_id  NUMBER,
        staff_id    NUMBER,
        acting_role VARCHAR2(20),
        reason      VARCHAR2(400),
        txn_id      VARCHAR2(100)
    );
    TYPE t_stack IS TABLE OF t_frame INDEX BY PLS_INTEGER;

    g_cur   t_frame;
    g_stack t_stack;

    -- The 17 core tables that get a generic audit trigger.
    -- TEMPERATURE_READINGS is left out: it is append-only sensor data.
    c_audited_tables CONSTANT SYS.ODCIVARCHAR2LIST := SYS.ODCIVARCHAR2LIST(
        'FACILITIES', 'STAFF', 'STORAGE_UNITS', 'DONORS', 'DONATIONS', 'TEST_TYPES',
        'LAB_TESTS', 'COMPONENT_TYPES', 'BLOOD_COMPONENTS', 'COMPONENT_LINEAGE',
        'PATIENTS', 'TRANSFUSION_REQUESTS', 'CROSSMATCHES', 'TRANSFUSIONS',
        'ADVERSE_REACTIONS', 'BLOOD_COMPATIBILITY', 'STATUS_TRANSITIONS');

    -- Columns never copied into the audit log.
    c_secret_column CONSTANT VARCHAR2(30) := 'PASSWORD_HASH';

    ---------------------------------------------------------------------------
    FUNCTION txn RETURN VARCHAR2 IS
    BEGIN
        RETURN DBMS_TRANSACTION.LOCAL_TRANSACTION_ID;
    END;

    PROCEDURE open_context (p_parent NUMBER, p_staff NUMBER, p_role VARCHAR2,
                            p_action VARCHAR2, p_reason VARCHAR2, p_cascade CHAR) IS
    BEGIN
        INSERT INTO change_context (parent_context_id, staff_id, acting_role, action_name, reason, is_cascade)
        VALUES (p_parent, p_staff, p_role, p_action, p_reason, p_cascade)
        RETURNING context_id INTO g_cur.context_id;
        g_cur.staff_id    := p_staff;
        g_cur.acting_role := p_role;
        g_cur.reason      := p_reason;
        g_cur.txn_id      := txn;          -- the insert above started the transaction
    END;

    ---------------------------------------------------------------------------
    PROCEDURE set_context (p_staff_id NUMBER, p_action VARCHAR2, p_reason VARCHAR2 DEFAULT NULL) IS
        v_role     staff.staff_role%TYPE;
        v_active   staff.is_active%TYPE;
        v_username staff.username%TYPE;
    BEGIN
        BEGIN
            SELECT staff_role, is_active, username INTO v_role, v_active, v_username
            FROM staff WHERE staff_id = p_staff_id;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20101, 'Unknown staff member ' || p_staff_id);
        END;
        IF v_active <> 'Y' THEN
            RAISE_APPLICATION_ERROR(-20102, 'Staff account ' || v_username || ' is disabled');
        END IF;

        g_stack.DELETE;
        DBMS_SESSION.SET_IDENTIFIER(v_username);   -- also visible in Oracle's own session views
        open_context(NULL, p_staff_id, v_role, p_action, p_reason, 'N');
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

    ---------------------------------------------------------------------------
    -- Returns the context in force. A context belongs to one transaction;
    -- if there is none (or it is from an older transaction), the change is
    -- being made outside the application, so record it as unattributed.
    FUNCTION current_context_id RETURN NUMBER IS
    BEGIN
        IF g_cur.context_id IS NULL OR NVL(g_cur.txn_id, '-') <> NVL(txn, '?') THEN
            g_stack.DELETE;
            open_context(NULL, NULL, NULL, 'UNATTRIBUTED_DIRECT_SQL',
                         'Change made with plain SQL, not through the application procedures', 'N');
        END IF;
        RETURN g_cur.context_id;
    END;

    FUNCTION current_role RETURN VARCHAR2 IS
        v_dummy NUMBER := current_context_id;
    BEGIN
        RETURN g_cur.acting_role;
    END;

    FUNCTION current_staff_id RETURN NUMBER IS
        v_dummy NUMBER := current_context_id;
    BEGIN
        RETURN g_cur.staff_id;
    END;

    FUNCTION current_reason RETURN VARCHAR2 IS
        v_dummy NUMBER := current_context_id;
    BEGIN
        RETURN g_cur.reason;
    END;

    ---------------------------------------------------------------------------
    PROCEDURE begin_cascade (p_action VARCHAR2, p_reason VARCHAR2) IS
        v_parent NUMBER := current_context_id;
    BEGIN
        g_stack(g_stack.COUNT + 1) := g_cur;                      -- remember the caller's context
        open_context(v_parent, g_stack(g_stack.COUNT).staff_id,  -- keep the originating person
                     'SYSTEM', p_action, p_reason, 'Y');
    END;

    PROCEDURE end_cascade IS
    BEGIN
        IF g_stack.COUNT > 0 THEN
            g_cur := g_stack(g_stack.COUNT);
            g_stack.DELETE(g_stack.COUNT);
        END IF;
    END;

    ---------------------------------------------------------------------------
    PROCEDURE log_change (p_table VARCHAR2, p_row_pk VARCHAR2, p_operation VARCHAR2,
                          p_old CLOB, p_new CLOB) IS
    BEGIN
        INSERT INTO audit_log (context_id, table_name, row_pk, operation, old_data, new_data)
        VALUES (current_context_id, p_table, p_row_pk, p_operation, p_old, p_new);
    END;

    ---------------------------------------------------------------------------
    PROCEDURE check_transition (p_entity VARCHAR2, p_from VARCHAR2, p_to VARCHAR2) IS
        v_role    VARCHAR2(20) := current_role;
        v_reason  VARCHAR2(400) := g_cur.reason;
        v_needs   status_transitions.reason_required%TYPE;
        v_initial VARCHAR2(20);
    BEGIN
        IF v_role IS NULL THEN
            RAISE_APPLICATION_ERROR(-20001,
                'Status of ' || p_entity || ' can only be changed through the application procedures');
        END IF;

        -- New record: it must start in the initial state.
        IF p_from IS NULL THEN
            v_initial := CASE p_entity WHEN 'DONATION'  THEN 'REGISTERED'
                                       WHEN 'COMPONENT' THEN 'QUARANTINED'
                                       WHEN 'REQUEST'   THEN 'REQUESTED' END;
            IF p_to <> v_initial THEN
                RAISE_APPLICATION_ERROR(-20004,
                    'A new ' || p_entity || ' must start as ' || v_initial || ', not ' || p_to);
            END IF;
            RETURN;
        END IF;

        BEGIN
            SELECT reason_required INTO v_needs
            FROM status_transitions
            WHERE entity_type = p_entity AND from_status = p_from
              AND to_status = p_to AND allowed_role = v_role;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            -- Not in the rules: only an admin may force it, and only with a reason.
            IF v_role = 'ADMIN' THEN
                IF v_reason IS NULL THEN
                    RAISE_APPLICATION_ERROR(-20003, 'Admin override of ' || p_entity || ' ' ||
                                                    p_from || ' -> ' || p_to || ' needs a reason');
                END IF;
                RETURN;
            END IF;
            RAISE_APPLICATION_ERROR(-20002, p_entity || ' status change ' || p_from || ' -> ' || p_to ||
                                            ' is not allowed for role ' || v_role);
        END;

        IF v_needs = 'Y' AND v_reason IS NULL THEN
            RAISE_APPLICATION_ERROR(-20003, p_entity || ' status change ' || p_from || ' -> ' || p_to ||
                                            ' needs a reason');
        END IF;
    END;

    ---------------------------------------------------------------------------
    PROCEDURE log_status (p_entity VARCHAR2, p_entity_id NUMBER, p_from VARCHAR2, p_to VARCHAR2) IS
        v_ctx      NUMBER := current_context_id;
        v_override CHAR(1) := 'N';
        v_rules    NUMBER;
    BEGIN
        IF p_from IS NOT NULL AND g_cur.acting_role = 'ADMIN' THEN
            SELECT COUNT(*) INTO v_rules FROM status_transitions
            WHERE entity_type = p_entity AND from_status = p_from
              AND to_status = p_to AND allowed_role = 'ADMIN';
            IF v_rules = 0 THEN
                v_override := 'Y';
            END IF;
        END IF;

        INSERT INTO audit_status_history
            (context_id, entity_type, entity_id, from_status, to_status, acting_role, staff_id, reason, is_override)
        VALUES
            (v_ctx, p_entity, p_entity_id, p_from, p_to, g_cur.acting_role, g_cur.staff_id, g_cur.reason, v_override);
    END;

    ---------------------------------------------------------------------------
    PROCEDURE raise_alert (p_type VARCHAR2, p_severity VARCHAR2, p_entity_type VARCHAR2,
                           p_entity_id NUMBER, p_message VARCHAR2, p_target_role VARCHAR2) IS
    BEGIN
        INSERT INTO alerts (context_id, alert_type, severity, entity_type, entity_id, message, target_role)
        VALUES (current_context_id, p_type, p_severity, p_entity_type, p_entity_id, p_message, p_target_role);
    END;

    ---------------------------------------------------------------------------
    -- Writes TRG_AUD_<table> for every table in c_audited_tables.
    -- Each trigger stores the full row before and after as JSON.
    PROCEDURE generate_audit_triggers IS
        v_new_json VARCHAR2(32767);
        v_old_json VARCHAR2(32767);
        v_pk_new   VARCHAR2(4000);
        v_pk_old   VARCHAR2(4000);
        v_ddl      VARCHAR2(32767);
        v_trigger  VARCHAR2(128);
    BEGIN
        FOR i IN 1 .. c_audited_tables.COUNT LOOP
            v_new_json := NULL;
            v_old_json := NULL;
            v_pk_new   := NULL;
            v_pk_old   := NULL;

            -- 'COLUMN' VALUE :NEW.column, ... for every column of the table
            FOR c IN (SELECT column_name FROM user_tab_columns
                      WHERE table_name = c_audited_tables(i)
                        AND column_name <> c_secret_column      -- USER_TAB_COLUMNS already hides system columns
                      ORDER BY column_id) LOOP
                v_new_json := v_new_json || CASE WHEN v_new_json IS NOT NULL THEN ', ' END ||
                              '''' || c.column_name || ''' VALUE :NEW.' || c.column_name;
                v_old_json := v_old_json || CASE WHEN v_old_json IS NOT NULL THEN ', ' END ||
                              '''' || c.column_name || ''' VALUE :OLD.' || c.column_name;
            END LOOP;

            -- primary key value(s), joined with '|'
            FOR k IN (SELECT cc.column_name
                      FROM user_constraints uc
                      JOIN user_cons_columns cc ON cc.constraint_name = uc.constraint_name
                      WHERE uc.table_name = c_audited_tables(i) AND uc.constraint_type = 'P'
                      ORDER BY cc.position) LOOP
                v_pk_new := v_pk_new || CASE WHEN v_pk_new IS NOT NULL THEN ' || ''|'' || ' END ||
                            'TO_CHAR(:NEW.' || k.column_name || ')';
                v_pk_old := v_pk_old || CASE WHEN v_pk_old IS NOT NULL THEN ' || ''|'' || ' END ||
                            'TO_CHAR(:OLD.' || k.column_name || ')';
            END LOOP;

            v_trigger := 'TRG_AUD_' || c_audited_tables(i);
            v_ddl :=
                'CREATE OR REPLACE TRIGGER ' || v_trigger || CHR(10) ||
                'AFTER INSERT OR UPDATE OR DELETE ON ' || c_audited_tables(i) || CHR(10) ||
                'FOR EACH ROW' || CHR(10) ||
                '-- Generated by pkg_provenance.generate_audit_triggers. Do not edit by hand.' || CHR(10) ||
                'DECLARE' || CHR(10) ||
                '    v_old CLOB;' || CHR(10) ||
                '    v_new CLOB;' || CHR(10) ||
                'BEGIN' || CHR(10) ||
                '    IF INSERTING OR UPDATING THEN' || CHR(10) ||
                '        SELECT JSON_OBJECT(' || v_new_json || ' RETURNING CLOB) INTO v_new FROM dual;' || CHR(10) ||
                '    END IF;' || CHR(10) ||
                '    IF UPDATING OR DELETING THEN' || CHR(10) ||
                '        SELECT JSON_OBJECT(' || v_old_json || ' RETURNING CLOB) INTO v_old FROM dual;' || CHR(10) ||
                '    END IF;' || CHR(10) ||
                '    pkg_provenance.log_change(' || CHR(10) ||
                '        ''' || c_audited_tables(i) || ''',' || CHR(10) ||
                '        CASE WHEN DELETING THEN ' || v_pk_old || ' ELSE ' || v_pk_new || ' END,' || CHR(10) ||
                '        CASE WHEN INSERTING THEN ''INSERT'' WHEN UPDATING THEN ''UPDATE'' ELSE ''DELETE'' END,' || CHR(10) ||
                '        v_old, v_new);' || CHR(10) ||
                'END;';
            EXECUTE IMMEDIATE v_ddl;
            DBMS_OUTPUT.PUT_LINE('Created ' || v_trigger);
        END LOOP;
    END;

    ---------------------------------------------------------------------------
    -- Every change stores the complete row after it (new_data), so the
    -- state at any moment is simply the newest log entry at or before it.
    ---------------------------------------------------------------------------
    FUNCTION reconstruct_as_of (p_table VARCHAR2, p_row_pk VARCHAR2,
                                p_as_of TIMESTAMP WITH TIME ZONE) RETURN CLOB IS
        v_op   audit_log.operation%TYPE;
        v_data CLOB;
    BEGIN
        SELECT operation, new_data INTO v_op, v_data
        FROM audit_log
        WHERE table_name = UPPER(p_table) AND row_pk = p_row_pk AND changed_at <= p_as_of
        ORDER BY changed_at DESC, audit_id DESC
        FETCH FIRST 1 ROW ONLY;
        RETURN CASE WHEN v_op = 'DELETE' THEN NULL ELSE v_data END;
    EXCEPTION WHEN NO_DATA_FOUND THEN
        RETURN NULL;
    END;

    PROCEDURE log_login (p_staff_id NUMBER, p_username VARCHAR2, p_event VARCHAR2,
                         p_client_ip VARCHAR2, p_user_agent VARCHAR2) IS
    BEGIN
        INSERT INTO login_audit (staff_id, username_attempted, event_type, client_ip, user_agent)
        VALUES (p_staff_id, SUBSTR(p_username, 1, 30), p_event, SUBSTR(p_client_ip, 1, 64),
                SUBSTR(p_user_agent, 1, 300));
    END;

END pkg_provenance;
/
SHOW ERRORS PACKAGE BODY pkg_provenance
