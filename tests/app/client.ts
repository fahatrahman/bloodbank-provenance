// Blood Bank Provenance System - CSE464 Term Project
// tests/app/client.ts
// A tiny HTTP client for the API tests: signs in as a demo staff member
// (local test accounts from the sample data) and keeps the session cookie.
export const BASE = process.env.API_URL ?? 'http://127.0.0.1:4400/api';
const PASSWORD = process.env.DEMO_PASSWORD ?? '123456';   // sample-data staff only

export interface Reply<T = any> { status: number; body: T }

export class Client {
  constructor(private cookie = '') {}

  static async as(username: string): Promise<Client> {
    const r = await fetch(`${BASE}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password: PASSWORD }),
    });
    if (!r.ok) throw new Error(`sign-in as ${username} failed: ${r.status}`);
    return new Client(r.headers.get('set-cookie')!.split(';')[0]);
  }

  async send<T = any>(method: string, path: string, body?: unknown): Promise<Reply<T>> {
    const r = await fetch(BASE + path, {
      method,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  }
  get<T = any>(path: string) { return this.send<T>('GET', path); }
  post<T = any>(path: string, body: unknown = {}) { return this.send<T>('POST', path, body); }
}

/** Unique values, so the tests can run again on the same database */
export const stamp = Date.now().toString().slice(-8);
