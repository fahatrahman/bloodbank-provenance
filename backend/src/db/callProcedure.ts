// Blood Bank Provenance System - CSE464 Term Project
// backend/src/db/callProcedure.ts
// Calls one PL/SQL procedure and commits. The procedures themselves call
// pkg_provenance.set_context(staff, action, reason), so every change made
// from the website is stored with the signed-in staff member, their role
// and their reason - the API never writes a table directly.
import { currentRole, withConnection, oracledb } from './oracle.js';
import type { StaffRole } from '../types.js';

// Routes name the procedure as pkg_bank.<name>; it is called through the
// role's own package (database/packages/09_staff_role_actions.sql), the only
// one its database account may run.
const DESK = ['register_donor', 'update_donor', 'check_in_donor', 'register_patient', 'update_patient',
  'request_blood', 'cancel_request', 'record_transfusion'];
const ADMIN = ['release_bag', 'discard_bag', 'create_staff', 'set_password', 'set_staff_active'];
const OWN: Record<StaffRole, string> = { FRONT_DESK: 'pkg_desk', LAB_OFFICER: 'pkg_lab', ADMIN: 'pkg_admin' };

function doorFor(proc: string, role: StaffRole | undefined): string {
  if (proc === 'acknowledge_alert') return role ? OWN[role] : 'pkg_desk';
  if (DESK.includes(proc)) return 'pkg_desk';
  if (ADMIN.includes(proc)) return 'pkg_admin';
  return 'pkg_lab';
}

type In = string | number | Date | null | undefined;

/**
 * call('pkg_bank.register_donor', { p_staff_id: 3, ... }, ['o_donor_id'])
 * Named notation, so argument order does not matter. Returns the OUT values.
 */
export async function callProcedure(
  name: string,
  args: Record<string, In>,
  outs: string[] = [],
): Promise<Record<string, number>> {
  if (!/^[a-z_]+\.[a-z_]+$/.test(name)) throw new Error('Bad procedure name');
  const [pkg, proc] = name.split('.');
  if (pkg === 'pkg_bank') name = `${doorFor(proc, currentRole())}.${proc}`;
  const params = [...Object.keys(args), ...outs].map((k) => `${k} => :${k}`).join(', ');
  const binds: oracledb.BindParameters = {};
  for (const [k, v] of Object.entries(args)) binds[k] = v === undefined ? null : v;
  for (const k of outs) binds[k] = { dir: oracledb.BIND_OUT, type: oracledb.NUMBER };

  return withConnection(async (conn) => {
    try {
      const result = await conn.execute<Record<string, number>>(`BEGIN ${name}(${params}); END;`, binds, {
        autoCommit: true,
      });
      return (result.outBinds ?? {}) as Record<string, number>;
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      throw e;
    }
  });
}
