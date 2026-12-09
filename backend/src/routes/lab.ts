// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/lab.ts
// Lab actions (the admin may use them too): collecting blood, the tests,
// crossmatching a patient's sample, and looking after the bags.
import { Router } from 'express';
import { query } from '../db/oracle.js';
import { callProcedure } from '../db/callProcedure.js';
import { collection, crossmatch, crossmatchFix, id, move, temperature, tests, withReason } from '../schemas/index.js';

export const labRouter = Router();

// ---------------------------------------------------------------- donations and tests
labRouter.get('/donations', async (req, res) => {
  const view = String(req.query.view ?? 'todo');
  const where = view === 'todo' ? `WHERE x.status IN ('COLLECTED', 'TESTING')`
    : view === 'passed' ? `WHERE x.status = 'PASSED'`
    : view === 'failed' ? `WHERE x.status = 'FAILED'` : '';
  res.json(await query(
    `SELECT x.donation_id, x.donation_code, x.status, x.collected_at, x.volume_ml, x.hemoglobin,
            d.donor_id, d.full_name AS donor_name, d.blood_group AS donor_group,
            x.test_hiv AS hiv, x.test_hbv AS hbv, x.test_hcv AS hcv, x.test_syphilis AS syphilis,
            x.test_malaria AS malaria, x.test_blood_group AS blood_group,
            (SELECT LISTAGG(b.component || ':' || b.status, ',') WITHIN GROUP (ORDER BY b.bag_id)
             FROM blood_bags b WHERE b.donation_id = x.donation_id) AS bags,
            (SELECT COUNT(*) FROM test_result_audit t WHERE t.donation_id = x.donation_id AND t.old_result IS NOT NULL) AS corrections
     FROM donations x JOIN donors d ON d.donor_id = x.donor_id
     ${where}
     ORDER BY x.collected_at DESC FETCH FIRST 200 ROWS ONLY`));
});

labRouter.post('/donations', async (req, res) => {
  const b = collection.parse(req.body);
  const out = await callProcedure('pkg_bank.collect_blood', {
    p_staff_id: req.user!.staffId, p_donor_id: b.donorId, p_volume_ml: b.volumeMl,
    p_hemoglobin: b.hemoglobin, p_weight_kg: b.weightKg, p_bp_systolic: b.bpSystolic,
    p_bp_diastolic: b.bpDiastolic, p_pulse: b.pulse, p_temperature: b.temperature,
    p_questions_ok: b.questionsOk ? 'Y' : 'N', p_components: b.components.join(','), p_blood_group: b.bloodGroup ?? null,
  }, ['o_donation_id']);
  res.status(201).json({ donationId: out.o_donation_id });
});

labRouter.post('/donations/:id/start', async (req, res) => {
  await callProcedure('pkg_bank.start_testing', { p_staff_id: req.user!.staffId, p_donation_id: id.parse(req.params.id) });
  res.json({ ok: true });
});

labRouter.post('/donations/:id/tests', async (req, res) => {
  const b = tests.parse(req.body);
  await callProcedure('pkg_bank.record_tests', {
    p_staff_id: req.user!.staffId, p_donation_id: id.parse(req.params.id),
    p_hiv: b.hiv, p_hbv: b.hbv, p_hcv: b.hcv, p_syphilis: b.syphilis, p_malaria: b.malaria,
    p_blood_group: b.bloodGroup, p_reason: b.reason,
  });
  res.json({ ok: true });
});

labRouter.post('/donations/:id/fail', async (req, res) => {
  const { reason } = withReason.parse(req.body);
  await callProcedure('pkg_bank.fail_donation',
    { p_staff_id: req.user!.staffId, p_donation_id: id.parse(req.params.id), p_reason: reason });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- crossmatching
const requestAction = (path: string, proc: string, needsReason = false) => {
  labRouter.post(`/requests/:id/${path}`, async (req, res) => {
    const args: Record<string, number | string> = { p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id) };
    if (needsReason) args.p_reason = withReason.parse(req.body).reason;
    await callProcedure(proc, args);
    res.json({ ok: true });
  });
};
requestAction('crossmatch/start', 'pkg_bank.start_crossmatch');
requestAction('crossmatch/finish', 'pkg_bank.finish_crossmatch');
requestAction('no-match', 'pkg_bank.mark_no_match', true);
requestAction('issue', 'pkg_bank.issue_blood');
requestAction('sample', 'pkg_bank.mark_sample_collected');
requestAction('give', 'pkg_bank.give_blood');

// one bag on its own: each passed bag is issued and given independently
labRouter.post('/requests/:id/bags/:bagId/give', async (req, res) => {
  await callProcedure('pkg_bank.give_bag',
    { p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_bag_id: id.parse(req.params.bagId) });
  res.json({ ok: true });
});

// a wrong crossmatch result: the correction is a new revision, the old one stays
labRouter.post('/crossmatches/:id/correct', async (req, res) => {
  const b = crossmatchFix.parse(req.body);
  await callProcedure('pkg_bank.correct_crossmatch', {
    p_staff_id: req.user!.staffId, p_crossmatch_id: id.parse(req.params.id), p_result: b.result, p_reason: b.reason,
  });
  res.json({ ok: true });
});

labRouter.post('/requests/:id/crossmatch', async (req, res) => {
  const b = crossmatch.parse(req.body);
  await callProcedure('pkg_bank.crossmatch_bag', {
    p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_bag_id: b.bagId, p_result: b.result,
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- bags and fridges
labRouter.post('/bags/:id/quarantine', async (req, res) => {
  const { reason } = withReason.parse(req.body);
  await callProcedure('pkg_bank.quarantine_bag', { p_staff_id: req.user!.staffId, p_bag_id: id.parse(req.params.id), p_reason: reason });
  res.json({ ok: true });
});

labRouter.post('/bags/:id/return', async (req, res) => {
  await callProcedure('pkg_bank.return_bag', { p_staff_id: req.user!.staffId, p_bag_id: id.parse(req.params.id) });
  res.json({ ok: true });
});

labRouter.post('/bags/:id/move', async (req, res) => {
  const b = move.parse(req.body);
  await callProcedure('pkg_bank.move_bag',
    { p_staff_id: req.user!.staffId, p_bag_id: id.parse(req.params.id), p_unit_id: b.unitId, p_reason: b.reason });
  res.json({ ok: true });
});

labRouter.post('/units/:id/temperature', async (req, res) => {
  const b = temperature.parse(req.body);
  await callProcedure('pkg_bank.record_temperature',
    { p_staff_id: req.user!.staffId, p_unit_id: id.parse(req.params.id), p_temp: b.temp });
  res.json({ ok: true });
});
