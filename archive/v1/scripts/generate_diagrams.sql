/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : scripts/generate_diagrams.sql
   Purpose : Writes the ER diagram and the three state diagrams as Mermaid
             text, generated from the LIVE database (data dictionary and
             the STATUS_TRANSITIONS table), so the diagrams can never
             disagree with the real schema and rules.
               docs/diagrams/er_diagram.md
               docs/diagrams/state_diagrams.md
             Mermaid renders in VS Code (Markdown Preview Mermaid Support),
             GitHub, or https://mermaid.live (export PNG/SVG for the report).
   Run as  : BLOODBANK, from the project folder:
               sqlplus bloodbank@localhost:1521/freepdb1 @scripts/generate_diagrams.sql
   ====================================================================== */

SET ECHO OFF
SET FEEDBACK OFF
SET HEADING OFF
SET PAGESIZE 0
SET LINESIZE 400
SET TRIMSPOOL ON
SET VERIFY OFF
SET TERMOUT OFF

-- ---------------------------------------------------------------------
-- ER diagram: every table, its columns (PK / FK marked), every foreign key
-- ---------------------------------------------------------------------
SPOOL docs/diagrams/er_diagram.md
PROMPT # ER diagram (generated from the database by scripts/generate_diagrams.sql)
PROMPT
PROMPT Core tables hold the blood bank data; CHANGE_CONTEXT, AUDIT_* , CUSTODY_LOG,
PROMPT ALERTS and LOGIN_AUDIT are the provenance tables (append-only).
PROMPT
PROMPT ```mermaid
PROMPT erDiagram
WITH keys AS (
    SELECT cc.table_name, cc.column_name, MAX(c.constraint_type) KEEP (DENSE_RANK FIRST ORDER BY c.constraint_type) AS k
    FROM user_cons_columns cc JOIN user_constraints c ON c.constraint_name = cc.constraint_name
    WHERE c.constraint_type IN ('P', 'R')
    GROUP BY cc.table_name, cc.column_name)
SELECT txt FROM (
    SELECT t.table_name, 0 AS part, 0 AS col_id, '    ' || t.table_name || ' {' AS txt FROM user_tables t
    UNION ALL
    SELECT c.table_name, 1, c.column_id,
           '        ' || REGEXP_SUBSTR(c.data_type, '^[A-Z0-9_]+') || ' ' || LOWER(c.column_name) ||
           CASE k.k WHEN 'P' THEN ' PK' WHEN 'R' THEN ' FK' END
    FROM user_tab_columns c
    JOIN user_tables t ON t.table_name = c.table_name
    LEFT JOIN keys k ON k.table_name = c.table_name AND k.column_name = c.column_name
    UNION ALL
    SELECT t.table_name, 2, 0, '    }' FROM user_tables t)
ORDER BY table_name, part, col_id;
SELECT '    ' || p.table_name || ' ||--o{ ' || c.table_name || ' : "' || LOWER(cc.column_name) || '"'
FROM user_constraints c
JOIN user_constraints p   ON p.constraint_name = c.r_constraint_name
JOIN user_cons_columns cc ON cc.constraint_name = c.constraint_name
WHERE c.constraint_type = 'R'
ORDER BY p.table_name, c.table_name, cc.column_name;
PROMPT ```
SPOOL OFF

-- ---------------------------------------------------------------------
-- State diagrams: one per entity, straight from STATUS_TRANSITIONS.
-- Each arrow is labelled with the role(s) allowed to make the move;
-- a * means a reason is required.
-- ---------------------------------------------------------------------
SPOOL docs/diagrams/state_diagrams.md
PROMPT # State diagrams (generated from STATUS_TRANSITIONS by scripts/generate_diagrams.sql)
PROMPT
PROMPT Arrow labels are the roles allowed to make the move; * = a reason is required.
PROMPT SYSTEM = done automatically by a cascade or job. The ADMIN may also force any
PROMPT other move with a reason; it is then flagged as an override in the history.
PROMPT
PROMPT ## Donation
PROMPT
PROMPT ```mermaid
PROMPT stateDiagram-v2
PROMPT     [*] --> REGISTERED
SELECT '    ' || from_status || ' --> ' || to_status || ' : ' ||
       LISTAGG(allowed_role || CASE WHEN reason_required = 'Y' THEN '*' END, ', ')
           WITHIN GROUP (ORDER BY allowed_role)
FROM status_transitions WHERE entity_type = 'DONATION'
GROUP BY from_status, to_status ORDER BY from_status, to_status;
PROMPT ```
PROMPT
PROMPT ## Blood component (bag)
PROMPT
PROMPT ```mermaid
PROMPT stateDiagram-v2
PROMPT     [*] --> QUARANTINED
SELECT '    ' || from_status || ' --> ' || to_status || ' : ' ||
       LISTAGG(allowed_role || CASE WHEN reason_required = 'Y' THEN '*' END, ', ')
           WITHIN GROUP (ORDER BY allowed_role)
FROM status_transitions WHERE entity_type = 'COMPONENT'
GROUP BY from_status, to_status ORDER BY from_status, to_status;
PROMPT ```
PROMPT
PROMPT ## Transfusion request
PROMPT
PROMPT ```mermaid
PROMPT stateDiagram-v2
PROMPT     [*] --> REQUESTED
SELECT '    ' || from_status || ' --> ' || to_status || ' : ' ||
       LISTAGG(allowed_role || CASE WHEN reason_required = 'Y' THEN '*' END, ', ')
           WITHIN GROUP (ORDER BY allowed_role)
FROM status_transitions WHERE entity_type = 'REQUEST'
GROUP BY from_status, to_status ORDER BY from_status, to_status;
PROMPT ```
SPOOL OFF

SET TERMOUT ON
PROMPT Diagrams written to docs/diagrams/er_diagram.md and docs/diagrams/state_diagrams.md
EXIT
