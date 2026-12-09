// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/trace.ts
// Provenance views for the lab and the admin: a bag's whole life, why each
// state change happened (the cause chain), the lineage graph, look-back,
// trace-back, and time travel (a record or the whole stock at a moment).
import { Router } from 'express';
import { z } from 'zod';
import { query, queryOne } from '../db/oracle.js';
import { id } from '../schemas/index.js';

export const traceRouter = Router();

traceRouter.get('/bags', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  res.json(await query(
    `SELECT component_id, barcode, type_code, blood_group, status FROM blood_components
     WHERE :q IS NULL OR UPPER(barcode) LIKE '%' || UPPER(:q) || '%'
     ORDER BY component_id DESC FETCH FIRST 50 ROWS ONLY`, { q: q || null }));
});

// Everything that ever happened to one bag (same idea as query Q9)
traceRouter.get('/bag/:barcode', async (req, res) => {
  const bag = await queryOne<{ component_id: number }>(
    `SELECT c.component_id, c.barcode, c.type_code, c.blood_group, c.volume_ml, c.status, c.prepared_at, c.expires_at,
            u.unit_code, f.facility_name,
            (SELECT d.donation_code FROM component_lineage l JOIN donations d ON d.donation_id = l.parent_donation_id
             WHERE l.child_component_id = c.component_id FETCH FIRST 1 ROW ONLY) AS donation_code,
            (SELECT o.full_name FROM component_lineage l JOIN donations d ON d.donation_id = l.parent_donation_id
             JOIN donors o ON o.donor_id = d.donor_id
             WHERE l.child_component_id = c.component_id FETCH FIRST 1 ROW ONLY) AS donor,
            (SELECT LISTAGG(pc.barcode, ', ') WITHIN GROUP (ORDER BY pc.barcode) FROM component_lineage l
             JOIN blood_components pc ON pc.component_id = l.parent_component_id
             WHERE l.child_component_id = c.component_id) AS made_from,
            (SELECT l.relation FROM component_lineage l WHERE l.child_component_id = c.component_id FETCH FIRST 1 ROW ONLY) AS made_by,
            (SELECT COUNT(*) FROM component_lineage l WHERE l.parent_component_id = c.component_id) AS children,
            (SELECT p.full_name || ' (request ' || x.request_id || ')' FROM crossmatches x
             JOIN transfusion_requests r ON r.request_id = x.request_id JOIN patients p ON p.patient_id = r.patient_id
             WHERE x.component_id = c.component_id AND x.approval_status = 'APPROVED'
             ORDER BY x.crossmatch_id DESC FETCH FIRST 1 ROW ONLY) AS for_patient
     FROM blood_components c JOIN facilities f ON f.facility_id = c.facility_id
     LEFT JOIN storage_units u ON u.unit_id = c.current_unit_id WHERE c.barcode = :b`, { b: req.params.barcode });
  if (!bag) {
    res.status(404).json({ error: 'No bag with that barcode' });
    return;
  }
  const cid = bag.component_id;
  const events = await query(
    `SELECT * FROM (
        SELECT h.changed_at AS at, 'STATUS' AS event,
               NVL(h.from_status, '(created)') || ' -> ' || h.to_status AS detail,
               h.acting_role AS role, NVL(s.full_name, '(system)') AS who, NVL(h.reason, c.reason) AS reason,
               c.context_id, c.action_name, c.is_cascade, h.is_override
        FROM audit_status_history h JOIN change_context c ON c.context_id = h.context_id
        LEFT JOIN staff s ON s.staff_id = c.staff_id
        WHERE h.entity_type = 'COMPONENT' AND h.entity_id = :id
        UNION ALL
        SELECT cl.moved_at, 'LOCATION', NVL(fu.unit_code, '(new)') || ' -> ' || NVL(tu.unit_code, '-'),
               c.acting_role, NVL(s.full_name, '(system)'), c.reason, c.context_id, c.action_name, c.is_cascade, 'N'
        FROM custody_log cl JOIN change_context c ON c.context_id = cl.context_id
        LEFT JOIN storage_units fu ON fu.unit_id = cl.from_unit_id
        LEFT JOIN storage_units tu ON tu.unit_id = cl.to_unit_id
        LEFT JOIN staff s ON s.staff_id = c.staff_id
        WHERE cl.component_id = :id
        UNION ALL
        SELECT x.performed_at, 'CROSSMATCH',
               'Request ' || x.request_id || ': rules ' || x.system_check || ', lab ' || x.lab_result,
               'LAB_OFFICER', s.full_name, NULL, NULL, 'PERFORM_CROSSMATCH', 'N', 'N'
        FROM crossmatches x JOIN staff s ON s.staff_id = x.performed_by WHERE x.component_id = :id
        UNION ALL
        SELECT x.approved_at, 'DECISION', 'Crossmatch ' || x.approval_status || ' (request ' || x.request_id || ')',
               'LAB_OFFICER', s.full_name, x.approval_reason, NULL, 'CROSSMATCH_DECISION', 'N', 'N'
        FROM crossmatches x JOIN staff s ON s.staff_id = x.approved_by
        WHERE x.component_id = :id AND x.approved_at IS NOT NULL
        UNION ALL
        SELECT al.created_at, 'ALERT', al.severity || ' to ' || al.target_role || ': ' || al.message,
               'SYSTEM', '(system)', NULL, al.context_id, al.alert_type, 'Y', 'N'
        FROM alerts al WHERE al.entity_type = 'COMPONENT' AND al.entity_id = :id)
     ORDER BY at`, { id: cid });
  res.json({ bag, events });
});

// WHY: from one change context up to the human action that started it
traceRouter.get('/context/:id/chain', async (req, res) => {
  res.json(await query(
    `SELECT LEVEL AS step, c.context_id, c.started_at, c.action_name, c.acting_role,
            NVL(s.full_name, '(system)') AS who, c.reason, c.is_cascade
     FROM change_context c LEFT JOIN staff s ON s.staff_id = c.staff_id
     START WITH c.context_id = :id CONNECT BY c.context_id = PRIOR c.parent_context_id
     ORDER BY step`, { id: id.parse(req.params.id) }));
});

// ...and down: everything one action caused, with the rows it changed
traceRouter.get('/context/:id/tree', async (req, res) => {
  res.json(await query(
    `SELECT LEVEL AS depth, c.context_id, c.parent_context_id, c.started_at, c.action_name, c.acting_role,
            NVL(s.full_name, '(system)') AS who, c.reason,
            (SELECT COUNT(*) FROM audit_log a WHERE a.context_id = c.context_id) AS rows_changed,
            (SELECT LISTAGG(DISTINCT a.table_name, ', ') FROM audit_log a WHERE a.context_id = c.context_id) AS tables
     FROM change_context c LEFT JOIN staff s ON s.staff_id = c.staff_id
     START WITH c.context_id = :id CONNECT BY PRIOR c.context_id = c.parent_context_id
     ORDER SIBLINGS BY c.context_id`, { id: id.parse(req.params.id) }));
});

// Lineage graph: nodes (donors, donations, bags) and edges, from lineage_tree
traceRouter.get('/bag/:barcode/lineage', async (req, res) => {
  const rows = await query<{ lvl: number; role_in_tree: string; made_by: string | null; barcode: string;
    type_code: string; blood_group: string; status: string; donation_code: string | null; donor: string | null }>(
    `SELECT lvl, role_in_tree, made_by, barcode, type_code, blood_group, volume_ml, status, donation_code, donor
     FROM pkg_trace.lineage_tree(:b) ORDER BY lvl, barcode`, { b: req.params.barcode });
  const barcodes = rows.map((r) => r.barcode);
  const edges = barcodes.length === 0 ? [] : await query(
    `SELECT pc.barcode AS from_bag, cc.barcode AS to_bag, l.relation
     FROM component_lineage l JOIN blood_components cc ON cc.component_id = l.child_component_id
     JOIN blood_components pc ON pc.component_id = l.parent_component_id
     WHERE cc.barcode IN (SELECT column_value FROM TABLE(SYS.ODCIVARCHAR2LIST(${barcodes.map((_, i) => `:b${i}`).join(',')})))`,
    Object.fromEntries(barcodes.map((b, i) => [`b${i}`, b])));
  res.json({ nodes: rows, edges });
});

traceRouter.get('/donor/:id/lookback', async (req, res) => {
  res.json(await query(
    `SELECT donation_code, depth, made_from, barcode, type_code, status, now_with
     FROM pkg_trace.lookback(:id) ORDER BY donation_code, depth, barcode`, { id: id.parse(req.params.id) }));
});

traceRouter.get('/patient/:id/traceback', async (req, res) => {
  res.json(await query(
    `SELECT transfused_bag, transfused_at, is_emergency, source_bag, steps_back, donation_code, collected_at,
            donor, donor_group, donor_status_now
     FROM pkg_trace.traceback(:id) ORDER BY transfused_at, steps_back`, { id: id.parse(req.params.id) }));
});

traceRouter.get('/unit/:id/during', async (req, res) => {
  const q = z.object({ from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }) }).parse(req.query);
  res.json(await query(
    `SELECT barcode, type_code, blood_group, entered_at, left_at, status_now
     FROM pkg_trace.bags_in_unit_during(:u, :f, :t) ORDER BY entered_at`,
    { u: id.parse(req.params.id), f: new Date(q.from), t: new Date(q.to) }));
});

// TIME TRAVEL: the whole stock at a past moment, next to today
traceRouter.get('/inventory-as-of', async (req, res) => {
  const at = new Date(z.string().datetime({ offset: true }).parse(req.query.at));
  res.json(await query(
    `SELECT barcode, type_code, blood_group, status_then, unit_then, status_now
     FROM pkg_trace.inventory_as_of(:at) ORDER BY CASE WHEN status_then <> status_now THEN 0 ELSE 1 END, barcode`,
    { at }));
});

// TIME TRAVEL: one record - its full change history and its state at a moment
traceRouter.get('/record', async (req, res) => {
  const q = z.object({
    table: z.string().trim().toUpperCase().regex(/^[A-Z_]+$/),
    row: z.string().trim().min(1),
    at: z.string().datetime({ offset: true }).optional(),
  }).parse(req.query);
  const history = await query(
    `SELECT a.audit_id, a.changed_at, a.operation, c.action_name, c.acting_role, NVL(s.full_name, c.db_user) AS who,
            c.reason, a.old_data, a.new_data
     FROM audit_log a JOIN change_context c ON c.context_id = a.context_id LEFT JOIN staff s ON s.staff_id = c.staff_id
     WHERE a.table_name = :t AND a.row_pk = :r ORDER BY a.changed_at, a.audit_id`, { t: q.table, r: q.row });
  const snapshot = q.at ? await queryOne<{ data: string | null }>(
    `SELECT pkg_provenance.reconstruct_as_of(:t, :r, :at) AS data FROM dual`,
    { t: q.table, r: q.row, at: new Date(q.at) }) : undefined;
  res.json({ history, snapshot: snapshot ? (snapshot.data ? JSON.parse(snapshot.data) : null) : undefined });
});

// ---------- one audit table at a time ----------
// Each kind of change has its own audit table; these lists show only the
// change itself (before -> after), who made it and why. The same columns
// come back for every kind so the screen can show them the same way.
const WHO = `NVL(s.full_name, CASE WHEN c.acting_role = 'SYSTEM' THEN '(automatic)' ELSE c.db_user END) AS who,
             c.acting_role, c.is_cascade, c.context_id, c.action_name,
             p.action_name AS cause_action, p.reason AS cause_reason`;
const CTX = `JOIN change_context c ON c.context_id = x.context_id
             LEFT JOIN change_context p ON p.context_id = c.parent_context_id
             LEFT JOIN staff s ON s.staff_id = c.staff_id`;
const CHANGES: Record<string, string> = {
  tests: `SELECT x.lab_audit_id AS id, x.changed_at, d.donation_code || ' · ' || o.full_name AS subject,
                 NULL AS link, x.test_code AS what,
                 CASE WHEN x.old_result = 'DONE' THEN x.old_value ELSE x.old_result END AS before_v,
                 CASE WHEN x.new_result = 'DONE' THEN x.new_value ELSE x.new_result END AS after_v,
                 c.reason, 'N' AS is_override, ${WHO}
          FROM audit_lab_results x JOIN donations d ON d.donation_id = x.donation_id JOIN donors o ON o.donor_id = d.donor_id ${CTX}
          WHERE NOT (x.old_result IS NULL AND x.new_result = 'PENDING')
            AND (:q IS NULL OR UPPER(d.donation_code || ' ' || o.full_name) LIKE '%' || UPPER(:q) || '%')`,
  bags: `SELECT x.history_id AS id, x.changed_at, b.barcode || ' · ' || b.type_code || ' ' || b.blood_group AS subject,
                '/trace/bag/' || b.barcode AS link, 'State' AS what, x.from_status AS before_v, x.to_status AS after_v,
                NVL(x.reason, c.reason) AS reason, x.is_override, ${WHO}
         FROM audit_status_history x JOIN blood_components b ON b.component_id = x.entity_id ${CTX}
         WHERE x.entity_type = 'COMPONENT' AND (:q IS NULL OR UPPER(b.barcode) LIKE '%' || UPPER(:q) || '%')`,
  moves: `SELECT x.custody_id AS id, x.moved_at AS changed_at, b.barcode || ' · ' || b.type_code || ' ' || b.blood_group AS subject,
                 '/trace/bag/' || b.barcode AS link, 'Place' AS what,
                 NVL(fu.unit_code, ff.facility_name) AS before_v, NVL(tu.unit_code, NVL(tf.facility_name, 'Ward')) AS after_v,
                 c.reason, 'N' AS is_override, ${WHO}
          FROM custody_log x JOIN blood_components b ON b.component_id = x.component_id
          LEFT JOIN storage_units fu ON fu.unit_id = x.from_unit_id LEFT JOIN storage_units tu ON tu.unit_id = x.to_unit_id
          LEFT JOIN facilities ff ON ff.facility_id = x.from_facility_id LEFT JOIN facilities tf ON tf.facility_id = x.to_facility_id ${CTX}
          WHERE (:q IS NULL OR UPPER(b.barcode) LIKE '%' || UPPER(:q) || '%')`,
  donations: `SELECT x.history_id AS id, x.changed_at, d.donation_code || ' · ' || o.full_name AS subject,
                     NULL AS link, 'State' AS what, x.from_status AS before_v, x.to_status AS after_v,
                     NVL(x.reason, c.reason) AS reason, x.is_override, ${WHO}
              FROM audit_status_history x JOIN donations d ON d.donation_id = x.entity_id JOIN donors o ON o.donor_id = d.donor_id ${CTX}
              WHERE x.entity_type = 'DONATION' AND (:q IS NULL OR UPPER(d.donation_code || ' ' || o.full_name) LIKE '%' || UPPER(:q) || '%')`,
  requests: `SELECT x.history_id AS id, x.changed_at, 'Request ' || r.request_id || ' · ' || pt.full_name AS subject,
                    '/requests/' || r.request_id AS link, 'State' AS what, x.from_status AS before_v, x.to_status AS after_v,
                    NVL(x.reason, c.reason) AS reason, x.is_override, ${WHO}
             FROM audit_status_history x JOIN transfusion_requests r ON r.request_id = x.entity_id
             JOIN patients pt ON pt.patient_id = r.patient_id ${CTX}
             WHERE x.entity_type = 'REQUEST' AND (:q IS NULL OR UPPER(pt.full_name) LIKE '%' || UPPER(:q) || '%' OR TO_CHAR(r.request_id) = :q)`,
  donors: `SELECT x.elig_audit_id AS id, x.changed_at, o.full_name AS subject, NULL AS link, 'Can donate' AS what,
                  x.old_status || CASE WHEN x.old_deferred_until IS NOT NULL THEN ' until ' || TO_CHAR(x.old_deferred_until, 'DD Mon YYYY') END AS before_v,
                  x.new_status || CASE WHEN x.new_deferred_until IS NOT NULL THEN ' until ' || TO_CHAR(x.new_deferred_until, 'DD Mon YYYY') END AS after_v,
                  c.reason, 'N' AS is_override, ${WHO}
           FROM audit_donor_eligibility x JOIN donors o ON o.donor_id = x.donor_id ${CTX}
           WHERE (:q IS NULL OR UPPER(o.full_name) LIKE '%' || UPPER(:q) || '%')`,
  // the admin's hand corrections and deletions (generic AUDIT_LOG rows)
  records: `SELECT x.audit_id AS id, x.changed_at, x.table_name || ' #' || x.row_pk AS subject, NULL AS link,
                   x.operation AS what, x.old_data AS before_v, x.new_data AS after_v,
                   c.reason, 'N' AS is_override, ${WHO}
            FROM audit_log x ${CTX}
            WHERE c.action_name IN ('ADMIN_CORRECT_RECORD', 'ADMIN_DELETE_RECORD')
              AND (:q IS NULL OR UPPER(x.table_name || ' ' || x.row_pk) LIKE '%' || UPPER(:q) || '%')`,
};

traceRouter.get('/changes/:kind', async (req, res) => {
  const sql = CHANGES[req.params.kind];
  if (!sql) {
    res.status(404).json({ error: 'No such list' });
    return;
  }
  const f = z.object({ q: z.string().trim().max(60).optional(), limit: z.coerce.number().int().min(1).max(500).default(150) })
    .parse(req.query);
  res.json(await query(`SELECT * FROM (${sql}) ORDER BY changed_at DESC, id DESC FETCH FIRST :lim ROWS ONLY`,
    { q: f.q || null, lim: f.limit }));
});
