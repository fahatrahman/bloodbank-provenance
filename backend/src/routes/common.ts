// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/common.ts
// What every signed-in role reads: the lists, the journey of a donor /
// patient request / bag, alerts and the numbers shown in the menu.
import { Router } from 'express';
import { query, queryOne } from '../db/oracle.js';
import { callProcedure } from '../db/callProcedure.js';
import { ack, id, quote } from '../schemas/index.js';
import { donorHistory, patientHistory } from './history.js';

export const commonRouter = Router();

/** Frozen decision inputs (DECISION_INPUTS): what each decision was made on, as it was then.
 *  Also, for the Why / Where / How panel:
 *    cause   - the person's action it came from (when the decision itself was automatic)
 *    ids     - donor, donation and patient, so every record in the chain is a link
 *    effects - the state changes made in the same action or by its automatic follow-ups */
async function decisionsWhere(where: string, binds: Record<string, number>) {
  const rows = await query<Record<string, unknown> & { inputs: string; context_id: number }>(
    `SELECT i.input_id, i.context_id, i.decision, i.outcome, i.revision_no, i.captured_at, i.crossmatch_id, i.bag_id, i.request_id,
            i.donation_id, dn.donor_id, r.patient_id,
            cc.action_name, cc.is_automatic, pc.action_name AS cause_action,
            NVL(cc.reason, pc.reason) AS reason,
            NVL(s.full_name, 'System') AS who,
            JSON_SERIALIZE(i.inputs RETURNING VARCHAR2(4000)) AS inputs
     FROM decision_inputs i
     JOIN change_context cc ON cc.context_id = i.context_id
     LEFT JOIN change_context pc ON pc.context_id = cc.parent_context_id
     LEFT JOIN staff s ON s.staff_id = NVL(cc.staff_id, pc.staff_id)
     LEFT JOIN donations dn ON dn.donation_id = i.donation_id
     LEFT JOIN blood_requests r ON r.request_id = i.request_id
     WHERE ${where}
     ORDER BY i.input_id`, binds);
  if (rows.length === 0) return [];
  const eb: Record<string, number> = {};
  const list = rows.map((r, n) => { eb[`c${n}`] = r.context_id; return `:c${n}`; }).join(',');
  const effects = await query<{ root: number }>(
    `SELECT NVL2(h.parent_context_id, CASE WHEN h.context_id IN (${list}) THEN h.context_id ELSE h.parent_context_id END, h.context_id) AS root,
            h.entity, h.entity_id, h.from_status, h.to_status, h.action_name, h.is_automatic, h.changed_at,
            CASE h.entity WHEN 'BAG' THEN (SELECT barcode FROM blood_bags WHERE bag_id = h.entity_id)
                          WHEN 'DONATION' THEN (SELECT donation_code FROM donations WHERE donation_id = h.entity_id)
                          ELSE 'Request #' || h.entity_id END AS label
     FROM v_status_trail h
     WHERE h.context_id IN (${list}) OR h.parent_context_id IN (${list})
     ORDER BY h.history_id`, eb);
  return rows.map(({ context_id, ...r }) => ({
    ...r, inputs: JSON.parse(r.inputs),
    effects: effects.filter((e) => e.root === context_id).map(({ root: _, ...e }) => e),
  }));
}

const TESTS = ['hiv', 'hbv', 'hcv', 'syphilis', 'malaria', 'blood_group'] as const;

/** status_trail rows for one entity, oldest first */
function trail(entity: 'DONATION' | 'BAG' | 'REQUEST', ids: number[]) {
  if (ids.length === 0) return Promise.resolve([] as Record<string, unknown>[]);
  const binds: Record<string, number | string> = { e: entity };
  const list = ids.map((v, i) => { binds[`i${i}`] = v; return `:i${i}`; }).join(',');
  return query(
    `SELECT entity_id, from_status, to_status, changed_at, who, acting_role, action_name, reason, is_automatic, context_id
     FROM v_status_trail WHERE entity = :e AND entity_id IN (${list}) ORDER BY history_id`, binds);
}

// ---------------------------------------------------------------- menu numbers
commonRouter.get('/counts', async (req, res) => {
  const row = await queryOne(
    `SELECT
       (SELECT COUNT(*) FROM alerts WHERE alert_status = 'OPEN' AND (:role = 'ADMIN' OR target_role = :role)) AS alerts,
       (SELECT COUNT(*) FROM blood_requests WHERE status = 'REQUESTED') AS need_sample,
       (SELECT COUNT(*) FROM blood_requests WHERE status IN ('REQUESTED', 'SAMPLE_COLLECTED', 'CROSSMATCHING', 'NO_MATCH', 'CROSSMATCH_DONE', 'ISSUED')) AS samples,
       (SELECT COUNT(*) FROM blood_bags WHERE status = 'ISSUED') AS to_give,
       (SELECT COUNT(*) FROM donations WHERE status IN ('COLLECTED', 'TESTING')) AS to_test,
       (SELECT COUNT(*) FROM blood_bags WHERE status IN ('QUARANTINED', 'RECALLED')) AS decisions
     FROM dual`,
    { role: req.user!.role });
  res.json(row);
});

// In-stock bags per blood group and kind (the stock cards on every page).
// Bags enter stock by themselves when their donation passes the tests.
commonRouter.get('/stock', async (_req, res) => {
  res.json(await query(
    `SELECT blood_group, component, COUNT(*) AS n FROM blood_bags
     WHERE status = 'IN_STOCK' AND blood_group IS NOT NULL GROUP BY blood_group, component`));
});

commonRouter.get('/units', async (_req, res) => {
  res.json(await query(
    `SELECT u.unit_id, u.unit_code, u.unit_name, u.min_temp_c, u.max_temp_c, u.last_temp_c, u.last_reading_at,
            (SELECT COUNT(*) FROM blood_bags b WHERE b.unit_id = u.unit_id) AS bags
     FROM storage_units u ORDER BY u.unit_code`));
});

// ---------------------------------------------------------------- donors
commonRouter.get('/donors', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  res.json(await query(
    `SELECT d.donor_id, d.national_id, d.full_name, d.sex, d.blood_group, d.eligibility, d.phone, d.date_of_birth,
            -- sent to the lab today and not collected yet: on the lab's "To collect" list
            CASE WHEN d.checked_in_at >= TRUNC(SYSTIMESTAMP)
                  AND NOT EXISTS (SELECT 1 FROM donations x WHERE x.donor_id = d.donor_id AND x.collected_at >= d.checked_in_at)
                 THEN 'Y' ELSE 'N' END AS checked_in,
            TO_CHAR(pkg_common.next_donation_date(d.donor_id), 'DD Mon YYYY') AS next_donation,
            CASE WHEN pkg_common.next_donation_date(d.donor_id) <= TRUNC(SYSDATE) THEN 'Y' ELSE 'N' END AS ready,
            (SELECT COUNT(*) FROM donations x WHERE x.donor_id = d.donor_id) AS donations,
            (SELECT MAX(x.collected_at) FROM donations x WHERE x.donor_id = d.donor_id) AS last_donation,
            (SELECT x.status FROM donations x WHERE x.donor_id = d.donor_id
             ORDER BY x.collected_at DESC FETCH FIRST 1 ROW ONLY) AS last_status
     FROM donors d
     WHERE :q IS NULL OR UPPER(d.full_name) LIKE '%' || UPPER(:q) || '%' OR d.national_id LIKE '%' || :q || '%'
     ORDER BY d.donor_id DESC`,
    { q: q || null }));
});

// The donor's whole journey: each donation, its tests, and where every bag went
commonRouter.get('/donors/:id', async (req, res) => {
  const donorId = id.parse(req.params.id);
  const donor = await queryOne(
    `SELECT donor_id, national_id, full_name, date_of_birth, sex, blood_group, phone, eligibility, registered_at,
            TO_CHAR(pkg_common.next_donation_date(donor_id), 'DD Mon YYYY') AS next_donation,
            CASE WHEN pkg_common.next_donation_date(donor_id) <= TRUNC(SYSDATE) THEN 'Y' ELSE 'N' END AS ready
     FROM donors WHERE donor_id = :d`, { d: donorId });
  if (!donor) { res.status(404).json({ error: 'No such donor' }); return; }

  const donations = await query<Record<string, unknown> & { donation_id: number }>(
    `SELECT x.donation_id, x.donation_code, x.status, x.volume_ml, x.hemoglobin, x.collected_at,
            x.weight_kg, x.bp_systolic, x.bp_diastolic, x.pulse, x.temperature_c,
            c.full_name AS collected_by, t.full_name AS tested_by,
            x.test_hiv AS hiv, x.test_hbv AS hbv, x.test_hcv AS hcv, x.test_syphilis AS syphilis,
            x.test_malaria AS malaria, x.test_blood_group AS blood_group
     FROM donations x
     JOIN staff c      ON c.staff_id = x.collected_by
     LEFT JOIN staff t ON t.staff_id = x.tested_by
     WHERE x.donor_id = :d ORDER BY x.collected_at DESC`, { d: donorId });

  const bags = await query<{ donation_id: number }>(
    `SELECT donation_id, bag_id, barcode, component, blood_group, status, unit_code, expires_at,
            patient_id, patient_name, hospital_no, given_at
     FROM v_bag_fate WHERE donor_id = :d ORDER BY bag_id`, { d: donorId });
  const ids = donations.map((d) => d.donation_id);
  const steps = await trail('DONATION', ids);
  const changes = await query<{ donation_id: number }>(
    `SELECT donation_id, test_name, old_result, new_result, changed_at, who, reason
     FROM v_test_changes WHERE donor_id = :d AND kind = 'CHANGED' ORDER BY test_audit_id`, { d: donorId });

  res.json({
    donor,
    history: await donorHistory(donorId),
    donations: donations.map((d) => ({
      ...d,
      tests: Object.fromEntries(TESTS.map((k) => [k, d[k] ?? null])),
      bags: bags.filter((b) => b.donation_id === d.donation_id),
      steps: steps.filter((s) => s.entity_id === d.donation_id),
      testChanges: changes.filter((c) => c.donation_id === d.donation_id),
    })),
  });
});

// ---------------------------------------------------------------- patients
commonRouter.get('/patients', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  res.json(await query(
    `SELECT p.patient_id, p.hospital_no, p.full_name, p.blood_group, p.ward, p.date_of_birth, p.sex,
            (SELECT COUNT(*) FROM blood_requests r WHERE r.patient_id = p.patient_id
              AND r.status NOT IN ('COMPLETED', 'CANCELLED')) AS open_requests,
            (SELECT COUNT(*) FROM blood_requests r WHERE r.patient_id = p.patient_id) AS requests,
            (SELECT r.status FROM blood_requests r WHERE r.patient_id = p.patient_id
             ORDER BY r.requested_at DESC FETCH FIRST 1 ROW ONLY) AS last_status
     FROM patients p
     WHERE :q IS NULL OR UPPER(p.full_name) LIKE '%' || UPPER(:q) || '%' OR UPPER(p.hospital_no) LIKE '%' || UPPER(:q) || '%'
     ORDER BY p.patient_id DESC`,
    { q: q || null }));
});

commonRouter.get('/patients/:id', async (req, res) => {
  const patientId = id.parse(req.params.id);
  const patient = await queryOne(
    `SELECT patient_id, hospital_no, full_name, date_of_birth, sex, blood_group, ward, registered_at
     FROM patients WHERE patient_id = :p`, { p: patientId });
  if (!patient) { res.status(404).json({ error: 'No such patient' }); return; }
  const requests = await query(
    `SELECT r.request_id, r.component, r.units_needed, r.urgency, r.doctor_name, r.status, r.requested_at,
            -- when it finished (completed or cancelled): used to group requests into visits
            (SELECT MAX(h.changed_at) FROM v_status_trail h WHERE h.entity = 'REQUEST' AND h.entity_id = r.request_id
              AND h.to_status IN ('COMPLETED', 'CANCELLED')) AS closed_at
     FROM blood_requests r WHERE r.patient_id = :p ORDER BY r.requested_at DESC`, { p: patientId });
  const given = await query(
    `SELECT t.transfusion_id, t.request_id, t.given_at,
            b.bag_id, b.barcode, b.component, b.blood_group, dn.donation_code, dn.status AS donation_status
     FROM transfusions t JOIN blood_bags b ON b.bag_id = t.bag_id JOIN donations dn ON dn.donation_id = b.donation_id
     JOIN blood_requests r ON r.request_id = t.request_id
     WHERE r.patient_id = :p ORDER BY t.given_at DESC`, { p: patientId });
  res.json({ patient, requests, given, history: await patientHistory('patient', patientId) });
});

// ---------------------------------------------------------------- requests (patient samples)
const REQUEST_COLUMNS = `
  r.request_id, r.component, r.units_needed, r.urgency, r.doctor_name, r.status, r.requested_at,
  p.patient_id, p.hospital_no, p.full_name AS patient_name, p.blood_group AS patient_group, p.ward,
  (SELECT COUNT(*) FROM v_crossmatch_now x JOIN blood_bags b ON b.bag_id = x.bag_id
   WHERE x.request_id = r.request_id AND x.result = 'COMPATIBLE' AND b.status = 'RESERVED') AS kept,
  (SELECT COUNT(*) FROM v_crossmatch_now x JOIN blood_bags b ON b.bag_id = x.bag_id
   WHERE x.request_id = r.request_id AND x.result = 'COMPATIBLE' AND b.status = 'ISSUED') AS sent,
  (SELECT COUNT(*) FROM transfusions t WHERE t.request_id = r.request_id) AS given`;

commonRouter.get('/requests', async (req, res) => {
  const open = req.query.view !== 'all';
  res.json(await query(
    `SELECT ${REQUEST_COLUMNS}
     FROM blood_requests r JOIN patients p ON p.patient_id = r.patient_id
     WHERE :open = 0 OR r.status NOT IN ('COMPLETED', 'CANCELLED')
     ORDER BY CASE r.urgency WHEN 'URGENT' THEN 0 ELSE 1 END, r.requested_at DESC`,
    { open: open ? 1 : 0 }));
});

// ---------------------------------------------------------------- billing
/** The payment of one request (receipt): amounts, the price list it used, who took it */
export async function paymentOf(requestId: number) {
  const p = await queryOne<Record<string, unknown> & { lines: string }>(
    `SELECT y.payment_id, y.receipt_no, y.request_id, y.units, y.test_charge, y.process_charge, y.total_amount,
            JSON_SERIALIZE(y.lines RETURNING VARCHAR2(4000)) AS lines, y.status, y.paid_at, y.settled_at, y.settle_note,
            pb.full_name AS paid_by, sb.full_name AS settled_by,
            r.component, p.full_name AS patient_name, p.hospital_no, p.ward
     FROM payments y
     JOIN blood_requests r ON r.request_id = y.request_id JOIN patients p ON p.patient_id = r.patient_id
     JOIN staff pb ON pb.staff_id = y.paid_by LEFT JOIN staff sb ON sb.staff_id = y.settled_by
     WHERE y.request_id = :r`, { r: requestId });
  return p ? { ...p, lines: JSON.parse(p.lines) } : null;
}

// the price of a request before it is made, and the stock the database will check
commonRouter.get('/requests/quote', async (req, res) => {
  const q = quote.parse(req.query);
  const rates = await query<{ item_code: string; kind: string; label: string; component: string | null; amount: number }>(
    `SELECT item_code, kind, label, component, amount FROM charge_rates
     WHERE kind = 'TEST' OR component = :c ORDER BY sort_no`, { c: q.component });
  const tests = rates.filter((r) => r.kind === 'TEST');
  const processing = rates.find((r) => r.kind === 'PROCESSING')!;
  const testCharge = tests.reduce((s, r) => s + Number(r.amount), 0);
  const perBag = testCharge + Number(processing.amount);
  const stock = await queryOne<{ available: number }>(
    `SELECT COUNT(*) AS available FROM blood_bags b, patients p
     WHERE p.patient_id = :p AND b.component = :c AND b.status = 'IN_STOCK'
       AND NVL(pkg_common.compatible(b.component, b.blood_group, NVL(p.blood_group, :g)), 'Y') <> 'N'`,
    { p: q.patientId, c: q.component, g: q.bloodGroup ?? null });
  const available = Number(stock?.available ?? 0);
  res.json({ tests, processing, testCharge, perBag, units: q.units, total: perBag * q.units, available, enough: available >= q.units });
});

commonRouter.get('/requests/:id', async (req, res) => {
  const requestId = id.parse(req.params.id);
  const request = await queryOne(
    `SELECT ${REQUEST_COLUMNS}
     FROM blood_requests r JOIN patients p ON p.patient_id = r.patient_id WHERE r.request_id = :r`, { r: requestId });
  if (!request) { res.status(404).json({ error: 'No such request' }); return; }
  const crossmatches = await query(
    `SELECT x.crossmatch_id, x.result, x.done_at, s.full_name AS done_by, x.revision_no, x.correction_reason,
            b.bag_id, b.barcode, b.blood_group, b.status AS bag_status, dn.donation_code,
            d.donor_id, d.full_name AS donor_name,
            t.transfusion_id, t.given_at
     FROM v_crossmatch_now x
     JOIN blood_bags b       ON b.bag_id = x.bag_id
     JOIN donations dn       ON dn.donation_id = b.donation_id
     JOIN donors d           ON d.donor_id = dn.donor_id
     JOIN staff s            ON s.staff_id = x.done_by
     LEFT JOIN transfusions t ON t.bag_id = b.bag_id AND t.request_id = x.request_id
     WHERE x.request_id = :r ORDER BY x.crossmatch_id`, { r: requestId });
  const steps = await trail('REQUEST', [requestId]);
  const decisions = await decisionsWhere('i.request_id = :k', { k: requestId });
  res.json({ request, crossmatches, steps, decisions, payment: await paymentOf(requestId),
    history: await patientHistory('request', requestId) });
});

// in-stock bags of the requested kind, with the ABO/Rh check
commonRouter.get('/requests/:id/candidates', async (req, res) => {
  const requestId = id.parse(req.params.id);
  const bags = await query(
    `SELECT b.bag_id, b.barcode, b.blood_group, b.expires_at, u.unit_code, dn.donation_code,
            d.full_name AS donor_name,
            pkg_common.compatible(b.component, b.blood_group, p.blood_group) AS compatible
     FROM blood_requests r
     JOIN patients p    ON p.patient_id = r.patient_id
     JOIN blood_bags b  ON b.component = r.component AND b.status = 'IN_STOCK'
     JOIN donations dn  ON dn.donation_id = b.donation_id
     JOIN donors d      ON d.donor_id = dn.donor_id
     LEFT JOIN storage_units u ON u.unit_id = b.unit_id
     WHERE r.request_id = :r
       AND NVL(pkg_common.compatible(b.component, b.blood_group, p.blood_group), 'Y') <> 'N'
       AND NOT EXISTS (SELECT 1 FROM crossmatches x WHERE x.request_id = r.request_id AND x.bag_id = b.bag_id)
     ORDER BY CASE pkg_common.compatible(b.component, b.blood_group, p.blood_group) WHEN 'Y' THEN 0 ELSE 1 END,
              CASE WHEN b.blood_group = p.blood_group THEN 0 ELSE 1 END, b.expires_at`,
    { r: requestId });
  // which blood groups can be given to this patient, and how many bags of
  // this kind are still being tested (they may become usable soon)
  const info = await queryOne<{ groups: string | null; testing: number }>(
    `SELECT (SELECT LISTAGG(g.grp, ', ') WITHIN GROUP (ORDER BY g.ord)
             FROM (SELECT 'O-' grp, 1 ord FROM dual UNION ALL SELECT 'O+', 2 FROM dual UNION ALL
                   SELECT 'A-', 3 FROM dual UNION ALL SELECT 'A+', 4 FROM dual UNION ALL
                   SELECT 'B-', 5 FROM dual UNION ALL SELECT 'B+', 6 FROM dual UNION ALL
                   SELECT 'AB-', 7 FROM dual UNION ALL SELECT 'AB+', 8 FROM dual) g
             WHERE pkg_common.compatible(r.component, g.grp, p.blood_group) = 'Y') AS groups,
            (SELECT COUNT(*) FROM blood_bags b WHERE b.component = r.component AND b.status = 'IN_TESTING'
               AND NVL(pkg_common.compatible(b.component, b.blood_group, p.blood_group), 'Y') <> 'N') AS testing
     FROM blood_requests r JOIN patients p ON p.patient_id = r.patient_id
     WHERE r.request_id = :r`, { r: requestId });
  res.json({ bags, groups: info?.groups ?? null, testing: info?.testing ?? 0 });
});

// ---------------------------------------------------------------- bags
commonRouter.get('/bags', async (req, res) => {
  const statuses = String(req.query.status ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const binds: Record<string, string> = {};
  const list = statuses.map((s, i) => { binds[`s${i}`] = s; return `:s${i}`; }).join(',');
  res.json(await query(
    `SELECT bag_id, barcode, component, blood_group, volume_ml, status, expires_at, unit_code,
            donation_id, donation_code, donor_id, donor_name, patient_id, patient_name, given_at,
            ROUND(CAST(expires_at AS DATE) - SYSDATE, 1) AS days_left,
            (SELECT x.request_id FROM v_crossmatch_now x JOIN blood_requests r ON r.request_id = x.request_id
             WHERE x.bag_id = v.bag_id AND x.result = 'COMPATIBLE' AND r.status NOT IN ('CANCELLED')
             ORDER BY x.crossmatch_id DESC FETCH FIRST 1 ROW ONLY) AS request_id,
            (SELECT h.reason FROM v_status_trail h WHERE h.entity = 'BAG' AND h.entity_id = v.bag_id
             ORDER BY h.history_id DESC FETCH FIRST 1 ROW ONLY) AS last_reason
     FROM v_bag_fate v
     ${statuses.length ? `WHERE status IN (${list})` : ''}
     ORDER BY bag_id DESC`, binds));
});

commonRouter.get('/bags/:id', async (req, res) => {
  const bagId = id.parse(req.params.id);
  const bag = await queryOne(
    `SELECT v.*, ROUND(CAST(v.expires_at AS DATE) - SYSDATE, 1) AS days_left
     FROM v_bag_fate v WHERE bag_id = :b`, { b: bagId });
  if (!bag) { res.status(404).json({ error: 'No such bag' }); return; }
  const steps = await trail('BAG', [bagId]);
  const crossmatches = await query(
    `SELECT x.crossmatch_id, x.request_id, x.result, x.done_at, x.revision_no, x.correction_reason,
            CASE WHEN EXISTS (SELECT 1 FROM crossmatches n WHERE n.supersedes_id = x.crossmatch_id) THEN 'Y' ELSE 'N' END AS replaced,
            p.patient_id, p.full_name AS patient_name, r.status AS request_status
     FROM crossmatches x JOIN blood_requests r ON r.request_id = x.request_id JOIN patients p ON p.patient_id = r.patient_id
     WHERE x.bag_id = :b ORDER BY x.crossmatch_id`, { b: bagId });
  const decisions = await decisionsWhere(
    `i.bag_id = :k OR (i.decision = 'SCREENING' AND i.donation_id = (SELECT donation_id FROM blood_bags WHERE bag_id = :k))`,
    { k: bagId });
  res.json({ bag, steps, crossmatches, decisions });
});

// ---------------------------------------------------------------- alerts
commonRouter.get('/alerts', async (req, res) => {
  const all = req.query.status === 'all';
  res.json(await query(
    `SELECT a.alert_id, a.severity, a.target_role, a.entity, a.entity_id, a.message, a.alert_status,
            a.created_at, s.full_name AS acknowledged_by, a.acknowledged_at, a.ack_note,
            CASE a.entity
              WHEN 'BAG'      THEN (SELECT barcode FROM blood_bags WHERE bag_id = a.entity_id)
              WHEN 'DONATION' THEN (SELECT donation_code FROM donations WHERE donation_id = a.entity_id)
              WHEN 'REQUEST'  THEN 'Request ' || a.entity_id
              WHEN 'UNIT'     THEN (SELECT unit_code FROM storage_units WHERE unit_id = a.entity_id)
            END AS entity_label,
            CASE a.entity WHEN 'DONATION' THEN (SELECT donor_id FROM donations WHERE donation_id = a.entity_id) END AS donor_id,
            CASE WHEN a.target_role = :role OR :role = 'ADMIN' THEN 'Y' ELSE 'N' END AS can_ack
     FROM alerts a LEFT JOIN staff s ON s.staff_id = a.acknowledged_by
     WHERE (:role = 'ADMIN' OR a.target_role = :role)
       AND (:all_ = 1 OR a.alert_status = 'OPEN')
     ORDER BY a.alert_id DESC FETCH FIRST 200 ROWS ONLY`,
    { role: req.user!.role, all_: all ? 1 : 0 }));
});

commonRouter.post('/alerts/:id/ack', async (req, res) => {
  const { note } = ack.parse(req.body);
  await callProcedure('pkg_bank.acknowledge_alert',
    { p_staff_id: req.user!.staffId, p_alert_id: id.parse(req.params.id), p_note: note });
  res.json({ ok: true });
});
