// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/front-desk/RequestForm.tsx
// Transfusion requests: list and create. The rest of a request's life
// (sample, delivery, transfusion, reactions) is on its own page.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, fmt, useAction, useApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { Lookups, Patient, RequestRow } from '../../lib/types';
import { StatusBadge } from '../../components/StatusBadge';
import { Button, Card, Field, Modal, PageHeader, QueryView, Table, Tabs } from '../../components/ui';

export function NewRequestForm({ patientId, onDone }: { patientId?: number; onDone: () => void }) {
  const navigate = useNavigate();
  const lookups = useApi<Lookups>('/lookups');
  const patients = useApi<Patient[]>(patientId ? null : '/patients');
  const [f, setF] = useState({ patientId: patientId ? String(patientId) : '', doctor: '', typeCode: 'RBC', units: '1', urgency: 'ROUTINE' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => api.post<{ requestId: number }>('/front-desk/requests', {
    ...f, patientId: Number(f.patientId), units: Number(f.units),
  }), (r) => `Request ${r.requestId} created`);
  return (
    <form className="grid grid-cols-2 gap-4" onSubmit={(e) => {
      e.preventDefault();
      save.mutate(undefined, { onSuccess: (r) => { onDone(); navigate(`/requests/${r.requestId}`); } });
    }}>
      {!patientId && (
        <Field label="Patient" className="col-span-2">
          <select className="input" value={f.patientId} onChange={set('patientId')} required>
            <option value="">Choose…</option>
            {patients.data?.map((p) => <option key={p.patient_id} value={p.patient_id}>{p.full_name} ({p.hospital_no}, {p.blood_group ?? 'group unknown'})</option>)}
          </select>
        </Field>
      )}
      <Field label="Requesting doctor" className="col-span-2"><input className="input" value={f.doctor} onChange={set('doctor')} required minLength={2} /></Field>
      <Field label="Component">
        <select className="input" value={f.typeCode} onChange={set('typeCode')}>
          {lookups.data?.componentTypes.map((t) => <option key={t.type_code} value={t.type_code}>{t.type_name}</option>)}
        </select>
      </Field>
      <Field label="Units"><input className="input" type="number" min={1} max={20} value={f.units} onChange={set('units')} required /></Field>
      <Field label="Urgency" className="col-span-2" hint="Emergency lets the lab release blood before the crossmatch (with a reason)">
        <select className="input" value={f.urgency} onChange={set('urgency')}>
          <option value="ROUTINE">Routine</option><option value="URGENT">Urgent</option><option value="EMERGENCY">Emergency</option>
        </select>
      </Field>
      <div className="col-span-2 flex justify-end"><Button type="submit" variant="primary" busy={save.isPending}>Create request</Button></div>
    </form>
  );
}

export function RequestTable({ rows }: { rows: RequestRow[] }) {
  return (
    <Table head={['No.', 'Patient', 'Needs', 'Urgency', 'Status', 'Ready', 'Requested']} empty={rows.length === 0}>
      {rows.map((r) => (
        <tr key={r.request_id} className="hover:bg-slate-50">
          <td className="td"><Link className="font-medium text-red-700 hover:underline" to={`/requests/${r.request_id}`}>#{r.request_id}</Link></td>
          <td className="td"><span className="font-medium">{r.patient}</span> <span className="text-xs text-slate-500">{r.hospital_no} · {r.patient_group ?? 'group ?'}</span></td>
          <td className="td">{r.units_requested} × {r.type_code}</td>
          <td className="td"><StatusBadge status={r.urgency} /></td>
          <td className="td"><StatusBadge status={r.status} /></td>
          <td className="td tabular-nums">{r.units_ready}/{r.units_requested}</td>
          <td className="td text-slate-500">{fmt(r.requested_at)}</td>
        </tr>
      ))}
    </Table>
  );
}

export function RequestsPage() {
  const { user } = useAuth();
  const [show, setShow] = useState<'OPEN' | 'ALL'>('OPEN');
  const [adding, setAdding] = useState(false);
  const q = useApi<RequestRow[]>(show === 'OPEN' ? '/requests?status=OPEN' : '/requests');
  return (
    <>
      <PageHeader title="Blood requests" subtitle="Emergencies first. Open a request (its number) to see where it is and to move it along."
        can={user?.role === 'FRONT_DESK' ? ['create a request', 'open a request to record the sample, delivery or transfusion'] : []}
        actions={<>
          <Tabs value={show} onChange={setShow} options={[{ value: 'OPEN', label: 'Open' }, { value: 'ALL', label: 'All' }]} />
          {user?.role === 'FRONT_DESK' && <Button variant="primary" onClick={() => setAdding(true)}>New request</Button>}
        </>} />
      <Card padded={false}><QueryView q={q}>{(rows) => <RequestTable rows={rows} />}</QueryView></Card>
      <Modal open={adding} title="New transfusion request" onClose={() => setAdding(false)}><NewRequestForm onDone={() => setAdding(false)} /></Modal>
    </>
  );
}
