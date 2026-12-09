// Blood Bank Provenance System - CSE464 Term Project
// backend/src/middleware/auth.ts
// The session is a signed JWT in an httpOnly cookie (not readable by page
// scripts). Every request after sign-in carries the staff member's id and role.
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import type { SessionUser } from '../types.js';
import { runAsRole } from '../db/oracle.js';

export const COOKIE = 'bb_session';
const EIGHT_HOURS = 8 * 60 * 60;

export function issueSession(res: Response, user: SessionUser): void {
  const token = jwt.sign(user, config.jwtSecret, { expiresIn: EIGHT_HOURS });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', maxAge: EIGHT_HOURS * 1000 });
}

/** The signed-in user, or null (no cookie, or an expired / forged one) */
export function readSession(req: Request): SessionUser | null {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  try {
    const { staffId, username, fullName, role } = jwt.verify(token, config.jwtSecret) as SessionUser;
    return { staffId, username, fullName, role };
  } catch {
    return null;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.[COOKIE];
  if (!token) {
    res.status(401).json({ error: 'Please sign in' });
    return;
  }
  try {
    const { staffId, username, fullName, role } = jwt.verify(token, config.jwtSecret) as SessionUser;
    req.user = { staffId, username, fullName, role };
  } catch {
    res.status(401).json({ error: 'Your session has expired, please sign in again' });
    return;
  }
  // everything this request does in the database runs as the role's own account
  runAsRole(req.user.role, next);
}
