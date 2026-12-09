// Blood Bank Provenance System - CSE464 Term Project
// tests/app/roles.test.ts
// Sign-in and role routing: each role reaches only its own API routes;
// anonymous requests get 401. (The database refuses other roles' packages
// as well: tests/database/test_staff_role_permissions.sql.)
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BASE, Client } from './client.ts';

let desk: Client, lab: Client, admin: Client;
before(async () => {
  [desk, lab, admin] = await Promise.all([Client.as('desk1'), Client.as('lab1'), Client.as('admin')]);
});

describe('sign-in', () => {
  it('the API is up', async () => {
    const r = await new Client().get('/health');
    assert.equal(r.status, 200);
  });

  it('anonymous requests get 401', async () => {
    const r = await new Client().get('/donors');
    assert.equal(r.status, 401);
  });

  it('a wrong password is refused', async () => {
    const r = await fetch(`${BASE}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'desk1', password: 'wrong-password' }),
    });
    assert.equal(r.status, 401);
  });

  it('/auth/me tells who is signed in and as what', async () => {
    const me = await desk.get('/auth/me');
    assert.equal(me.body.role, 'FRONT_DESK');
    assert.equal((await lab.get('/auth/me')).body.role, 'LAB_OFFICER');
    assert.equal((await admin.get('/auth/me')).body.role, 'ADMIN');
  });
});

describe('role routing', () => {
  it('front desk cannot use lab or admin routes (403)', async () => {
    assert.equal((await desk.post('/lab/donations/1/start')).status, 403);
    assert.equal((await desk.post('/admin/bags/1/release', { reason: 'test only' })).status, 403);
  });

  it('lab cannot use front-desk or admin routes (403)', async () => {
    assert.equal((await lab.post('/desk/donors/1/check-in')).status, 403);
    assert.equal((await lab.get('/admin/audit/verify')).status, 403);
  });

  it('admin reaches desk, lab and admin actions (the database answers, not 403)', async () => {
    const d = await admin.post('/desk/donors/999999/check-in');
    const l = await admin.post('/lab/crossmatches/999999/correct', { result: 'COMPATIBLE', reason: 'test only' });
    const a = await admin.post('/admin/bags/999999/release', { reason: 'test only' });
    assert.deepEqual([d.status, l.status, a.status], [400, 400, 400]);
    assert.deepEqual([d.body.code, l.body.code, a.body.code], ['ORA-20116', 'ORA-20140', 'ORA-20113']);
  });

  it('every role can read the shared pages', async () => {
    for (const c of [desk, lab, admin]) {
      for (const p of ['/donors', '/patients', '/requests', '/bags', '/alerts']) {
        assert.equal((await c.get(p)).status, 200, p);
      }
    }
  });
});
