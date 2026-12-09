// Blood Bank Provenance System - CSE464 Term Project
// backend/src/db/oracle.ts
// Connection pools (node-oracledb thin mode: no Oracle client needed).
//
// One database account per kind of staff. BB_APP itself only signs people
// in (it reads STAFF and logs the sign-in). For a signed-in request the API
// opens the session AS the staff member's role account, through BB_APP
// (proxy authentication, "bb_app[bb_desk]"):
//   FRONT_DESK  -> BB_DESK  : may run PKG_DESK only
//   LAB_OFFICER -> BB_LAB   : may run PKG_LAB only
//   ADMIN       -> BB_ADMIN : PKG_ADMIN, and the desk and lab packages
// So even if the API had a bug, Oracle itself would refuse a front-desk
// session that tries a lab action. The role accounts have no password.
// Every session gets CURRENT_SCHEMA = BLOODBANK, so SQL can name tables and
// packages without the owner prefix.
import { AsyncLocalStorage } from 'node:async_hooks';
import oracledb from 'oracledb';
import { config } from '../config.js';
import type { StaffRole } from '../types.js';

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.fetchAsString = [oracledb.CLOB];

type Account = 'app' | 'desk' | 'lab' | 'admin';
const ACCOUNT: Record<StaffRole, Account> = { FRONT_DESK: 'desk', LAB_OFFICER: 'lab', ADMIN: 'admin' };

/** The role of the staff member this request is for (set by requireAuth) */
const requestRole = new AsyncLocalStorage<StaffRole>();
export function runAsRole<T>(role: StaffRole, fn: () => T): T {
  return requestRole.run(role, fn);
}
export function currentRole(): StaffRole | undefined {
  return requestRole.getStore();
}

const pools = new Map<Account, oracledb.Pool>();

async function createPool(account: Account): Promise<oracledb.Pool> {
  return oracledb.createPool({
    // proxy: BB_APP's password, opening a session as the role account
    user: account === 'app' ? config.db.user : `${config.db.user}[bb_${account}]`,
    password: config.db.password,
    connectString: config.db.connectString,
    poolMin: account === 'app' ? 1 : 0,
    poolMax: 6,
    sessionCallback: async (conn: oracledb.Connection, _tag: string, done: (err?: Error) => void) => {
      try {
        await conn.execute(`ALTER SESSION SET CURRENT_SCHEMA = ${config.db.schema}`);
        await conn.execute(`ALTER SESSION SET TIME_ZONE = '+06:00'`);
        done();
      } catch (e) {
        done(e as Error);
      }
    },
  });
}

const starting = new Map<Account, Promise<oracledb.Pool>>();
async function poolFor(account: Account): Promise<oracledb.Pool> {
  const ready = pools.get(account);
  if (ready) return ready;
  if (!starting.has(account)) {
    starting.set(account, createPool(account).then((p) => { pools.set(account, p); return p; })
      .finally(() => starting.delete(account)));
  }
  return starting.get(account)!;
}

export async function startPool(): Promise<void> {
  await poolFor('app');
}

export async function closePool(): Promise<void> {
  await Promise.all([...pools.values()].map((p) => p.close(5).catch(() => undefined)));
  pools.clear();
}

// After the database is rebuilt (scripts/reset_db.ps1) the roles are dropped
// and created again, so every pooled session opened before that no longer
// "sees" the tables (ORA-00942 / ORA-00904 / PLS-00201). These are parse-time
// errors - nothing ran - so we replace the pool (new sessions log in with
// the new role) and try once more.
const STALE = /ORA-00942|ORA-00904|PLS-00201|ORA-04068|ORA-04061/;

async function renewPool(account: Account): Promise<void> {
  const old = pools.get(account);
  pools.delete(account);
  await old?.close(0).catch(() => undefined);
  await poolFor(account);
}

export async function withConnection<T>(work: (conn: oracledb.Connection) => Promise<T>, retry = true): Promise<T> {
  const role = currentRole();
  const account: Account = role ? ACCOUNT[role] : 'app';
  const conn = await (await poolFor(account)).getConnection();
  let failed: unknown;
  try {
    return await work(conn);
  } catch (e) {
    failed = e;
  } finally {
    await conn.close().catch(() => undefined);
  }
  if (retry && STALE.test(String((failed as Error).message))) {
    await renewPool(account);
    return withConnection(work, false);
  }
  throw failed;
}

/** Runs a SELECT and returns the rows with lower-case keys. */
export async function query<T = Record<string, unknown>>(sql: string, binds: oracledb.BindParameters = {}): Promise<T[]> {
  return withConnection(async (conn) => {
    const result = await conn.execute<Record<string, unknown>>(sql, binds);
    return (result.rows ?? []).map((row) => lowerKeys(row) as T);
  });
}

export async function queryOne<T = Record<string, unknown>>(sql: string, binds: oracledb.BindParameters = {}): Promise<T | undefined> {
  return (await query<T>(sql, binds))[0];
}

function lowerKeys(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k.toLowerCase()] = v;
  return out;
}

export { oracledb };
