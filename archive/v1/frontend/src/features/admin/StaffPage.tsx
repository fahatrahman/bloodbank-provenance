// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/admin/StaffPage.tsx
// Staff accounts: create, reset a password, disable or re-enable.
// Passwords are hashed (bcrypt) by the API; the database only stores the hash.
import { useState } from 'react';
import { api, fmt, useAction, useApi } from '../../lib/api';
import { ROLE_LABEL, useAuth } from '../../lib/auth';
import type { Lookups, Role, StaffRow } from '../../lib/types';
import { ReasonDialog } from '../../components/ReasonDialog';
import { Button, Card, Field, Modal, PageHeader, QueryView, Table, Tabs } from '../../components/ui';
import { useSearchParams } from 'react-router';
import { LoginsTable } from './LoginsPage';

function NewStaff({ onDone }: { onDone: () => void }) {
  const lookups = useApi<Lookups>('/lookups');
  const [f, setF] = useState({ fullName: '', username: '', role: 'FRONT_DESK', facilityId: '1', password: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => api.post('/admin/staff', { ...f, facilityId: Number(f.facilityId) }), 'Account created');
  return (
    <form className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onDone }); }}>
      <Field label="Full name" className="col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} required minLength={2} /></Field>
      <Field label="Username"><input className="input" value={f.username} onChange={set('username')} required minLength={3} pattern="[A-Za-z0-9_.]+" autoComplete="off" /></Field>
      <Field label="Role">
        <select className="input" value={f.role} onChange={set('role')}>{(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
      </Field>
      <Field label="Works at" className="col-span-2">
        <select className="input" value={f.facilityId} onChange={set('facilityId')}>
          {lookups.data?.facilities.map((x) => <option key={x.facility_id} value={x.facility_id}>{x.facility_name}</option>)}
        </select>
      </Field>
      <Field label="First password" hint="At least 8 characters" className="col-span-2">
        <input className="input" type="password" value={f.password} onChange={set('password')} required minLength={8} autoComplete="new-password" />
      </Field>
      <div className="col-span-2 flex justify-end"><Button type="submit" variant="primary" busy={save.isPending}>Create account</Button></div>
    </form>
  );
}

export function StaffPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'log' ? 'log' : 'accounts';
  const q = useApi<StaffRow[]>('/admin/staff');
  const [adding, setAdding] = useState(false);
  const [pwFor, setPwFor] = useState<StaffRow | null>(null);
  const [pw, setPw] = useState('');
  const [toggle, setToggle] = useState<StaffRow | null>(null);
  const setPassword = useAction((b: { id: number; password: string }) => api.post(`/admin/staff/${b.id}/password`, { password: b.password }), 'Password changed');
  const setActive = useAction((b: { id: number; active: boolean; reason: string }) => api.post(`/admin/staff/${b.id}/active`, { active: b.active, reason: b.reason }), 'Account updated');
  return (
    <>
      <PageHeader title="Staff" subtitle="A disabled account cannot sign in, but everything it did stays in the history under its name."
        can={['create an account', 'set a new password', 'disable or enable an account']}
        actions={<Button variant="primary" onClick={() => setAdding(true)}>New account</Button>} />
      <div className="mb-4"><Tabs value={tab} onChange={(v) => setParams(v === 'log' ? { tab: 'log' } : {}, { replace: true })}
        options={[{ value: 'accounts', label: 'Accounts' }, { value: 'log', label: 'Sign-in log' }]} /></div>
      {tab === 'log' ? <LoginsTable /> : <Card padded={false}>
        <QueryView q={q}>{(rows) => (
          <Table head={['Name', 'Username', 'Role', 'Works at', 'Last sign-in', 'State', '']}>
            {rows.map((s) => (
              <tr key={s.staff_id} className={s.is_active === 'N' ? 'text-slate-400' : ''}>
                <td className="td font-medium">{s.full_name}</td>
                <td className="td mono">{s.username}</td>
                <td className="td">{ROLE_LABEL[s.staff_role]}</td>
                <td className="td">{s.facility_name}</td>
                <td className="td">{fmt(s.last_login)}</td>
                <td className="td">{s.is_active === 'Y' ? <span className="text-emerald-700">active</span> : 'disabled'}{s.has_password === 'N' && <span className="ml-2 text-xs text-amber-700">no password</span>}</td>
                <td className="td text-right whitespace-nowrap">
                  <Button size="sm" onClick={() => { setPw(''); setPwFor(s); }}>Set password</Button>{' '}
                  {s.staff_id !== user?.staffId && <Button size="sm" variant={s.is_active === 'Y' ? 'danger' : 'secondary'} onClick={() => setToggle(s)}>{s.is_active === 'Y' ? 'Disable' : 'Enable'}</Button>}
                </td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
      </Card>}
      <Modal open={adding} title="New staff account" onClose={() => setAdding(false)}><NewStaff onDone={() => setAdding(false)} /></Modal>
      <Modal open={!!pwFor} title={`New password for ${pwFor?.full_name ?? ''}`} onClose={() => setPwFor(null)}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (pwFor) setPassword.mutateAsync({ id: pwFor.staff_id, password: pw }).then(() => setPwFor(null)).catch(() => {}); }}>
          <Field label="Password" hint="At least 8 characters"><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} autoComplete="new-password" /></Field>
          <div className="flex justify-end"><Button type="submit" variant="primary" busy={setPassword.isPending}>Save</Button></div>
        </form>
      </Modal>
      {toggle && (
        <ReasonDialog open title={`${toggle.is_active === 'Y' ? 'Disable' : 'Enable'} ${toggle.full_name}`} tone={toggle.is_active === 'Y' ? 'danger' : 'primary'}
          confirmLabel={toggle.is_active === 'Y' ? 'Disable account' : 'Enable account'} busy={setActive.isPending} onClose={() => setToggle(null)}
          onConfirm={(reason) => setActive.mutateAsync({ id: toggle.staff_id, active: toggle.is_active !== 'Y', reason }).then(() => setToggle(null))} />
      )}
    </>
  );
}
