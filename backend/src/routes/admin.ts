// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/admin.ts
// Admin only: decisions on quarantined / recalled bags, staff accounts,
// and the audit trail - one list per kind of change:
//   actions  : who did what and why, with what it set off automatically
//   statuses : every state change of a donation, bag or patient request
//   tests    : every test result that was changed after it was entered
//   rows     : the raw before/after of every row (hash-chained)
import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { query, queryOne } from '../db/oracle.js';
import { callProcedure } from '../db/callProcedure.js';
import { active, id, password, staff, withReason } from '../schemas/index.js';

export const adminRouter = Router();

// ---------------------------------------------------------------- bag decisions
adminRouter.post('/bags/:id/release', async (req, res) => {
  const { reason } = withReason.parse(req.body);
  await callProcedure('pkg_bank.release_bag', { p_staff_id: req.user!.staffId, p_bag_id: id.parse(req.params.id), p_reason: reason });
  res.json({ ok: true });
});

adminRouter.post('/bags/:id/discard', async (req, res) => {
  const { reason } = withReason.parse(req.body);
  await callProcedure('pkg_bank.discard_bag', { p_staff_id: req.user!.staffId, p_bag_id: id.parse(req.params.id), p_reason: reason });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- staff
adminRouter.get('/staff', async (_req, res) => {
  res.json(await query(
    `SELECT s.staff_id, s.username, s.full_name, s.staff_role, s.is_active, s.created_at,
            (SELECT MAX(c.started_at) FROM change_context c WHERE c.staff_id = s.staff_id AND c.action_name = 'SIGN_IN') AS last_sign_in,
            (SELECT COUNT(*) FROM change_context c WHERE c.staff_id = s.staff_id AND c.action_name NOT LIKE 'SIGN_IN%') AS actions
     FROM staff s ORDER BY s.staff_role, s.username`));
});

adminRouter.post('/staff', async (req, res) => {
  const b = staff.parse(req.body);
  const out = await callProcedure('pkg_bank.create_staff', {
    p_staff_id: req.user!.staffId, p_username: b.username, p_full_name: b.fullName, p_role: b.role,
    p_hash: await bcrypt.hash(b.password, 10),
  }, ['o_new_id']);
  res.status(201).json({ staffId: out.o_new_id });
});

adminRouter.post('/staff/:id/password', async (req, res) => {
  const b = password.parse(req.body);
  await callProcedure('pkg_bank.set_password', {
    p_staff_id: req.user!.staffId, p_target_id: id.parse(req.params.id), p_hash: await bcrypt.hash(b.password, 10),
  });
  res.json({ ok: true });
});

adminRouter.post('/staff/:id/active', async (req, res) => {
  const b = active.parse(req.body);
  await callProcedure('pkg_bank.set_staff_active', {
    p_staff_id: req.user!.staffId, p_target_id: id.parse(req.params.id), p_active: b.active, p_reason: b.reason,
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- audit: actions
const clean = (q: Record<string, unknown>) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== ''));

adminRouter.get('/audit/actions', async (req, res) => {
  const f = z.object({
    role: z.enum(['FRONT_DESK', 'LAB_OFFICER', 'ADMIN', 'SYSTEM']).optional(),
    who: z.string().trim().optional(),
    signins: z.enum(['0', '1']).default('0'),
  }).parse(clean(req.query));
  res.json(await query(
    `SELECT * FROM (
       SELECT c.context_id, c.started_at, c.action_name, c.acting_role, c.reason,
              NVL(s.full_name, CASE WHEN c.acting_role = 'SYSTEM' THEN 'System' ELSE c.db_user END) AS who,
              (SELECT COUNT(*) FROM audit_log a WHERE a.context_id = c.context_id) AS rows_changed,
              (SELECT COUNT(*) FROM change_context k START WITH k.parent_context_id = c.context_id
                 CONNECT BY PRIOR k.context_id = k.parent_context_id) AS follow_ups
       FROM change_context c LEFT JOIN staff s ON s.staff_id = c.staff_id
       WHERE c.is_automatic = 'N'
         AND (:sg = 1 OR c.action_name NOT LIKE 'SIGN_IN%')
         AND (:r IS NULL OR c.acting_role = :r)
         AND (:w IS NULL OR UPPER(s.full_name) LIKE '%' || UPPER(:w) || '%'))
     WHERE rows_changed > 0 OR follow_ups > 0 OR action_name LIKE 'SIGN_IN%'
     ORDER BY context_id DESC FETCH FIRST 200 ROWS ONLY`,
    { r: f.role ?? null, w: f.who || null, sg: f.signins === '1' ? 1 : 0 }));
});

// One action and everything it caused: the action itself, then each automatic
// follow-up (nested), each with its state changes and row changes.
adminRouter.get('/audit/actions/:id', async (req, res) => {
  const contextId = id.parse(req.params.id);
  const contexts = await query<{ context_id: number }>(
    `SELECT c.context_id, c.parent_context_id, LEVEL - 1 AS depth, c.action_name, c.acting_role, c.reason,
            c.is_automatic, c.started_at,
            NVL(s.full_name, CASE WHEN c.acting_role = 'SYSTEM' THEN 'System' ELSE c.db_user END) AS who
     FROM change_context c LEFT JOIN staff s ON s.staff_id = c.staff_id
     START WITH c.context_id = :c CONNECT BY PRIOR c.context_id = c.parent_context_id
     ORDER SIBLINGS BY c.context_id`, { c: contextId });
  if (contexts.length === 0) { res.status(404).json({ error: 'No such action' }); return; }
  const ids = contexts.map((c) => c.context_id);
  const binds: Record<string, number> = {};
  const list = ids.map((v, i) => { binds[`i${i}`] = v; return `:i${i}`; }).join(',');
  const [statuses, rows, tests, alerts] = await Promise.all([
    query<{ context_id: number }>(
      `SELECT h.context_id, h.entity, h.entity_id, h.from_status, h.to_status, ${LABEL} AS label
       FROM status_history h WHERE h.context_id IN (${list}) ORDER BY h.history_id`, binds),
    query<{ context_id: number }>(
      `SELECT audit_id, context_id, table_name, row_pk, operation, old_data, new_data
       FROM audit_log WHERE context_id IN (${list}) ORDER BY audit_id`, binds),
    query<{ context_id: number }>(
      `SELECT t.context_id, d.donation_code, t.test_name, t.old_result, t.new_result
       FROM test_result_audit t JOIN donations d ON d.donation_id = t.donation_id
       WHERE t.context_id IN (${list}) ORDER BY t.test_audit_id`, binds),
    query<{ context_id: number }>(
      `SELECT context_id, alert_id, severity, target_role, message FROM alerts WHERE context_id IN (${list})`, binds),
  ]);
  res.json(contexts.map((c) => ({
    ...c,
    statuses: statuses.filter((s) => s.context_id === c.context_id),
    rows: rows.filter((r) => r.context_id === c.context_id),
    tests: tests.filter((t) => t.context_id === c.context_id),
    alerts: alerts.filter((a) => a.context_id === c.context_id),
  })));
});

// ---------------------------------------------------------------- audit: state changes
const LABEL = `CASE h.entity
  WHEN 'BAG'      THEN (SELECT barcode FROM blood_bags WHERE bag_id = h.entity_id)
  WHEN 'DONATION' THEN (SELECT donation_code FROM donations WHERE donation_id = h.entity_id)
  ELSE (SELECT 'Request ' || r.request_id || ' - ' || p.full_name FROM blood_requests r
        JOIN patients p ON p.patient_id = r.patient_id WHERE r.request_id = h.entity_id) END`;

adminRouter.get('/audit/statuses', async (req, res) => {
  const f = z.object({
    entity: z.enum(['DONATION', 'BAG', 'REQUEST']).optional(),
    q: z.string().trim().optional(),
  }).parse(clean(req.query));
  res.json(await query(
    `SELECT * FROM (
       SELECT h.history_id, h.changed_at, h.entity, h.entity_id, h.from_status, h.to_status,
              h.who, h.acting_role, h.action_name, h.reason, h.is_automatic, h.context_id, ${LABEL} AS label
       FROM v_status_trail h
       WHERE (:e IS NULL OR h.entity = :e))
     WHERE :q IS NULL OR UPPER(label) LIKE '%' || UPPER(:q) || '%'
     ORDER BY history_id DESC FETCH FIRST 300 ROWS ONLY`,
    { e: f.entity ?? null, q: f.q || null }));
});

// ---------------------------------------------------------------- audit: test results
adminRouter.get('/audit/tests', async (req, res) => {
  const all = req.query.all === '1';
  res.json(await query(
    `SELECT t.test_audit_id, t.changed_at, t.donation_id, t.donation_code, t.donor_id, d.full_name AS donor_name,
            t.test_name, t.old_result, t.new_result, t.kind, t.who, t.reason, t.context_id
     FROM v_test_changes t JOIN donors d ON d.donor_id = t.donor_id
     WHERE :all_ = 1 OR t.kind = 'CHANGED'
     ORDER BY t.test_audit_id DESC FETCH FIRST 300 ROWS ONLY`,
    { all_: all ? 1 : 0 }));
});

// ---------------------------------------------------------------- audit: raw rows
adminRouter.get('/audit/rows', async (req, res) => {
  const f = z.object({
    table: z.string().trim().toUpperCase().optional(),
    pk: z.string().trim().optional(),
  }).parse(clean(req.query));
  res.json(await query(
    `SELECT audit_id, changed_at, table_name, row_pk, operation, context_id, action_name, acting_role,
            who, reason, is_automatic, old_data, new_data
     FROM v_audit_trail
     WHERE (:t IS NULL OR table_name = :t) AND (:p IS NULL OR row_pk = :p)
     ORDER BY audit_id DESC FETCH FIRST 200 ROWS ONLY`,
    { t: f.table ?? null, p: f.pk ?? null }));
});

// a row as it was at a past moment (rebuilt from the audit log)
adminRouter.get('/audit/as-of', async (req, res) => {
  const f = z.object({
    table: z.string().trim().toUpperCase().regex(/^[A-Z_]+$/),
    pk: z.string().trim().min(1),
    at: z.string().trim().min(10),
  }).parse(req.query);
  const row = await queryOne<{ data: string | null }>(
    `SELECT pkg_provenance.reconstruct_as_of(:t, :p, TO_TIMESTAMP_TZ(:a, 'YYYY-MM-DD"T"HH24:MI:SS.FF TZH:TZM')) AS data FROM dual`,
    { t: f.table, p: f.pk, a: normaliseTime(f.at) });
  res.json({ data: row?.data ? JSON.parse(row.data) : null });
});

function normaliseTime(s: string): string {
  // accepts "2026-12-08T14:30" or a full ISO string; the API runs in +06:00
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw Object.assign(new Error('ORA-20999: Invalid time'), {});
  const t = new Date(d.getTime() + 6 * 3600 * 1000).toISOString().replace('Z', '');
  return `${t} +06:00`;
}

adminRouter.get('/audit/verify', async (_req, res) => {
  const row = await queryOne<{ broken: number; total: number }>(
    `SELECT pkg_provenance.verify_audit_chain AS broken, (SELECT COUNT(*) FROM audit_log) AS total FROM dual`);
  res.json({ ok: row?.broken === 0, brokenAt: row?.broken || null, rows: row?.total ?? 0 });
});
