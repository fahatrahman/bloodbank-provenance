// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/desk.ts
// Front desk actions (the admin may use them too): donors, patients,
// blood requests, the patient's sample, and giving the blood.
// Each route calls one PKG_BANK procedure as the signed-in staff member.
import { Router } from 'express';
import { paymentOf } from './common.js';
import { callProcedure } from '../db/callProcedure.js';
import {
  bloodRequest, donor, donorUpdate, id, patient, patientUpdate, transfusion, withReason,
} from '../schemas/index.js';

export const deskRouter = Router();

deskRouter.post('/donors', async (req, res) => {
  const b = donor.parse(req.body);
  const out = await callProcedure('pkg_bank.register_donor', {
    p_staff_id: req.user!.staffId, p_national_id: b.nationalId, p_full_name: b.fullName,
    p_dob: new Date(b.dateOfBirth), p_sex: b.sex, p_blood_group: b.bloodGroup ?? null, p_phone: b.phone,
  }, ['o_donor_id']);
  res.status(201).json({ donorId: out.o_donor_id });
});

// a returning donor: send them to the lab (the database checks they may donate today)
deskRouter.post('/donors/:id/check-in', async (req, res) => {
  await callProcedure('pkg_bank.check_in_donor', { p_staff_id: req.user!.staffId, p_donor_id: id.parse(req.params.id) });
  res.json({ ok: true });
});

deskRouter.put('/donors/:id', async (req, res) => {
  const b = donorUpdate.parse(req.body);
  await callProcedure('pkg_bank.update_donor', {
    p_staff_id: req.user!.staffId, p_donor_id: id.parse(req.params.id), p_full_name: b.fullName,
    p_blood_group: b.bloodGroup ?? null, p_phone: b.phone, p_reason: b.reason,
  });
  res.json({ ok: true });
});

deskRouter.post('/patients', async (req, res) => {
  const b = patient.parse(req.body);
  const out = await callProcedure('pkg_bank.register_patient', {
    p_staff_id: req.user!.staffId, p_hospital_no: b.hospitalNo, p_full_name: b.fullName,
    p_dob: new Date(b.dateOfBirth), p_sex: b.sex, p_blood_group: b.bloodGroup ?? null, p_ward: b.ward,
  }, ['o_patient_id']);
  res.status(201).json({ patientId: out.o_patient_id });
});

deskRouter.put('/patients/:id', async (req, res) => {
  const b = patientUpdate.parse(req.body);
  await callProcedure('pkg_bank.update_patient', {
    p_staff_id: req.user!.staffId, p_patient_id: id.parse(req.params.id), p_full_name: b.fullName,
    p_blood_group: b.bloodGroup ?? null, p_ward: b.ward, p_reason: b.reason,
  });
  res.json({ ok: true });
});

deskRouter.post('/requests', async (req, res) => {
  const b = bloodRequest.parse(req.body);
  const out = await callProcedure('pkg_bank.request_blood', {
    p_staff_id: req.user!.staffId, p_patient_id: b.patientId, p_component: b.component,
    p_units: b.units, p_urgency: b.urgency, p_doctor: b.doctor, p_blood_group: b.bloodGroup ?? null,
  }, ['o_request_id']);
  // the receipt, as the database recorded it
  res.status(201).json({ requestId: out.o_request_id, payment: await paymentOf(Number(out.o_request_id)) });
});

deskRouter.post('/requests/:id/cancel', async (req, res) => {
  const { reason } = withReason.parse(req.body);
  await callProcedure('pkg_bank.cancel_request',
    { p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_reason: reason });
  res.json({ ok: true });
});

deskRouter.post('/transfusions', async (req, res) => {
  const b = transfusion.parse(req.body);
  const out = await callProcedure('pkg_bank.record_transfusion',
    { p_staff_id: req.user!.staffId, p_request_id: b.requestId, p_bag_id: b.bagId }, ['o_transfusion_id']);
  res.status(201).json({ transfusionId: out.o_transfusion_id });
});
