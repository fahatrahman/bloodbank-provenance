// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/common.ts
// Things every signed-in role needs: lookup lists, alerts, dashboard numbers.
import { Router } from 'express';
import { z } from 'zod';
import { query, queryOne } from '../db/oracle.js';
import { callProcedure } from '../db/callProcedure.js';
import { id, reason } from '../schemas/index.js';

export const commonRouter = Router();

commonRouter.get('/lookups', async (_req, res) => {
  const [facilities, units, componentTypes, testTypes] = await Promise.all([
    query(`SELECT facility_id, facility_name, facility_type FROM facilities ORDER BY facility_id`),
    query(`SELECT u.unit_id, u.unit_code, u.unit_type, u.min_temp_c, u.max_temp_c, u.unit_status, f.facility_name
           FROM storage_units u JOIN facilities f ON f.facility_id = u.facility_id ORDER BY u.unit_code`),
    query(`SELECT type_code, type_name, shelf_life_days FROM component_types ORDER BY type_code`),
    query(`SELECT test_code, test_name, is_infectious FROM test_types ORDER BY is_infectious DESC, test_code`),
  ]);
  res.json({ facilities, units, componentTypes, testTypes });
});

// Alerts for the signed-in role (the admin sees all of them, but can only
// acknowledge the ones sent to the admin)
commonRouter.get('/alerts', async (req, res) => {
  const all = req.query.status === 'all';
  const rows = await query(
    `SELECT a.alert_id, a.alert_type, a.severity, a.target_role, a.entity_type, a.entity_id, a.message,
            a.alert_status, a.created_at, a.context_id, s.full_name AS acknowledged_by, a.acknowledged_at,
            a.ack_note, CASE WHEN a.target_role = :role THEN 'Y' ELSE 'N' END AS can_ack
     FROM alerts a LEFT JOIN staff s ON s.staff_id = a.acknowledged_by
     WHERE (:role = 'ADMIN' OR a.target_role = :role)
       AND (:all_ = 1 OR a.alert_status = 'OPEN')
     ORDER BY a.alert_id DESC FETCH FIRST 200 ROWS ONLY`,
    { role: req.user!.role, all_: all ? 1 : 0 },
  );
  res.json(rows);
});

commonRouter.post('/alerts/:id/ack', async (req, res) => {
  const b = z.object({ note: reason }).parse(req.body);
  await callProcedure('pkg_blood_ops.acknowledge_alert', {
    p_staff_id: req.user!.staffId, p_alert_id: id.parse(req.params.id), p_note: b.note,
  });
  res.json({ ok: true });
});

// Numbers for the menu badges: how much work is waiting in each section
commonRouter.get('/counts', async (req, res) => {
  const role = req.user!.role;
  const alerts = await queryOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM alerts WHERE alert_status = 'OPEN' AND target_role = :role`, { role });
  const out: Record<string, number> = { alerts: alerts?.n ?? 0 };
  if (role === 'LAB_OFFICER') {
    const r = await queryOne<Record<string, number>>(
      `SELECT (SELECT COUNT(*) FROM donations WHERE status IN ('REGISTERED', 'COLLECTED')) AS collections,
              (SELECT COUNT(DISTINCT t.donation_id) FROM lab_tests t JOIN donations d ON d.donation_id = t.donation_id
               WHERE t.result = 'PENDING' AND d.status IN ('COLLECTED', 'SEPARATED')) AS tests,
              (SELECT COUNT(*) FROM transfusion_requests WHERE status IN ('SAMPLE_COLLECTED', 'CROSSMATCHING', 'APPROVED')) AS requests
       FROM dual`);
    Object.assign(out, r);
  } else if (role === 'FRONT_DESK') {
    const r = await queryOne<Record<string, number>>(
      `SELECT COUNT(*) AS requests FROM transfusion_requests WHERE status IN ('REQUESTED', 'DELIVERED')`);
    Object.assign(out, r);
  } else {
    const r = await queryOne<Record<string, number>>(
      `SELECT COUNT(*) AS decisions FROM blood_components WHERE status IN ('QUARANTINED', 'RECALLED')
         AND component_id IN (SELECT entity_id FROM audit_status_history WHERE entity_type = 'COMPONENT' AND from_status IS NOT NULL)`);
    Object.assign(out, r);
  }
  res.json(out);
});

commonRouter.get('/dashboard', async (req, res) => {
  const [stock, requests, alerts, today] = await Promise.all([
    query(`SELECT type_code, blood_group, COUNT(*) AS bags FROM blood_components
           WHERE status = 'AVAILABLE' GROUP BY type_code, blood_group ORDER BY type_code, blood_group`),
    query(`SELECT status, COUNT(*) AS n FROM transfusion_requests GROUP BY status ORDER BY status`),
    queryOne(`SELECT COUNT(*) AS n FROM alerts WHERE alert_status = 'OPEN' AND (:role = 'ADMIN' OR target_role = :role)`,
      { role: req.user!.role }),
    queryOne(`SELECT COUNT(*) AS actions, SUM(CASE WHEN is_cascade = 'Y' THEN 1 ELSE 0 END) AS cascades
              FROM change_context WHERE started_at >= TRUNC(SYSTIMESTAMP)`),
  ]);
  const statuses = await query(`SELECT status, COUNT(*) AS n FROM blood_components GROUP BY status ORDER BY status`);
  res.json({ stock, requests, bagStatuses: statuses, openAlerts: alerts, today });
});

// read-only lists the forms need (donors / patients / requests are read by all roles)
commonRouter.get('/donors', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  res.json(await query(
    `SELECT donor_id, national_id, full_name, blood_group, eligibility_status, deferred_until, last_donation
     FROM v_donors
     WHERE :q IS NULL OR UPPER(full_name) LIKE '%' || UPPER(:q) || '%' OR national_id LIKE '%' || :q || '%'
     ORDER BY full_name FETCH FIRST 200 ROWS ONLY`, { q: q || null }));
});

commonRouter.get('/patients', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  res.json(await query(
    `SELECT patient_id, hospital_no, full_name, blood_group, ward, facility_name FROM v_patients
     WHERE :q IS NULL OR UPPER(full_name) LIKE '%' || UPPER(:q) || '%' OR UPPER(hospital_no) LIKE '%' || UPPER(:q) || '%'
     ORDER BY full_name FETCH FIRST 200 ROWS ONLY`, { q: q || null }));
});

commonRouter.get('/requests', async (req, res) => {
  const status = String(req.query.status ?? '') || null;
  res.json(await query(
    `SELECT r.request_id, p.patient_id, p.hospital_no, p.full_name AS patient, p.blood_group AS patient_group,
            r.type_code, r.units_requested, r.urgency, r.status, r.requesting_doctor, r.requested_at,
            (SELECT COUNT(*) FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
             WHERE x.request_id = r.request_id AND x.approval_status = 'APPROVED'
               AND c.status IN ('RESERVED', 'ISSUED', 'TRANSFUSED')) AS units_ready
     FROM transfusion_requests r JOIN patients p ON p.patient_id = r.patient_id
     WHERE :status IS NULL OR r.status = :status
        OR (:status = 'OPEN' AND r.status NOT IN ('COMPLETED', 'CANCELLED'))
     ORDER BY CASE r.urgency WHEN 'EMERGENCY' THEN 0 WHEN 'URGENT' THEN 1 ELSE 2 END, r.request_id DESC`,
    { status }));
});

commonRouter.get('/requests/:id', async (req, res) => {
  const requestId = id.parse(req.params.id);
  const request = await queryOne(
    `SELECT r.*, p.full_name AS patient, p.hospital_no, p.blood_group AS patient_group
     FROM transfusion_requests r JOIN patients p ON p.patient_id = r.patient_id WHERE r.request_id = :id`,
    { id: requestId });
  if (!request) {
    res.status(404).json({ error: 'No such request' });
    return;
  }
  const [crossmatches, transfusions, history] = await Promise.all([
    query(`SELECT x.crossmatch_id, x.component_id, c.barcode, c.blood_group, c.status AS bag_status,
                  x.system_check, x.lab_result, x.approval_status, x.approval_reason, x.performed_at,
                  ps.full_name AS performed_by, aps.full_name AS approved_by
           FROM crossmatches x JOIN blood_components c ON c.component_id = x.component_id
           JOIN staff ps ON ps.staff_id = x.performed_by LEFT JOIN staff aps ON aps.staff_id = x.approved_by
           WHERE x.request_id = :id ORDER BY x.crossmatch_id`, { id: requestId }),
    query(`SELECT t.transfusion_id, c.barcode, t.started_at, t.is_emergency, t.emergency_reason,
                  (SELECT COUNT(*) FROM adverse_reactions a WHERE a.transfusion_id = t.transfusion_id) AS reactions
           FROM transfusions t JOIN blood_components c ON c.component_id = t.component_id
           WHERE t.request_id = :id`, { id: requestId }),
    query(`SELECT h.changed_at, h.from_status, h.to_status, h.acting_role, NVL(s.full_name, '(system)') AS who,
                  NVL(h.reason, c.reason) AS reason, h.is_override
           FROM audit_status_history h JOIN change_context c ON c.context_id = h.context_id
           LEFT JOIN staff s ON s.staff_id = c.staff_id
           WHERE h.entity_type = 'REQUEST' AND h.entity_id = :id ORDER BY h.changed_at, h.history_id`, { id: requestId }),
  ]);
  res.json({ request, crossmatches, transfusions, history });
});
