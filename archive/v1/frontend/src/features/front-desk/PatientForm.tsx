// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/front-desk/PatientForm.tsx
// Patients: register, find, and open a transfusion request for one.
import { useState } from 'react';
import { api, useAction, useApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { Lookups, Patient } from '../../lib/types';
import { SearchBox } from '../../components/FilterBar';
import { BLOOD_GROUPS, Button, Card, Field, Modal, PageHeader, QueryView, Table } from '../../components/ui';
import { NewRequestForm } from './RequestForm';

export function PatientForm({ onDone }: { onDone: () => void }) {
  const { user } = useAuth();
  const lookups = useApi<Lookups>('/lookups');
  const blank = { facilityId: String(user?.facilityId ?? ''), hospitalNo: '', fullName: '', dateOfBirth: '', sex: 'M', bloodGroup: '', ward: '' };
  const [f, setF] = useState(blank);
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => api.post<{ patientId: number }>('/front-desk/patients', {
    ...f, facilityId: Number(f.facilityId), bloodGroup: f.bloodGroup || undefined, ward: f.ward || undefined,
  }), (r) => `Patient registered (no. ${r.patientId})`);
  return (
    <form className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: () => { setF(blank); onDone(); } }); }}>
      <Field label="Hospital" className="col-span-2">
        <select className="input" value={f.facilityId} onChange={set('facilityId')} required>
          {lookups.data?.facilities.map((x) => <option key={x.facility_id} value={x.facility_id}>{x.facility_name}</option>)}
        </select>
      </Field>
      <Field label="Hospital number"><input className="input" value={f.hospitalNo} onChange={set('hospitalNo')} required minLength={2} maxLength={30} /></Field>
      <Field label="Ward"><input className="input" value={f.ward} onChange={set('ward')} maxLength={50} /></Field>
      <Field label="Full name" className="col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} required minLength={2} /></Field>
      <Field label="Date of birth"><input className="input" type="date" value={f.dateOfBirth} onChange={set('dateOfBirth')} required /></Field>
      <Field label="Sex">
        <select className="input" value={f.sex} onChange={set('sex')}><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option></select>
      </Field>
      <Field label="Blood group" hint="Unknown: only O- (or AB plasma) is safe" className="col-span-2">
        <select className="input" value={f.bloodGroup} onChange={set('bloodGroup')}><option value="">Unknown</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
      </Field>
      <div className="col-span-2 flex justify-end"><Button type="submit" variant="primary" busy={save.isPending}>Register patient</Button></div>
    </form>
  );
}

export function PatientsPage() {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [requestFor, setRequestFor] = useState<Patient | null>(null);
  const patients = useApi<Patient[]>(`/patients${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const desk = user?.role === 'FRONT_DESK';
  return (
    <>
      <PageHeader title="Patients" subtitle="Changing a patient’s details is the admin’s job."
        can={desk ? ['register a patient', 'ask for blood for a patient'] : []}
        actions={desk && <Button variant="primary" onClick={() => setAdding(true)}>Register patient</Button>} />
      <Card padded={false} title={<SearchBox onSearch={setQ} placeholder="Name or hospital number" />}>
        <QueryView q={patients}>{(rows) => (
          <Table head={['Name', 'Hospital no.', 'Group', 'Ward', 'Hospital', '']} empty={rows.length === 0}>
            {rows.map((p) => (
              <tr key={p.patient_id} className="hover:bg-slate-50">
                <td className="td font-medium">{p.full_name}</td>
                <td className="td mono">{p.hospital_no}</td>
                <td className="td">{p.blood_group ?? <span className="text-amber-700">unknown</span>}</td>
                <td className="td">{p.ward ?? '-'}</td>
                <td className="td">{p.facility_name}</td>
                <td className="td text-right">{desk && <Button size="sm" onClick={() => setRequestFor(p)}>Request blood</Button>}</td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
      </Card>
      <Modal open={adding} title="Register patient" onClose={() => setAdding(false)}><PatientForm onDone={() => setAdding(false)} /></Modal>
      <Modal open={!!requestFor} title={`Request blood for ${requestFor?.full_name ?? ''}`} onClose={() => setRequestFor(null)}>
        {requestFor && <NewRequestForm patientId={requestFor.patient_id} onDone={() => setRequestFor(null)} />}
      </Modal>
    </>
  );
}
