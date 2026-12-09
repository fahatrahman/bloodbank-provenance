// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/lab.ts
// Lab officer actions: collection, separation, tests, storage, pooling and
// splitting, crossmatch approve/reject, issue, emergency release, taking a
// clearance back (quarantine), temperature readings.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/oracle.js';
import { callProcedure } from '../db/callProcedure.js';
import { id, optionalReason, reason, testResult } from '../schemas/index.js';

export const labRouter = Router();
const P = 'pkg_blood_ops.';

// ---------- donations and tests ----------
labRouter.get('/donations', async (req, res) => {
  const status = String(req.query.status ?? '') || null;
  res.json(await query(
    `SELECT d.donation_id, d.donation_code, d.status, d.created_at, d.collection_time, d.volume_ml,
            o.donor_id, o.full_name AS donor, o.blood_group AS donor_group,
            (SELECT COUNT(*) FROM lab_tests t WHERE t.donation_id = d.donation_id AND t.result = 'PENDING') AS pending_tests,
            (SELECT COUNT(*) FROM component_lineage l WHERE l.parent_donation_id = d.donation_id) AS bags
     FROM donations d JOIN donors o ON o.donor_id = d.donor_id
     WHERE (:status IS NULL AND d.status IN ('REGISTERED', 'COLLECTED', 'SEPARATED'))
        OR d.status = :status OR :status = 'ALL'
     ORDER BY d.donation_id DESC FETCH FIRST 200 ROWS ONLY`, { status }));
});

labRouter.get('/donations/:id/tests', async (req, res) => {
  res.json(await query(
    `SELECT t.test_code, tt.test_name, tt.is_infectious, t.result, t.result_value, t.tested_at, s.full_name AS tested_by
     FROM lab_tests t JOIN test_types tt ON tt.test_code = t.test_code LEFT JOIN staff s ON s.staff_id = t.tested_by
     WHERE t.donation_id = :id ORDER BY tt.is_infectious DESC, t.test_code`, { id: id.parse(req.params.id) }));
});

// The Tests section: donations with all their test results.
//   todo   = blood taken, some test still pending
//   passed = every test negative, bags cleared to stock
//   failed = a test was positive, bags withdrawn
labRouter.get('/tests', async (req, res) => {
  const tab = z.enum(['todo', 'passed', 'failed']).default('todo').parse(req.query.tab || undefined);
  const where = tab === 'todo'
    ? `d.status IN ('COLLECTED', 'SEPARATED') AND EXISTS (SELECT 1 FROM lab_tests t WHERE t.donation_id = d.donation_id AND t.result = 'PENDING')`
    : tab === 'passed' ? `d.status = 'CLEARED'` : `d.status = 'REJECTED'`;
  const donations = await query<{ donation_id: number }>(
    `SELECT d.donation_id, d.donation_code, d.status, d.collection_time, o.donor_id, o.full_name AS donor,
            o.blood_group AS donor_group, o.eligibility_status,
            (SELECT COUNT(*) FROM component_lineage l WHERE l.parent_donation_id = d.donation_id) AS bags,
            (SELECT MAX(t.tested_at) FROM lab_tests t WHERE t.donation_id = d.donation_id) AS last_tested,
            (SELECT COUNT(*) FROM audit_lab_results a WHERE a.donation_id = d.donation_id
               AND a.old_result IS NOT NULL AND a.old_result <> 'PENDING') AS corrections
     FROM donations d JOIN donors o ON o.donor_id = d.donor_id
     WHERE ${where}
     ORDER BY ${tab === 'todo' ? 'd.collection_time' : 'last_tested DESC NULLS LAST'} FETCH FIRST 60 ROWS ONLY`);
  const ids = donations.map((d) => d.donation_id);
  const tests = ids.length === 0 ? [] : await query<{ donation_id: number }>(
    `SELECT t.donation_id, t.test_code, tt.test_name, tt.is_infectious, t.result, t.result_value, t.tested_at,
            s.full_name AS tested_by
     FROM lab_tests t JOIN test_types tt ON tt.test_code = t.test_code LEFT JOIN staff s ON s.staff_id = t.tested_by
     WHERE t.donation_id IN (${ids.map((_, i) => `:d${i}`).join(',')})
     ORDER BY tt.is_infectious DESC, t.test_code`, Object.fromEntries(ids.map((v, i) => [`d${i}`, v])));
  res.json(donations.map((d) => ({ ...d, tests: tests.filter((t) => t.donation_id === d.donation_id) })));
});

// One donation's lab report: every result ever entered, old -> new
labRouter.get('/donations/:id/report-history', async (req, res) => {
  res.json(await query(
    `SELECT a.lab_audit_id, a.changed_at, a.test_code, a.old_result, a.new_result, a.old_value, a.new_value,
            NVL(s.full_name, '(system)') AS who, c.reason, c.action_name, c.context_id
     FROM audit_lab_results a JOIN change_context c ON c.context_id = a.context_id
     LEFT JOIN staff s ON s.staff_id = a.tested_by
     WHERE a.donation_id = :id ORDER BY a.changed_at, a.lab_audit_id`, { id: id.parse(req.params.id) }));
});

// The whole report of one donation in one action
labRouter.post('/donations/:id/report', async (req, res) => {
  const b = z.object({
    results: z.array(z.object({
      testCode: z.string().trim().regex(/^[A-Z_]{2,10}$/),
      result: z.enum(['NEGATIVE', 'POSITIVE', 'DONE']),
      value: z.string().trim().regex(/^(A|B|AB|O)[+-]$/).optional(),
    })).min(1).max(20),
    reason: optionalReason,
  }).parse(req.body);
  await callProcedure(P + 'record_test_report', {
    p_staff_id: req.user!.staffId, p_donation_id: id.parse(req.params.id),
    p_results: b.results.map((r) => `${r.testCode}=${r.result}${r.value ? ':' + r.value : ''}`).join(','),
    p_reason: b.reason ?? null,
  });
  res.json({ ok: true });
});

labRouter.post('/donations/:id/collect', async (req, res) => {
  const b = z.object({ volume: z.coerce.number().int().min(100).max(600), hemoglobin: z.coerce.number().min(5).max(25) }).parse(req.body);
  await callProcedure(P + 'record_collection', {
    p_staff_id: req.user!.staffId, p_donation_id: id.parse(req.params.id), p_volume_ml: b.volume, p_hemoglobin: b.hemoglobin,
  });
  res.json({ ok: true });
});

labRouter.post('/donations/:id/separate', async (req, res) => {
  const b = z.object({ types: z.array(z.enum(['RBC', 'PLASMA', 'PLATELETS', 'CRYO'])).min(1) }).parse(req.body);
  await callProcedure(P + 'separate_components', {
    p_staff_id: req.user!.staffId, p_donation_id: id.parse(req.params.id), p_type_list: b.types.join(','),
  });
  res.json({ ok: true });
});

labRouter.post('/donations/:id/tests', async (req, res) => {
  const t = testResult.parse(req.body);
  await callProcedure(P + 'record_test_result', {
    p_staff_id: req.user!.staffId, p_donation_id: id.parse(req.params.id), p_test_code: t.testCode,
    p_result: t.result, p_value: t.value ?? null, p_reason: t.reason ?? null,
  });
  res.json({ ok: true });
});

// ---------- bags ----------
labRouter.get('/inventory', async (req, res) => {
  const status = String(req.query.status ?? '') || null;
  const type = String(req.query.type ?? '') || null;
  res.json(await query(
    `SELECT component_id, barcode, type_code, blood_group, volume_ml, status, unit_code, facility_name, expires_at, days_left
     FROM v_inventory
     WHERE (:status IS NULL OR status = :status) AND (:type IS NULL OR type_code = :type)
     ORDER BY type_code, blood_group, expires_at`, { status, type }));
});

labRouter.post('/components/:id/move', async (req, res) => {
  const b = z.object({ unitId: id, reason: optionalReason }).parse(req.body);
  await callProcedure(P + 'move_component', {
    p_staff_id: req.user!.staffId, p_component_id: id.parse(req.params.id), p_to_unit_id: b.unitId, p_reason: b.reason ?? null,
  });
  res.json({ ok: true });
});

labRouter.post('/components/:id/quarantine', async (req, res) => {
  const b = z.object({ reason, wholeDonor: z.boolean().default(false) }).parse(req.body);
  await callProcedure(P + 'quarantine_component', {
    p_staff_id: req.user!.staffId, p_component_id: id.parse(req.params.id), p_reason: b.reason,
    p_whole_donor: b.wholeDonor ? 'Y' : 'N',
  });
  res.json({ ok: true });
});

labRouter.post('/components/:id/split', async (req, res) => {
  const b = z.object({ parts: z.coerce.number().int().min(2).max(4) }).parse(req.body);
  await callProcedure(P + 'split_component', {
    p_staff_id: req.user!.staffId, p_component_id: id.parse(req.params.id), p_parts: b.parts,
  });
  res.json({ ok: true });
});

labRouter.post('/components/pool', async (req, res) => {
  const b = z.object({ barcodes: z.array(z.string().trim().min(3)).min(2).max(6) }).parse(req.body);
  const out = await callProcedure(P + 'pool_components', {
    p_staff_id: req.user!.staffId, p_barcodes: b.barcodes.join(','),
  }, ['o_component_id']);
  res.status(201).json({ componentId: out.o_component_id });
});

// ---------- crossmatch, issue, emergency ----------
// Available bags of the requested type, with the rules' pre-check for this patient
labRouter.get('/requests/:id/candidates', async (req, res) => {
  res.json(await query(
    `SELECT c.component_id, c.barcode, c.blood_group, c.volume_ml, c.expires_at, u.unit_code,
            CASE WHEN p.blood_group IS NULL THEN 'UNKNOWN'
                 WHEN EXISTS (SELECT 1 FROM blood_compatibility bc WHERE bc.type_code = c.type_code
                              AND bc.donor_group = c.blood_group AND bc.patient_group = p.blood_group)
                 THEN 'COMPATIBLE' ELSE 'INCOMPATIBLE' END AS rule_check
     FROM transfusion_requests r
     JOIN patients p ON p.patient_id = r.patient_id
     JOIN blood_components c ON c.type_code = r.type_code AND c.status = 'AVAILABLE' AND c.expires_at > SYSTIMESTAMP
     LEFT JOIN storage_units u ON u.unit_id = c.current_unit_id
     WHERE r.request_id = :id
       AND NOT EXISTS (SELECT 1 FROM crossmatches x WHERE x.request_id = r.request_id AND x.component_id = c.component_id)
     ORDER BY CASE WHEN c.blood_group = p.blood_group THEN 0 ELSE 1 END, rule_check, c.expires_at`,
    { id: id.parse(req.params.id) }));
});

labRouter.post('/requests/:id/crossmatch', async (req, res) => {
  const b = z.object({ componentId: id, labResult: z.enum(['COMPATIBLE', 'INCOMPATIBLE']) }).parse(req.body);
  const out = await callProcedure(P + 'perform_crossmatch', {
    p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_component_id: b.componentId,
    p_lab_result: b.labResult,
  }, ['o_crossmatch_id']);
  res.status(201).json({ crossmatchId: out.o_crossmatch_id });
});

labRouter.post('/crossmatches/:id/approve', async (req, res) => {
  const b = z.object({ reason: optionalReason }).parse(req.body);
  await callProcedure(P + 'approve_crossmatch', {
    p_staff_id: req.user!.staffId, p_crossmatch_id: id.parse(req.params.id), p_reason: b.reason ?? null,
  });
  res.json({ ok: true });
});

labRouter.post('/crossmatches/:id/reject', async (req, res) => {
  const b = z.object({ reason }).parse(req.body);
  await callProcedure(P + 'reject_crossmatch', {
    p_staff_id: req.user!.staffId, p_crossmatch_id: id.parse(req.params.id), p_reason: b.reason,
  });
  res.json({ ok: true });
});

labRouter.post('/requests/:id/no-match', async (req, res) => {
  const b = z.object({ reason }).parse(req.body);
  await callProcedure(P + 'mark_no_match', { p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_reason: b.reason });
  res.json({ ok: true });
});

labRouter.post('/requests/:id/issue', async (req, res) => {
  await callProcedure(P + 'issue_components', { p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id) });
  res.json({ ok: true });
});

labRouter.post('/requests/:id/emergency', async (req, res) => {
  const b = z.object({ componentId: id, reason }).parse(req.body);
  await callProcedure(P + 'emergency_release', {
    p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_component_id: b.componentId, p_reason: b.reason,
  });
  res.json({ ok: true });
});

labRouter.post('/requests/:id/late-crossmatch', async (req, res) => {
  const b = z.object({ componentId: id, labResult: z.enum(['COMPATIBLE', 'INCOMPATIBLE']) }).parse(req.body);
  await callProcedure(P + 'record_late_crossmatch', {
    p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_component_id: b.componentId,
    p_lab_result: b.labResult,
  });
  res.json({ ok: true });
});

// ---------- fridges ----------
labRouter.get('/units', async (_req, res) => {
  res.json(await query(
    `SELECT u.unit_id, u.unit_code, u.unit_type, u.min_temp_c, u.max_temp_c, u.unit_status, f.facility_name,
            (SELECT COUNT(*) FROM blood_components c WHERE c.current_unit_id = u.unit_id
               AND c.status IN ('QUARANTINED', 'AVAILABLE', 'RESERVED')) AS bags_in_stock,
            r.temperature_c AS last_temp, r.reading_time AS last_reading
     FROM storage_units u JOIN facilities f ON f.facility_id = u.facility_id
     LEFT JOIN LATERAL (SELECT temperature_c, reading_time FROM temperature_readings t
                        WHERE t.unit_id = u.unit_id ORDER BY reading_time DESC FETCH FIRST 1 ROW ONLY) r ON 1 = 1
     ORDER BY u.unit_code`));
});

labRouter.get('/units/:id/readings', async (req, res) => {
  res.json(await query(
    `SELECT t.reading_id, t.reading_time, t.temperature_c, t.reading_source, s.full_name AS recorded_by,
            CASE WHEN t.temperature_c NOT BETWEEN u.min_temp_c AND u.max_temp_c THEN 'Y' ELSE 'N' END AS out_of_range
     FROM temperature_readings t JOIN storage_units u ON u.unit_id = t.unit_id
     LEFT JOIN staff s ON s.staff_id = t.recorded_by
     WHERE t.unit_id = :id ORDER BY t.reading_time DESC FETCH FIRST 100 ROWS ONLY`, { id: id.parse(req.params.id) }));
});

labRouter.post('/temperature', async (req, res) => {
  const b = z.object({
    unitId: id,
    temperature: z.coerce.number().min(-90).max(60),
    readingTime: z.string().datetime({ offset: true }).optional(),
  }).parse(req.body);
  await callProcedure(P + 'record_temperature', {
    p_staff_id: req.user!.staffId, p_unit_id: b.unitId, p_temperature: b.temperature,
    p_reading_time: b.readingTime ? new Date(b.readingTime) : null,
  });
  res.json({ ok: true });
});
