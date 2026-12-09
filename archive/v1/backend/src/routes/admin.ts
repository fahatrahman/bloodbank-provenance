// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/admin.ts
// Admin only: the audit trail, decisions on quarantined bags, corrections
// and deletions of records (always with a reason), staff accounts.
import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { query } from '../db/oracle.js';
import { callProcedure } from '../db/callProcedure.js';
import { id, reason, staff } from '../schemas/index.js';

export const adminRouter = Router();

// ---------- audit trail ----------
adminRouter.get('/audit', async (req, res) => {
  const f = z.object({
    table: z.string().trim().toUpperCase().optional(),
    who: z.string().trim().optional(),
    action: z.string().trim().toUpperCase().optional(),
    row: z.string().trim().optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
  }).parse(req.query);
  res.json(await query(
    `SELECT audit_id, changed_at, table_name, row_pk, operation, context_id, parent_context_id, action_name,
            acting_role, who, reason, is_cascade, old_data, new_data
     FROM v_audit_trail
     WHERE (:t IS NULL OR table_name = :t) AND (:w IS NULL OR UPPER(who) LIKE '%' || UPPER(:w) || '%')
       AND (:a IS NULL OR action_name LIKE '%' || :a || '%') AND (:r IS NULL OR row_pk = :r)
     ORDER BY audit_id DESC FETCH FIRST :lim ROWS ONLY`,
    { t: f.table || null, w: f.who || null, a: f.action || null, r: f.row || null, lim: f.limit }));
});

// The audit trail grouped by ACTION: one row per thing a person (or the
// system) did, with how many records it changed and what it set off.
adminRouter.get('/actions', async (req, res) => {
  const f = z.object({
    who: z.string().trim().optional(),
    role: z.enum(['FRONT_DESK', 'LAB_OFFICER', 'ADMIN', 'SYSTEM']).optional(),
    table: z.string().trim().toUpperCase().optional(),
    row: z.string().trim().optional(),
    limit: z.coerce.number().int().min(1).max(300).default(150),
  }).parse(Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== '')));
  // (automatic jobs that found nothing to do are left out)
  res.json(await query(
    `SELECT * FROM (
     SELECT c.context_id, c.started_at, c.action_name, c.acting_role, NVL(s.full_name, '(system)') AS who, c.reason,
            (SELECT COUNT(*) FROM audit_log a WHERE a.context_id = c.context_id) AS rows_changed,
            (SELECT COUNT(*) FROM change_context k START WITH k.parent_context_id = c.context_id
               CONNECT BY PRIOR k.context_id = k.parent_context_id) AS follow_ups,
            (SELECT LISTAGG(DISTINCT a.table_name, ',') FROM audit_log a WHERE a.context_id = c.context_id) AS tables,
            (SELECT MIN(a.table_name || '#' || a.row_pk) FROM audit_log a WHERE a.context_id = c.context_id) AS first_row
     FROM change_context c LEFT JOIN staff s ON s.staff_id = c.staff_id
     WHERE c.is_cascade = 'N'
       AND (:w IS NULL OR UPPER(s.full_name) LIKE '%' || UPPER(:w) || '%')
       AND (:r IS NULL OR c.acting_role = :r)
       AND (:t IS NULL OR EXISTS (
             SELECT 1 FROM audit_log a WHERE a.table_name = :t AND (:rw IS NULL OR a.row_pk = :rw)
               AND a.context_id IN (SELECT k.context_id FROM change_context k
                                    START WITH k.context_id = c.context_id
                                    CONNECT BY PRIOR k.context_id = k.parent_context_id)))
     ) WHERE NOT (acting_role = 'SYSTEM' AND rows_changed = 0 AND follow_ups = 0)
     ORDER BY context_id DESC FETCH FIRST :lim ROWS ONLY`,
    { w: f.who || null, r: f.role || null, t: f.table || null, rw: f.row || null, lim: f.limit }));
});

// One action in full: the action, every automatic follow-up, and every
// record each of them changed (before and after)
adminRouter.get('/actions/:id', async (req, res) => {
  const ctx = id.parse(req.params.id);
  const steps = await query<{ context_id: number }>(
    `SELECT LEVEL AS depth, c.context_id, c.parent_context_id, c.started_at, c.action_name, c.acting_role,
            NVL(s.full_name, '(system)') AS who, c.reason, c.is_cascade, c.db_user, c.client_identifier
     FROM change_context c LEFT JOIN staff s ON s.staff_id = c.staff_id
     START WITH c.context_id = :id CONNECT BY PRIOR c.context_id = c.parent_context_id
     ORDER SIBLINGS BY c.context_id`, { id: ctx });
  const ids = steps.map((s) => s.context_id);
  const changes = ids.length === 0 ? [] : await query(
    `SELECT audit_id, context_id, changed_at, table_name, row_pk, operation, old_data, new_data
     FROM audit_log WHERE context_id IN (${ids.map((_, i) => `:c${i}`).join(',')})
     ORDER BY audit_id`, Object.fromEntries(ids.map((v, i) => [`c${i}`, v])));
  const cause = await query(
    `SELECT LEVEL AS step, c.context_id, c.action_name, c.acting_role, NVL(s.full_name, '(system)') AS who, c.reason
     FROM change_context c LEFT JOIN staff s ON s.staff_id = c.staff_id
     WHERE c.context_id <> :id
     START WITH c.context_id = :id CONNECT BY c.context_id = PRIOR c.parent_context_id ORDER BY step`, { id: ctx });
  res.json({ steps, changes, cause });
});

adminRouter.get('/logins', async (_req, res) => {
  res.json(await query(
    `SELECT l.login_audit_id, l.event_at, l.username_attempted, l.event_type, l.client_ip, s.full_name
     FROM login_audit l LEFT JOIN staff s ON s.staff_id = l.staff_id
     ORDER BY l.login_audit_id DESC FETCH FIRST 200 ROWS ONLY`));
});

// ---------- bags waiting for the admin's decision ----------
adminRouter.get('/quarantine', async (_req, res) => {
  res.json(await query(
    `SELECT c.component_id, c.barcode, c.type_code, c.blood_group, c.status, u.unit_code, c.expires_at,
            h.changed_at AS since, h.acting_role AS by_role, NVL(s.full_name, '(system)') AS by_whom,
            NVL(h.reason, cc.reason) AS reason
     FROM blood_components c
     LEFT JOIN storage_units u ON u.unit_id = c.current_unit_id
     JOIN audit_status_history h ON h.entity_type = 'COMPONENT' AND h.entity_id = c.component_id
      AND h.history_id = (SELECT MAX(history_id) FROM audit_status_history x
                          WHERE x.entity_type = 'COMPONENT' AND x.entity_id = c.component_id)
     JOIN change_context cc ON cc.context_id = h.context_id
     LEFT JOIN staff s ON s.staff_id = cc.staff_id
     WHERE c.status IN ('QUARANTINED', 'RECALLED') AND h.from_status IS NOT NULL
     ORDER BY h.changed_at DESC`));
});

adminRouter.post('/components/:id/discard', async (req, res) => {
  const b = z.object({ reason }).parse(req.body);
  await callProcedure('pkg_blood_ops.discard_component', {
    p_admin_id: req.user!.staffId, p_component_id: id.parse(req.params.id), p_reason: b.reason,
  });
  res.json({ ok: true });
});

adminRouter.post('/components/:id/release', async (req, res) => {
  const b = z.object({ reason }).parse(req.body);
  await callProcedure('pkg_blood_ops.release_component', {
    p_admin_id: req.user!.staffId, p_component_id: id.parse(req.params.id), p_reason: b.reason,
  });
  res.json({ ok: true });
});

// Force a state the rules do not allow: recorded as an OVERRIDE
adminRouter.post('/status-override', async (req, res) => {
  const b = z.object({
    entity: z.enum(['DONATION', 'COMPONENT', 'REQUEST']), entityId: id,
    status: z.string().trim().toUpperCase().min(3).max(20), reason,
  }).parse(req.body);
  await callProcedure('pkg_blood_ops.change_status', {
    p_staff_id: req.user!.staffId, p_entity: b.entity, p_entity_id: b.entityId, p_new_status: b.status, p_reason: b.reason,
  });
  res.json({ ok: true });
});

// ---------- record corrections ----------
adminRouter.get('/records/columns', async (req, res) => {
  const table = z.string().trim().toUpperCase().parse(req.query.table);
  res.json(await query(
    `SELECT column_name, data_type FROM all_tab_columns
     WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = :t
       AND column_name NOT IN ('STATUS', 'PASSWORD_HASH', 'ELIGIBILITY_STATUS', 'CURRENT_UNIT_ID', 'DONATION_CODE', 'BARCODE')
     ORDER BY column_id`, { t: table }));
});

adminRouter.post('/records/correct', async (req, res) => {
  const b = z.object({ table: z.string(), rowId: id, column: z.string(), value: z.string().max(400), reason }).parse(req.body);
  await callProcedure('pkg_admin.correct_record', {
    p_admin_id: req.user!.staffId, p_table: b.table, p_id: b.rowId, p_column: b.column,
    p_new_value: b.value, p_reason: b.reason,
  });
  res.json({ ok: true });
});

adminRouter.post('/records/delete', async (req, res) => {
  const b = z.object({ table: z.string(), rowId: id, reason }).parse(req.body);
  await callProcedure('pkg_admin.delete_record', {
    p_admin_id: req.user!.staffId, p_table: b.table, p_id: b.rowId, p_reason: b.reason,
  });
  res.json({ ok: true });
});

// ---------- staff ----------
adminRouter.get('/staff', async (_req, res) => {
  res.json(await query(
    `SELECT s.staff_id, s.full_name, s.username, s.staff_role, s.is_active, f.facility_name,
            CASE WHEN s.password_hash IS NULL THEN 'N' ELSE 'Y' END AS has_password,
            (SELECT MAX(event_at) FROM login_audit l WHERE l.staff_id = s.staff_id AND l.event_type = 'LOGIN') AS last_login
     FROM staff s JOIN facilities f ON f.facility_id = s.facility_id ORDER BY s.staff_role, s.username`));
});

adminRouter.post('/staff', async (req, res) => {
  const b = staff.parse(req.body);
  const out = await callProcedure('pkg_blood_ops.create_staff', {
    p_admin_id: req.user!.staffId, p_full_name: b.fullName, p_username: b.username,
    p_role: b.role, p_facility_id: b.facilityId,
  }, ['o_staff_id']);
  await callProcedure('pkg_admin.set_password', {
    p_admin_id: req.user!.staffId, p_staff_id: out.o_staff_id, p_hash: await bcrypt.hash(b.password, 10),
  });
  res.status(201).json({ staffId: out.o_staff_id });
});

adminRouter.post('/staff/:id/password', async (req, res) => {
  const b = z.object({ password: z.string().min(8, 'At least 8 characters') }).parse(req.body);
  await callProcedure('pkg_admin.set_password', {
    p_admin_id: req.user!.staffId, p_staff_id: id.parse(req.params.id), p_hash: await bcrypt.hash(b.password, 10),
  });
  res.json({ ok: true });
});

adminRouter.post('/staff/:id/active', async (req, res) => {
  const b = z.object({ active: z.boolean(), reason }).parse(req.body);
  await callProcedure('pkg_admin.set_staff_active', {
    p_admin_id: req.user!.staffId, p_staff_id: id.parse(req.params.id), p_active: b.active ? 'Y' : 'N', p_reason: b.reason,
  });
  res.json({ ok: true });
});
