// Blood Bank Provenance System - CSE464 Term Project
// tests/app/api.test.ts
// The API end to end against the real database:
//   - input checks (400 before the database is asked)
//   - the database's own refusals reach the user as they are
//   - the provenance the pages show (decisions, revisions, history, audit chain)
//   - one full journey: donor -> donation -> tests -> patient -> request ->
//     crossmatch -> corrected -> corrected back -> blood given -> completed
// The journey adds one test donor and one test patient ("API Test ...");
// .\scripts\reset_db.ps1 brings back the clean sample data.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client, stamp } from './client.ts';

let desk: Client, lab: Client, admin: Client;
before(async () => {
  [desk, lab, admin] = await Promise.all([Client.as('desk1'), Client.as('lab1'), Client.as('admin')]);
});

describe('input checks (400, the database is not asked)', () => {
  it('a donor without a date of birth is refused', async () => {
    const r = await desk.post('/desk/donors', { nationalId: '12345', fullName: 'No Birthday', sex: 'M' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /dateOfBirth/);
  });

  it('a crossmatch correction needs a reason', async () => {
    const r = await lab.post('/lab/crossmatches/1/correct', { result: 'COMPATIBLE', reason: 'x' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /reason/);
  });

  it('an id must be a positive number', async () => {
    assert.equal((await desk.post('/desk/donors/abc/check-in')).status, 400);
  });

  it('a blood group must be one of the 8 groups', async () => {
    const r = await desk.post('/desk/requests', { patientId: 1, component: 'RBC', units: 1, urgency: 'ROUTINE', doctor: 'Dr. X', bloodGroup: 'C+', paid: true });
    assert.equal(r.status, 400);
  });

  it('a request is not saved unless the desk marks it paid', async () => {
    const r = await desk.post('/desk/requests', { patientId: 1, component: 'RBC', units: 1, urgency: 'ROUTINE', doctor: 'Dr. X' });
    assert.equal(r.status, 400);
  });

  it('the quote: 6 tests (Tk 755) + processing, per bag', async () => {
    const q = (await desk.get('/requests/quote?patientId=1&component=PLATELETS&units=2')).body;
    assert.equal(q.tests.length, 6);
    assert.equal(q.testCharge, 755);
    assert.equal(q.perBag, 1355);
    assert.equal(q.total, 2710);
    assert.equal(typeof q.enough, 'boolean');
  });
});

describe("the database's refusals reach the user", () => {
  it('unknown donor -> ORA-20116', async () => {
    const r = await desk.post('/desk/donors/999999/check-in');
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'ORA-20116');
  });

  it('a deferred donor cannot be sent to the lab -> ORA-20126', async () => {
    const donors = (await desk.get('/donors')).body as { donor_id: number; eligibility: string }[];
    const deferred = donors.find((d) => d.eligibility !== 'ELIGIBLE');
    assert.ok(deferred, 'the sample data has a deferred donor');
    const r = await desk.post(`/desk/donors/${deferred.donor_id}/check-in`);
    assert.equal(r.body.code, 'ORA-20126');
  });

  it('a donor who gave blood recently -> "Too soon" (ORA-20124)', async () => {
    const donors = (await desk.get('/donors')).body as { donor_id: number; eligibility: string; ready: string }[];
    const waiting = donors.find((d) => d.eligibility === 'ELIGIBLE' && d.ready === 'N');
    assert.ok(waiting);
    const r = await desk.post(`/desk/donors/${waiting.donor_id}/check-in`);
    assert.equal(r.body.code, 'ORA-20124');
    assert.match(r.body.error, /Too soon/);
  });
});

describe('provenance on the pages', () => {
  it('the audit hash chain is intact', async () => {
    const r = await admin.get('/admin/audit/verify');
    assert.equal(r.body.ok, true);
    assert.ok(r.body.rows > 0);
  });

  it('a corrected crossmatch keeps both revisions (bag DN1011-RBC)', async () => {
    const bags = (await lab.get('/bags')).body as { bag_id: number; barcode: string }[];
    const bag = bags.find((b) => b.barcode === 'DN1011-RBC')!;
    const d = (await lab.get(`/bags/${bag.bag_id}`)).body;
    const revs = d.crossmatches.map((x: any) => [x.revision_no, x.result, x.replaced]);
    assert.deepEqual(revs, [[1, 'COMPATIBLE', 'Y'], [2, 'INCOMPATIBLE', 'N']]);
  });

  it('each decision keeps the inputs it was made on', async () => {
    const bags = (await lab.get('/bags')).body as { bag_id: number; barcode: string }[];
    const bag = bags.find((b) => b.barcode === 'DN1011-RBC')!;
    const { decisions } = (await lab.get(`/bags/${bag.bag_id}`)).body;
    const kinds = decisions.map((x: any) => `${x.decision}:${x.outcome}:${x.revision_no}`);
    assert.deepEqual(kinds, ['SCREENING:PASSED:1', 'CROSSMATCH:COMPATIBLE:1', 'CROSSMATCH:INCOMPATIBLE:2']);
    // revision 1 saw the bag in stock; revision 2 saw it kept, and says what it replaces
    assert.equal(decisions[1].inputs.bag_status, 'IN_STOCK');
    assert.equal(decisions[2].inputs.bag_status, 'RESERVED');
    assert.equal(decisions[2].inputs.replaces_result, 'COMPATIBLE');
    assert.equal(decisions[0].inputs.tests.HIV, 'NEGATIVE');
  });

  it('each decision lists what it changed, with links to the records (Why / Where / How panel)', async () => {
    const bags = (await lab.get('/bags')).body as { bag_id: number; barcode: string }[];
    const bag = bags.find((b) => b.barcode === 'DN1011-RBC')!;
    const { decisions } = (await lab.get(`/bags/${bag.bag_id}`)).body;
    const moves = (x: any) => x.effects.filter((e: any) => e.label === 'DN1011-RBC').map((e: any) => `${e.from_status}>${e.to_status}`);
    // screening (automatic, after the lab entered the tests) put the bag in stock
    assert.equal(decisions[0].cause_action, 'RECORD_TESTS');
    assert.deepEqual(moves(decisions[0]), ['IN_TESTING>IN_STOCK']);
    // the pass kept the bag; the correction gave it back to stock
    assert.deepEqual(moves(decisions[1]), ['IN_STOCK>RESERVED']);
    assert.deepEqual(moves(decisions[2]), ['RESERVED>IN_STOCK']);
    assert.ok(decisions[2].donor_id && decisions[2].patient_id);
  });
});

describe('one full journey (test donor and patient)', () => {
  let donorId: number, donationId: number, bagId: number, patientId: number, requestId: number;

  it('front desk registers a donor', async () => {
    const r = await desk.post('/desk/donors', {
      nationalId: `T${stamp}`, fullName: `API Test Donor ${stamp}`, dateOfBirth: '1990-05-05', sex: 'M',
    });
    assert.equal(r.status, 201);
    donorId = r.body.donorId;
  });

  it('lab collects blood after the health check', async () => {
    const r = await lab.post('/lab/donations', {
      donorId, volumeMl: 450, hemoglobin: 14, weightKg: 70, bpSystolic: 120, bpDiastolic: 80,
      pulse: 72, temperature: 36.7, questionsOk: true, components: ['RBC'],
    });
    assert.equal(r.status, 201);
    donationId = r.body.donationId;
  });

  it('the same donor cannot be sent to the lab again today', async () => {
    assert.equal((await desk.post(`/desk/donors/${donorId}/check-in`)).body.code, 'ORA-20124');
  });

  it('all tests negative -> the database passes the donation and stocks the bag', async () => {
    assert.equal((await lab.post(`/lab/donations/${donationId}/start`)).status, 200);
    const r = await lab.post(`/lab/donations/${donationId}/tests`, {
      hiv: 'NEGATIVE', hbv: 'NEGATIVE', hcv: 'NEGATIVE', syphilis: 'NEGATIVE', malaria: 'NEGATIVE', bloodGroup: 'AB-',
    });
    assert.equal(r.status, 200);
    const d = (await desk.get(`/donors/${donorId}`)).body;
    const dn = d.donations.find((x: any) => x.donation_id === donationId);
    assert.equal(dn.status, 'PASSED');
    assert.equal(dn.bags[0].status, 'IN_STOCK');
    assert.equal(dn.bags[0].blood_group, 'AB-');
    bagId = dn.bags[0].bag_id;
  });

  it('front desk registers a patient and requests blood', async () => {
    const p = await desk.post('/desk/patients', {
      hospitalNo: `T-${stamp}`, fullName: `API Test Patient ${stamp}`, dateOfBirth: '1985-02-02', sex: 'F', bloodGroup: 'AB-', ward: 'ICU',
    });
    assert.equal(p.status, 201);
    patientId = p.body.patientId;
    const r = await desk.post('/desk/requests', { patientId, component: 'RBC', units: 1, urgency: 'URGENT', doctor: 'Dr. Test', paid: true });
    assert.equal(r.status, 201);
    requestId = r.body.requestId;
    // the receipt: 1 bag of red cells = Tk 755 tests + Tk 300 processing
    assert.equal(r.body.payment.status, 'PAID');
    assert.equal(r.body.payment.total_amount, 1055);
    assert.equal(r.body.payment.lines.tests.length, 6);
  });

  it('lab: sample, crossmatch passes -> the bag is kept for the patient', async () => {
    assert.equal((await lab.post(`/lab/requests/${requestId}/sample`)).status, 200);
    assert.equal((await lab.post(`/lab/requests/${requestId}/crossmatch`, { bagId, result: 'COMPATIBLE' })).status, 200);
    const d = (await lab.get(`/requests/${requestId}`)).body;
    assert.equal(d.request.kept, 1);
    assert.equal(d.crossmatches[0].bag_status, 'RESERVED');
  });

  it('a wrong crossmatch is corrected: new revision, bag back in stock', async () => {
    const before = (await lab.get(`/requests/${requestId}`)).body.crossmatches[0];
    const r = await lab.post(`/lab/crossmatches/${before.crossmatch_id}/correct`, { result: 'INCOMPATIBLE', reason: 'Repeat test showed agglutination' });
    assert.equal(r.status, 200);
    const d = (await lab.get(`/requests/${requestId}`)).body;
    assert.equal(d.crossmatches[0].revision_no, 2);
    assert.equal(d.crossmatches[0].bag_status, 'IN_STOCK');
    // the replaced decision cannot be corrected again
    const again = await lab.post(`/lab/crossmatches/${before.crossmatch_id}/correct`, { result: 'INCOMPATIBLE', reason: 'again' });
    assert.equal(again.body.code, 'ORA-20141');
  });

  it('corrected back to passed (revision 3), then the blood is given', async () => {
    const cur = (await lab.get(`/requests/${requestId}`)).body.crossmatches[0];
    const r = await lab.post(`/lab/crossmatches/${cur.crossmatch_id}/correct`, { result: 'COMPATIBLE', reason: 'Repeat crossmatch clear: the first reading was wrong' });
    assert.equal(r.status, 200);
    assert.equal((await lab.post(`/lab/requests/${requestId}/give`)).status, 200);
    const d = (await lab.get(`/requests/${requestId}`)).body;
    assert.equal(d.request.status, 'COMPLETED');
    assert.equal(d.crossmatches[0].revision_no, 3);
  });

  it('once the blood has left the lab, the crossmatch cannot be corrected', async () => {
    const cur = (await lab.get(`/requests/${requestId}`)).body.crossmatches[0];
    const r = await lab.post(`/lab/crossmatches/${cur.crossmatch_id}/correct`, { result: 'INCOMPATIBLE', reason: 'too late' });
    assert.equal(r.body.code, 'ORA-20143');
  });

  it('the history tells the whole story, with who did each step', async () => {
    const d = (await desk.get(`/requests/${requestId}`)).body;
    const steps = d.history.map((h: any) => h.decision);
    for (const s of ['Requested', 'Sample collected', 'Passed', 'Corrected to failed', 'Corrected to passed', 'Issued', 'Completed']) {
      assert.ok(steps.includes(s), `history has "${s}" (got ${steps.join(', ')})`);
    }
    const corrected = d.history.find((h: any) => h.decision === 'Corrected to failed');
    assert.equal(corrected.reason, 'Repeat test showed agglutination');
    assert.ok(corrected.by_name);
  });

  it('every decision of the journey kept its inputs (3 crossmatch revisions + bag given)', async () => {
    const { decisions } = (await desk.get(`/requests/${requestId}`)).body;
    assert.deepEqual(decisions.map((x: any) => `${x.decision}:${x.revision_no}`),
      ['CROSSMATCH:1', 'CROSSMATCH:2', 'CROSSMATCH:3', 'ISSUE:1']);
    const issue = decisions[3];
    assert.equal(issue.inputs.patient_group, 'AB-');
    assert.match(issue.inputs.crossmatch, /COMPATIBLE .*revision 3/);
  });

  it('the bag ends up given to the patient, and the audit chain still holds', async () => {
    const b = (await desk.get(`/bags/${bagId}`)).body.bag;
    assert.equal(b.status, 'TRANSFUSED');
    assert.equal(b.patient_id, patientId);
    assert.equal((await admin.get('/admin/audit/verify')).body.ok, true);
  });
});
