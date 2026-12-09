// Blood Bank Provenance System - CSE464 Term Project
// backend/src/db/callProcedure.ts
// Calls one PL/SQL procedure and commits. The procedures themselves call
// pkg_provenance.set_context(staff, action, reason), so every change made
// from the website is stored with the signed-in staff member, their role
// and their reason - the API never writes a table directly.
import { withConnection, oracledb } from './oracle.js';

type In = string | number | Date | null | undefined;

/**
 * call('pkg_blood_ops.register_donor', { p_staff_id: 3, ... }, ['o_donor_id'])
 * Named notation, so argument order does not matter. Returns the OUT values.
 */
export async function callProcedure(
  name: string,
  args: Record<string, In>,
  outs: string[] = [],
): Promise<Record<string, number>> {
  if (!/^[a-z_]+\.[a-z_]+$/.test(name)) throw new Error('Bad procedure name');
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
