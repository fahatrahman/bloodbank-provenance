// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/frontDesk.ts
// Front desk actions: register donors, donations and patients, create and
// follow transfusion requests, confirm delivery and transfusion, report
// reactions. Each one is a single call to PKG_BLOOD_OPS.
import { Router } from 'express';
import { z } from 'zod';
import { callProcedure } from '../db/callProcedure.js';
import { donor, id, patient, reaction, reason, request } from '../schemas/index.js';

export const frontDeskRouter = Router();
const P = 'pkg_blood_ops.';

frontDeskRouter.post('/donors', async (req, res) => {
  const d = donor.parse(req.body);
  const out = await callProcedure(P + 'register_donor', {
    p_staff_id: req.user!.staffId, p_national_id: d.nationalId, p_full_name: d.fullName,
    p_date_of_birth: new Date(d.dateOfBirth + 'T00:00:00'), p_sex: d.sex, p_blood_group: d.bloodGroup ?? null,
    p_phone: d.phone ?? null,
  }, ['o_donor_id']);
  res.status(201).json({ donorId: out.o_donor_id });
});

frontDeskRouter.post('/donors/:id/donations', async (req, res) => {
  const out = await callProcedure(P + 'register_donation', {
    p_staff_id: req.user!.staffId, p_donor_id: id.parse(req.params.id), p_facility_id: req.user!.facilityId,
  }, ['o_donation_id']);
  res.status(201).json({ donationId: out.o_donation_id });
});

frontDeskRouter.post('/patients', async (req, res) => {
  const p = patient.parse(req.body);
  const out = await callProcedure(P + 'register_patient', {
    p_staff_id: req.user!.staffId, p_facility_id: p.facilityId, p_hospital_no: p.hospitalNo,
    p_full_name: p.fullName, p_date_of_birth: new Date(p.dateOfBirth + 'T00:00:00'), p_sex: p.sex,
    p_blood_group: p.bloodGroup ?? null, p_ward: p.ward ?? null,
  }, ['o_patient_id']);
  res.status(201).json({ patientId: out.o_patient_id });
});

frontDeskRouter.post('/requests', async (req, res) => {
  const r = request.parse(req.body);
  const out = await callProcedure(P + 'create_request', {
    p_staff_id: req.user!.staffId, p_patient_id: r.patientId, p_doctor: r.doctor,
    p_type_code: r.typeCode, p_units: r.units, p_urgency: r.urgency,
  }, ['o_request_id']);
  res.status(201).json({ requestId: out.o_request_id });
});

frontDeskRouter.post('/requests/:id/sample', async (req, res) => {
  await callProcedure(P + 'mark_sample_collected', { p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id) });
  res.json({ ok: true });
});

frontDeskRouter.post('/requests/:id/deliver', async (req, res) => {
  await callProcedure(P + 'confirm_delivery', { p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id) });
  res.json({ ok: true });
});

frontDeskRouter.post('/requests/:id/transfuse', async (req, res) => {
  const { componentId } = z.object({ componentId: id }).parse(req.body);
  const out = await callProcedure(P + 'record_transfusion', {
    p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_component_id: componentId,
  }, ['o_transfusion_id']);
  res.json({ transfusionId: out.o_transfusion_id });
});

frontDeskRouter.post('/requests/:id/cancel', async (req, res) => {
  const body = z.object({ reason }).parse(req.body);
  await callProcedure(P + 'cancel_request', {
    p_staff_id: req.user!.staffId, p_request_id: id.parse(req.params.id), p_reason: body.reason,
  });
  res.json({ ok: true });
});

frontDeskRouter.post('/reactions', async (req, res) => {
  const r = reaction.parse(req.body);
  const out = await callProcedure(P + 'report_reaction', {
    p_staff_id: req.user!.staffId, p_transfusion_id: r.transfusionId, p_type: r.type,
    p_severity: r.severity, p_notes: r.notes,
  }, ['o_reaction_id']);
  res.status(201).json({ reactionId: out.o_reaction_id });
});
