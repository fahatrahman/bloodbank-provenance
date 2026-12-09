// Blood Bank Provenance System - CSE464 Term Project
// backend/src/config.ts
// Settings from backend/.env (never committed). If DB_PASSWORD is empty, the
// BB_APP password is taken from the project's root .env (BB_APP_PASSWORD),
// so the database scripts and the API share one local secret file.
import { config as load } from 'dotenv';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = join(here, '..');
load({ path: join(backendDir, '.env'), quiet: true });

function rootEnv(key: string): string | undefined {
  const file = join(backendDir, '..', '.env');
  if (!existsSync(file)) return undefined;
  const line = readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(key + '='));
  return line?.slice(key.length + 1);
}

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing setting ${name} (see backend/.env.example)`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4400),
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  jwtSecret: required('JWT_SECRET', process.env.JWT_SECRET),
  db: {
    user: process.env.DB_USER ?? 'bb_app',
    password: required('DB_PASSWORD', process.env.DB_PASSWORD || rootEnv('BB_APP_PASSWORD')),
    connectString: process.env.DB_CONNECT_STRING ?? 'localhost:1521/freepdb1',
    schema: process.env.DB_SCHEMA ?? 'BLOODBANK',
  },
};
