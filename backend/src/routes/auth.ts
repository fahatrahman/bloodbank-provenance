// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/auth.ts
// Sign in / out. Passwords are checked against the bcrypt hash in STAFF;
// every attempt (also failed ones) becomes a CHANGE_CONTEXT row
// (SIGN_IN / SIGN_IN_FAILED) through pkg_common.log_sign_in.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, queryOne, withConnection } from '../db/oracle.js';
import { COOKIE, issueSession, readSession, requireAuth } from '../middleware/auth.js';
import { login } from '../schemas/index.js';
import type { SessionUser, StaffRole } from '../types.js';

export const authRouter = Router();

async function logSignIn(staffId: number | null, username: string, ok: boolean) {
  await withConnection((conn) =>
    conn.execute(`BEGIN pkg_common.log_sign_in(:s, :u, ${ok ? 'TRUE' : 'FALSE'}); END;`,
      { s: staffId, u: username.slice(0, 30) }, { autoCommit: true }));
}

// The sign-in page's account picker (demo): active staff by role, names only
authRouter.get('/accounts', async (_req, res) => {
  res.json(await query(
    `SELECT username, full_name, staff_role FROM staff WHERE is_active = 'Y'
     ORDER BY DECODE(staff_role, 'FRONT_DESK', 1, 'LAB_OFFICER', 2, 3), username`));
});

authRouter.post('/login', async (req, res) => {
  const { username, password } = login.parse(req.body);
  const row = await queryOne<{
    staff_id: number; username: string; full_name: string; staff_role: StaffRole;
    password_hash: string | null; is_active: string;
  }>(
    `SELECT staff_id, username, full_name, staff_role, password_hash, is_active
     FROM staff WHERE username = LOWER(:u)`,
    { u: username },
  );
  const ok = row?.password_hash && row.is_active === 'Y' && (await bcrypt.compare(password, row.password_hash));
  if (!row || !ok) {
    await logSignIn(row?.staff_id ?? null, username, false);
    res.status(401).json({ error: 'Wrong username or password, or the account is disabled' });
    return;
  }
  const user: SessionUser = {
    staffId: row.staff_id, username: row.username, fullName: row.full_name, role: row.staff_role,
  };
  await logSignIn(user.staffId, user.username, true);
  issueSession(res, user);
  res.json(user);
});

authRouter.post('/logout', requireAuth, (_req, res) => {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

// null when nobody is signed in (the page asks this on every load)
authRouter.get('/me', (req, res) => {
  res.json(readSession(req));
});
