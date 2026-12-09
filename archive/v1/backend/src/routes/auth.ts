// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/auth.ts
// Sign in / out. Passwords are checked against the bcrypt hash in STAFF;
// every attempt (also failed ones) is written to LOGIN_AUDIT.
import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
import { queryOne } from '../db/oracle.js';
import { callProcedure } from '../db/callProcedure.js';
import { COOKIE, issueSession, readSession, requireAuth } from '../middleware/auth.js';
import { login } from '../schemas/index.js';
import type { SessionUser, StaffRole } from '../types.js';

export const authRouter = Router();

async function logLogin(req: Request, staffId: number | null, username: string, event: string) {
  await callProcedure('pkg_provenance.log_login', {
    p_staff_id: staffId,
    p_username: username,
    p_event: event,
    p_client_ip: req.ip ?? null,
    p_user_agent: req.get('user-agent') ?? null,
  });
}

authRouter.post('/login', async (req, res) => {
  const { username, password } = login.parse(req.body);
  const row = await queryOne<{
    staff_id: number; username: string; full_name: string; staff_role: StaffRole;
    facility_id: number; password_hash: string | null; is_active: string;
  }>(
    `SELECT staff_id, username, full_name, staff_role, facility_id, password_hash, is_active
     FROM staff WHERE username = LOWER(:u)`,
    { u: username },
  );
  const ok = row?.password_hash && row.is_active === 'Y' && (await bcrypt.compare(password, row.password_hash));
  if (!row || !ok) {
    await logLogin(req, row?.staff_id ?? null, username, 'FAILED_LOGIN');
    res.status(401).json({ error: 'Wrong username or password, or the account is disabled' });
    return;
  }
  const user: SessionUser = {
    staffId: row.staff_id, username: row.username, fullName: row.full_name,
    role: row.staff_role, facilityId: row.facility_id,
  };
  await logLogin(req, user.staffId, user.username, 'LOGIN');
  issueSession(res, user);
  res.json(user);
});

authRouter.post('/logout', requireAuth, async (req, res) => {
  await logLogin(req, req.user!.staffId, req.user!.username, 'LOGOUT');
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

// null when nobody is signed in (the page asks this on every load)
authRouter.get('/me', (req, res) => {
  res.json(readSession(req));
});
