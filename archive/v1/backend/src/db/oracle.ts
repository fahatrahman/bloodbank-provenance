// Blood Bank Provenance System - CSE464 Term Project
// backend/src/db/oracle.ts
// One connection pool (node-oracledb thin mode: no Oracle client needed).
// Every session gets CURRENT_SCHEMA = BLOODBANK, so SQL can name tables and
// packages without the owner prefix. The API connects as BB_APP, which has
// ROLE_ADMIN: it can run the packages and read, but never write tables.
import oracledb from 'oracledb';
import { config } from '../config.js';

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.fetchAsString = [oracledb.CLOB];

let pool: oracledb.Pool | undefined;

export async function startPool(): Promise<void> {
  pool = await oracledb.createPool({
    user: config.db.user,
    password: config.db.password,
    connectString: config.db.connectString,
    poolMin: 1,
    poolMax: 8,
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

export async function closePool(): Promise<void> {
  await pool?.close(5);
}

export async function withConnection<T>(work: (conn: oracledb.Connection) => Promise<T>): Promise<T> {
  if (!pool) throw new Error('Database pool not started');
  const conn = await pool.getConnection();
  try {
    return await work(conn);
  } finally {
    await conn.close();
  }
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
