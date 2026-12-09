// Blood Bank Provenance System - CSE464 Term Project
// backend/src/middleware/errorHandler.ts
// Business-rule errors raised by the database (ORA-20xxx) are shown to the
// user as they are; they are written for people ("Only the front desk ...").
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') });
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  const ora = /ORA-(\d{5}): ([^\n]*)/.exec(message);
  if (ora) {
    const code = Number(ora[1]);
    if (code >= 20000 && code <= 20999) {
      res.status(400).json({ error: ora[2].trim(), code: `ORA-${ora[1]}` });
      return;
    }
    if (code === 1 /* unique */) {
      res.status(409).json({ error: 'That record already exists (duplicate value)', code: 'ORA-00001' });
      return;
    }
    if (code === 1031 || code === 41900) {
      res.status(403).json({ error: 'The database refused this: insufficient privileges', code: `ORA-${ora[1]}` });
      return;
    }
    if (code === 2290 || code === 1400 || code === 2291) {
      res.status(400).json({ error: 'Invalid value: ' + ora[2].trim(), code: `ORA-${ora[1]}` });
      return;
    }
  }
  console.error(err);
  res.status(500).json({ error: 'Unexpected server error' });
}
