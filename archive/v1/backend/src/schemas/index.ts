// Blood Bank Provenance System - CSE464 Term Project
// backend/src/schemas/index.ts
// Input checks for request bodies (the database checks again).
import { z } from 'zod';

export const id = z.coerce.number().int().positive();
export const reason = z.string().trim().min(3, 'Please give a reason (at least 3 characters)').max(400);
export const optionalReason = z.string().trim().max(400).optional().transform((v) => (v ? v : undefined));
export const bloodGroup = z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);
export const componentType = z.enum(['RBC', 'PLASMA', 'PLATELETS', 'CRYO']);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const login = z.object({ username: z.string().trim().min(1), password: z.string().min(1) });

export const donor = z.object({
  nationalId: z.string().trim().min(5).max(20),
  fullName: z.string().trim().min(2).max(100),
  dateOfBirth: isoDate,
  sex: z.enum(['M', 'F', 'O']),
  bloodGroup: bloodGroup.optional(),
  phone: z.string().trim().max(20).optional(),
});

export const patient = z.object({
  facilityId: id,
  hospitalNo: z.string().trim().min(2).max(30),
  fullName: z.string().trim().min(2).max(100),
  dateOfBirth: isoDate,
  sex: z.enum(['M', 'F', 'O']),
  bloodGroup: bloodGroup.optional(),
  ward: z.string().trim().max(50).optional(),
});

export const request = z.object({
  patientId: id,
  doctor: z.string().trim().min(2).max(100),
  typeCode: componentType,
  units: z.coerce.number().int().min(1).max(20),
  urgency: z.enum(['ROUTINE', 'URGENT', 'EMERGENCY']),
});

export const reaction = z.object({
  transfusionId: id,
  type: z.enum(['FEVER', 'ALLERGIC', 'INFECTION', 'HEMOLYTIC', 'OTHER']),
  severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'FATAL']),
  notes: z.string().trim().min(3).max(1000),
});

export const testResult = z.object({
  testCode: z.string().trim().min(2).max(10),
  result: z.enum(['NEGATIVE', 'POSITIVE', 'DONE']),
  value: z.string().trim().max(10).optional(),
  reason: optionalReason,
});

export const staff = z.object({
  fullName: z.string().trim().min(2).max(100),
  username: z.string().trim().min(3).max(30).regex(/^[a-z0-9_.]+$/i, 'letters, digits, _ and . only'),
  role: z.enum(['FRONT_DESK', 'LAB_OFFICER', 'ADMIN']),
  facilityId: id,
  password: z.string().min(8, 'At least 8 characters'),
});
