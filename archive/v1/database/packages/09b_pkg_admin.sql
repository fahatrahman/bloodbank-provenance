/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/packages/09b_pkg_admin.sql
   Purpose : PKG_ADMIN - the ONLY way to correct or delete a record.
             Rule: front desk and lab officers change data only through
             their own business procedures; editing or deleting a stored
             record is the admin's decision, always with a reason.
             Only ROLE_ADMIN may execute this package (security/12).
   Run as  : BLOODBANK (called by database/install.sql)
   Creates :
     - correct_record(admin, table, id, column, new value, reason)
     - delete_record (admin, table, id, reason)
     - set_password, set_staff_active (staff accounts for the web app)
   Nothing is lost: the generic audit trigger stores the whole row before
   and after (or before the delete) under a context that holds the
   admin's name and reason, so reconstruct_as_of can still show it.
   ====================================================================== */

PROMPT --- 09b: PKG_ADMIN

CREATE OR REPLACE PACKAGE pkg_admin AS
    PROCEDURE correct_record (p_admin_id NUMBER, p_table VARCHAR2, p_id NUMBER,
                              p_column VARCHAR2, p_new_value VARCHAR2, p_reason VARCHAR2);
    PROCEDURE delete_record  (p_admin_id NUMBER, p_table VARCHAR2, p_id NUMBER, p_reason VARCHAR2);
    -- the web app hashes the password (bcrypt); only the hash is stored,
    -- and the audit log never copies PASSWORD_HASH
    PROCEDURE set_password   (p_admin_id NUMBER, p_staff_id NUMBER, p_hash VARCHAR2);
    PROCEDURE set_staff_active (p_admin_id NUMBER, p_staff_id NUMBER, p_active CHAR, p_reason VARCHAR2);
END pkg_admin;
/
SHOW ERRORS PACKAGE pkg_admin

CREATE OR REPLACE PACKAGE BODY pkg_admin AS

    -- Master and business tables an admin may correct. Provenance tables
    -- are never editable; lab results are corrected by the lab itself
    -- (record_test_result keeps the old value), states by change_status.
    c_tables CONSTANT VARCHAR2(400) :=
        ',FACILITIES,STAFF,STORAGE_UNITS,DONORS,DONATIONS,BLOOD_COMPONENTS,PATIENTS,TRANSFUSION_REQUESTS,';

    -- Columns that must never be edited directly.
    c_locked CONSTANT VARCHAR2(400) :=
        ',STATUS,PASSWORD_HASH,ELIGIBILITY_STATUS,CURRENT_UNIT_ID,DONATION_CODE,BARCODE,';

    PROCEDURE begin_admin (p_admin_id NUMBER, p_action VARCHAR2, p_table VARCHAR2, p_reason VARCHAR2) IS
    BEGIN
        pkg_provenance.set_context(p_admin_id, p_action, p_reason);
        IF pkg_provenance.current_role <> 'ADMIN' THEN
            RAISE_APPLICATION_ERROR(-20140, p_action || ' can only be done by an ADMIN');
        ELSIF TRIM(p_reason) IS NULL THEN
            RAISE_APPLICATION_ERROR(-20141, p_action || ' needs a reason');
        ELSIF INSTR(c_tables, ',' || UPPER(p_table) || ',') = 0 THEN
            RAISE_APPLICATION_ERROR(-20142, 'Table ' || p_table || ' cannot be edited by hand');
        END IF;
    END;

    -- the single-column primary key of a table (all our tables have one)
    FUNCTION pk_column (p_table VARCHAR2) RETURN VARCHAR2 IS
        v_col user_cons_columns.column_name%TYPE;
    BEGIN
        SELECT cc.column_name INTO v_col
        FROM user_constraints c JOIN user_cons_columns cc ON cc.constraint_name = c.constraint_name
        WHERE c.table_name = UPPER(p_table) AND c.constraint_type = 'P';
        RETURN v_col;
    END;

    PROCEDURE correct_record (p_admin_id NUMBER, p_table VARCHAR2, p_id NUMBER,
                              p_column VARCHAR2, p_new_value VARCHAR2, p_reason VARCHAR2) IS
        v_table VARCHAR2(128) := UPPER(p_table);
        v_col   VARCHAR2(128) := UPPER(p_column);
        v_pk    VARCHAR2(128);
        v_type  user_tab_columns.data_type%TYPE;
        v_value VARCHAR2(100);
    BEGIN
        begin_admin(p_admin_id, 'ADMIN_CORRECT_RECORD', v_table, p_reason);
        v_pk := pk_column(v_table);
        BEGIN
            SELECT data_type INTO v_type FROM user_tab_columns
            WHERE table_name = v_table AND column_name = v_col;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20143, v_table || ' has no column ' || v_col);
        END;
        IF v_col = v_pk OR INSTR(c_locked, ',' || v_col || ',') > 0 THEN
            RAISE_APPLICATION_ERROR(-20143, v_col || ' cannot be corrected by hand ' ||
                                            '(use the matching procedure, e.g. change_status)');
        END IF;

        -- table and column names come from the data dictionary (checked above),
        -- the value is always a bind variable
        v_value := CASE
                       WHEN v_type = 'NUMBER'        THEN 'TO_NUMBER(:v)'
                       WHEN v_type = 'DATE'          THEN 'TO_DATE(:v, ''YYYY-MM-DD'')'
                       WHEN v_type LIKE 'TIMESTAMP%' THEN 'TO_TIMESTAMP_TZ(:v, ''YYYY-MM-DD HH24:MI:SS TZH:TZM'')'
                       ELSE ':v'
                   END;
        EXECUTE IMMEDIATE 'UPDATE ' || DBMS_ASSERT.SIMPLE_SQL_NAME(v_table) ||
                          ' SET '   || DBMS_ASSERT.SIMPLE_SQL_NAME(v_col) || ' = ' || v_value ||
                          ' WHERE ' || DBMS_ASSERT.SIMPLE_SQL_NAME(v_pk)  || ' = :id'
            USING p_new_value, p_id;
        IF SQL%ROWCOUNT = 0 THEN
            RAISE_APPLICATION_ERROR(-20144, v_table || ' ' || p_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE delete_record (p_admin_id NUMBER, p_table VARCHAR2, p_id NUMBER, p_reason VARCHAR2) IS
        v_table VARCHAR2(128) := UPPER(p_table);
        e_child_rows EXCEPTION;
        PRAGMA EXCEPTION_INIT(e_child_rows, -2292);
    BEGIN
        begin_admin(p_admin_id, 'ADMIN_DELETE_RECORD', v_table, p_reason);
        EXECUTE IMMEDIATE 'DELETE FROM ' || DBMS_ASSERT.SIMPLE_SQL_NAME(v_table) ||
                          ' WHERE ' || DBMS_ASSERT.SIMPLE_SQL_NAME(pk_column(v_table)) || ' = :id'
            USING p_id;
        IF SQL%ROWCOUNT = 0 THEN
            RAISE_APPLICATION_ERROR(-20144, v_table || ' ' || p_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION
        WHEN e_child_rows THEN
            pkg_provenance.end_context;
            RAISE_APPLICATION_ERROR(-20145, v_table || ' ' || p_id ||
                ' is still used by other records (history must stay complete); correct it instead');
        WHEN OTHERS THEN
            pkg_provenance.end_context;
            RAISE;
    END;

    PROCEDURE set_password (p_admin_id NUMBER, p_staff_id NUMBER, p_hash VARCHAR2) IS
    BEGIN
        begin_admin(p_admin_id, 'ADMIN_SET_PASSWORD', 'STAFF', 'Password set or reset');
        UPDATE staff SET password_hash = p_hash WHERE staff_id = p_staff_id;
        IF SQL%ROWCOUNT = 0 THEN
            RAISE_APPLICATION_ERROR(-20144, 'Staff ' || p_staff_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

    PROCEDURE set_staff_active (p_admin_id NUMBER, p_staff_id NUMBER, p_active CHAR, p_reason VARCHAR2) IS
    BEGIN
        begin_admin(p_admin_id, 'ADMIN_SET_STAFF_ACTIVE', 'STAFF', p_reason);
        IF p_staff_id = p_admin_id AND p_active = 'N' THEN
            RAISE_APPLICATION_ERROR(-20146, 'You cannot deactivate your own account');
        END IF;
        UPDATE staff SET is_active = p_active WHERE staff_id = p_staff_id;
        IF SQL%ROWCOUNT = 0 THEN
            RAISE_APPLICATION_ERROR(-20144, 'Staff ' || p_staff_id || ' does not exist');
        END IF;
        pkg_provenance.end_context;
    EXCEPTION WHEN OTHERS THEN
        pkg_provenance.end_context;
        RAISE;
    END;

END pkg_admin;
/
SHOW ERRORS PACKAGE BODY pkg_admin
