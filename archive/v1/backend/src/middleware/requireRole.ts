// Blood Bank Provenance System - CSE464 Term Project
// backend/src/middleware/requireRole.ts
// First line of defence: a route is only reachable for the listed roles.
// (The database checks the role again inside every procedure.)
import type { NextFunction, Request, Response } from 'express';
import type { StaffRole } from '../types.js';

export function requireRole(...roles: StaffRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: `This needs one of: ${roles.join(', ')}` });
      return;
    }
    next();
  };
}
