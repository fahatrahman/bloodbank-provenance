// Blood Bank Provenance System - CSE464 Term Project
// backend/src/schemas/index.ts
// Input checks for request bodies (the database checks again).
import { z } from 'zod';

export const id = z.coerce.number().int().positive();
export const reason = z.string().trim().min(3, 'Please give a reason (at least 3 characters)').max(400);
export const bloodGroup = z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);
export const component = z.enum(['RBC', 'PLASMA', 'PLATELETS']);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const optText = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
const result = z.enum(['NEGATIVE', 'POSITIVE']).nullable().optional().transform((v) => v ?? null);

export const login = z.object({ username: z.string().trim().min(1), password: z.string().min(1) });
export const withReason = z.object({ reason });

export const donor = z.object({
  nationalId: z.string().trim().min(5).max(20),
  fullName: z.string().trim().min(2).max(100),
  dateOfBirth: isoDate,
  sex: z.enum(['M', 'F', 'O']),
  bloodGroup: bloodGroup.optional().nullable(),
  phone: optText(20),
});
export const donorUpdate = z.object({
  fullName: z.string().trim().min(2).max(100),
  bloodGroup: bloodGroup.optional().nullable(),
  phone: optText(20),
  reason,
});

export const patient = z.object({
  hospitalNo: z.string().trim().min(2).max(30),
  fullName: z.string().trim().min(2).max(100),
  dateOfBirth: isoDate,
  sex: z.enum(['M', 'F', 'O']),
  bloodGroup: bloodGroup.optional().nullable(),
  ward: optText(50),
});
export const patientUpdate = z.object({
  fullName: z.string().trim().min(2).max(100),
  bloodGroup: bloodGroup.optional().nullable(),
  ward: optText(50),
  reason,
});

export const bloodRequest = z.object({
  patientId: id,
  component,
  units: z.coerce.number().int().min(1).max(10),
  urgency: z.enum(['ROUTINE', 'URGENT']),
  doctor: z.string().trim().min(2).max(100),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullish(),
  // the desk marks the payment as received; a request is saved only when paid
  paid: z.literal(true, { message: 'Mark the payment as paid first' }),
});

/** What a request would cost, and whether the stock allows it */
export const quote = z.object({
  patientId: id,
  component,
  units: z.coerce.number().int().min(1).max(10),
  bloodGroup: bloodGroup.nullish(),
});

export const transfusion = z.object({ requestId: id, bagId: id });

export const collection = z.object({
  donorId: id,
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullish(),
  volumeMl: z.coerce.number().int().min(100).max(600),
  hemoglobin: z.coerce.number().min(5).max(25),
  // health check (the database decides whether the donor may give blood)
  weightKg: z.coerce.number().min(20).max(250),
  bpSystolic: z.coerce.number().int().min(50).max(260),
  bpDiastolic: z.coerce.number().int().min(30).max(160),
  pulse: z.coerce.number().int().min(30).max(200),
  temperature: z.coerce.number().min(34).max(42),
  questionsOk: z.boolean(),
  components: z.array(component).min(1, 'Choose at least one kind of bag'),
});

export const tests = z.object({
  hiv: result, hbv: result, hcv: result, syphilis: result, malaria: result,
  bloodGroup: bloodGroup.nullable().optional().transform((v) => v ?? null),
  reason: optText(400),
});

export const crossmatch = z.object({ bagId: id, result: z.enum(['COMPATIBLE', 'INCOMPATIBLE']) });
export const crossmatchFix = z.object({ result: z.enum(['COMPATIBLE', 'INCOMPATIBLE']), reason });
export const move = z.object({ unitId: id, reason: optText(400) });
export const temperature = z.object({ temp: z.coerce.number().min(-80).max(60) });
export const ack = z.object({ note: reason });

export const staff = z.object({
  fullName: z.string().trim().min(2).max(100),
  username: z.string().trim().min(3).max(30).regex(/^[a-z0-9_.]+$/i, 'letters, digits, _ and . only'),
  role: z.enum(['FRONT_DESK', 'LAB_OFFICER', 'ADMIN']),
  password: z.string().min(6, 'At least 6 characters'),
});
export const password = z.object({ password: z.string().min(6, 'At least 6 characters') });
export const active = z.object({ active: z.enum(['Y', 'N']), reason });
