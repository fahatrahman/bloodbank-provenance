// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/front-desk/DonorForm.tsx
// Donors: register a new donor, find one, and start a donation for an
// eligible donor (the lab then collects it). Editing a donor is the admin's job.
import { useState } from 'react';
import { api, fmtDate, useAction, useApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { Donor } from '../../lib/types';
import { SearchBox } from '../../components/FilterBar';
import { StatusBadge } from '../../components/StatusBadge';
import { BLOOD_GROUPS, Button, Card, Field, Modal, PageHeader, QueryView, Table } from '../../components/ui';

const blank = { nationalId: '', fullName: '', dateOfBirth: '', sex: 'M', bloodGroup: '', phone: '' };

export function DonorForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState(blank);
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => api.post<{ donorId: number }>('/front-desk/donors', {
    ...f, bloodGroup: f.bloodGroup || undefined, phone: f.phone || undefined,
  }), (r) => `Donor registered (no. ${r.donorId})`);
  return (
    <form className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: () => { setF(blank); onDone(); } }); }}>
      <Field label="National ID" className="col-span-2"><input className="input" value={f.nationalId} onChange={set('nationalId')} required minLength={5} maxLength={20} /></Field>
      <Field label="Full name" className="col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} required minLength={2} /></Field>
      <Field label="Date of birth"><input className="input" type="date" value={f.dateOfBirth} onChange={set('dateOfBirth')} required /></Field>
      <Field label="Sex">
        <select className="input" value={f.sex} onChange={set('sex')}><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option></select>
      </Field>
      <Field label="Blood group" hint="Leave empty if not known yet">
        <select className="input" value={f.bloodGroup} onChange={set('bloodGroup')}><option value="">Unknown</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
      </Field>
      <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} maxLength={20} /></Field>
      <div className="col-span-2 flex justify-end"><Button type="submit" variant="primary" busy={save.isPending}>Register donor</Button></div>
    </form>
  );
}

export function DonorsPage() {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const donors = useApi<Donor[]>(`/donors${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const start = useAction((id: number) => api.post<{ donationId: number }>(`/front-desk/donors/${id}/donations`),
    'Donation registered. It is now on the lab worklist for collection.');
  return (
    <>
      <PageHeader title="Donors" subtitle="Only eligible donors can give blood; the button is greyed out for the others. Changing a donor’s details is the admin’s job."
        can={user?.role === 'FRONT_DESK' ? ['register a donor', 'start a donation (the lab then collects it)'] : []}
        actions={user?.role === 'FRONT_DESK' && <Button variant="primary" onClick={() => setAdding(true)}>Register donor</Button>} />
      <Card padded={false} title={<SearchBox onSearch={setQ} placeholder="Name or national ID" />}>
        <QueryView q={donors}>{(rows) => (
          <Table head={['Name', 'National ID', 'Group', 'Eligibility', 'Last donation', '']} empty={rows.length === 0}>
            {rows.map((d) => (
              <tr key={d.donor_id} className="hover:bg-slate-50">
                <td className="td font-medium">{d.full_name}</td>
                <td className="td mono">{d.national_id}</td>
                <td className="td">{d.blood_group ?? '-'}</td>
                <td className="td"><StatusBadge status={d.eligibility_status} />{d.deferred_until && <span className="ml-2 text-xs text-slate-500">until {fmtDate(d.deferred_until)}</span>}</td>
                <td className="td">{fmtDate(d.last_donation)}</td>
                <td className="td text-right">
                  {user?.role === 'FRONT_DESK' && (
                    <Button size="sm" disabled={d.eligibility_status !== 'ELIGIBLE'} busy={start.isPending && start.variables === d.donor_id}
                      onClick={() => start.mutate(d.donor_id)}>Start donation</Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
      </Card>
      <Modal open={adding} title="Register donor" onClose={() => setAdding(false)}>
        <DonorForm onDone={() => setAdding(false)} />
      </Modal>
    </>
  );
}
