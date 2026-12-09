// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/admin/StaffPage.tsx
// Staff accounts: create, set a password, enable / disable (with a reason).
import { Users } from 'lucide-react';
import { useState } from 'react';
import { api, fmt, useAction, useApi } from '../../lib/api';
import { ROLE_LABEL, useAuth } from '../../lib/auth';
import type { Role } from '../../lib/types';
import { Button, Card, Field, Modal, PageHeader, QueryView, Table } from '../../components/ui';
import { Act } from '../../components/Act';
import { STAFF_REASONS } from '../../lib/reasons';

interface Staff { staff_id: number; username: string; full_name: string; staff_role: Role; is_active: 'Y' | 'N'; last_sign_in: string | null; actions: number }

export function StaffPage() {
  const me = useAuth().user!;
  const staff = useApi<Staff[]>('/admin/staff');
  const [adding, setAdding] = useState(false);
  const [pw, setPw] = useState<Staff | null>(null);
  return (
    <>
      <PageHeader icon={Users} title="Staff" actions={<Button variant="primary" onClick={() => setAdding(true)}>New account</Button>} />
      <Card padded={false}>
        <QueryView q={staff}>{(list) => (
          <Table head={['Name', 'Username', 'Role', 'Actions done', 'Last sign-in', 'Account', '']}>
            {list.map((s) => (
              <tr key={s.staff_id} className={s.is_active === 'N' ? 'opacity-60' : ''}>
                <td className="td font-medium">{s.full_name}</td>
                <td className="td mono">{s.username}</td>
                <td className="td">{ROLE_LABEL[s.staff_role]}</td>
                <td className="td tabular-nums">{s.actions}</td>
                <td className="td">{fmt(s.last_sign_in)}</td>
                <td className="td">{s.is_active === 'Y' ? 'Active' : 'Disabled'}</td>
                <td className="td">
                  <div className="flex justify-end gap-1.5">
                    <Button size="sm" onClick={() => setPw(s)}>Set password</Button>
                    {s.staff_id !== me.staffId && (
                      <Act label={s.is_active === 'Y' ? 'Disable' : 'Enable'} variant={s.is_active === 'Y' ? 'danger' : 'secondary'}
                        done={s.is_active === 'Y' ? 'Account disabled' : 'Account enabled'}
                        ask={{ title: `${s.is_active === 'Y' ? 'Disable' : 'Enable'} ${s.username}?`, choices: STAFF_REASONS }}
                        run={(reason) => api.post(`/admin/staff/${s.staff_id}/active`, { active: s.is_active === 'Y' ? 'N' : 'Y', reason })} />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
      </Card>
      {adding && <NewStaff onClose={() => setAdding(false)} />}
      {pw && <SetPassword s={pw} onClose={() => setPw(null)} />}
    </>
  );
}

function NewStaff({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ fullName: '', username: '', role: 'FRONT_DESK', password: '' });
  const save = useAction(() => api.post('/admin/staff', f), 'Account created');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open title="New staff account" onClose={onClose}>
      <form className="grid grid-cols-2 gap-4" onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(); onClose(); }}>
        <Field label="Full name" className="col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} required /></Field>
        <Field label="Username"><input className="input" value={f.username} onChange={set('username')} required minLength={3} /></Field>
        <Field label="Role">
          <select className="input" value={f.role} onChange={set('role')}>
            <option value="FRONT_DESK">Front desk</option><option value="LAB_OFFICER">Lab officer</option><option value="ADMIN">Admin</option>
          </select>
        </Field>
        <Field label="Password" className="col-span-2"><input type="password" className="input" value={f.password} onChange={set('password')} required minLength={6} /></Field>
        <div className="col-span-2 flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>Create</Button>
        </div>
      </form>
    </Modal>
  );
}

function SetPassword({ s, onClose }: { s: Staff; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const save = useAction(() => api.post(`/admin/staff/${s.staff_id}/password`, { password }), 'Password set');
  return (
    <Modal open title={`New password for ${s.username}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(); onClose(); }}>
        <Field label="Password"><input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
