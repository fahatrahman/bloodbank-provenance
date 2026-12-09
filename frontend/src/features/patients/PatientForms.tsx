// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/patients/PatientForms.tsx
// Register a patient, change their details (with a reason), ask for blood
// (stock check, the bill, Mark as paid, receipt).
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, useAction, useApi } from '../../lib/api';
import type { Patient, Payment, Quote } from '../../lib/types';
import { BLOOD_GROUPS, Button, Field, Modal } from '../../components/ui';
import { ageOf, NameSuggest, Picked } from '../../components/NameSuggest';
import { EDIT_PERSON_REASONS } from '../../lib/reasons';
import { SHORT } from '../../lib/stock';
import { tk } from '../../lib/words';
import { Receipt } from '../../components/Receipt';

export function RegisterPatient({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const patients = useApi<Patient[]>('/patients');
  const [picked, setPicked] = useState<Patient | null>(null);
  const [f, setF] = useState({ hospitalNo: '', fullName: '', dateOfBirth: '', sex: 'M', bloodGroup: '', ward: '' });
  const save = useAction(() => api.post<{ patientId: number }>('/desk/patients', { ...f, bloodGroup: f.bloodGroup || null }),
    'Patient saved');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  if (picked) {
    const busy = (picked.open_requests ?? 0) > 0;
    return (
      <Modal open={open} title="Returning patient" onClose={onClose}>
        <Picked title={picked.full_name}
          rows={[['Age', `${ageOf(picked.date_of_birth) ?? '?'} years`], ['Blood group', <span className="text-red-700">{picked.blood_group ?? 'Not known'}</span>],
            ['Hospital no', <span className="font-mono text-xs">{picked.hospital_no}</span>], ['Ward', picked.ward ?? '-'],
            ['Requests so far', picked.requests ?? 0]]}
          status={busy
            ? <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">A request is already open with the lab</div>
            : <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">Patients can get blood any time</div>}>
          <Button type="button" onClick={() => setPicked(null)}>Not this person</Button>
          <Button type="button" variant="primary" onClick={() => { onClose(); navigate(`/patients/${picked.patient_id}`, { state: { request: !busy } }); }}>
            {busy ? 'Open patient' : 'Request blood'}
          </Button>
        </Picked>
      </Modal>
    );
  }
  const list = patients.data ?? [];
  return (
    <Modal open={open} title="Register patient" onClose={onClose}>
      <form className="grid grid-cols-2 gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const r = await save.mutateAsync();
        onClose();
        navigate(`/patients/${r.patientId}`);
      }}>
        <Field label="Full name" hint="Already on record? Pick them from the list" className="col-span-2">
          <NameSuggest value={f.fullName} onChange={(v) => setF({ ...f, fullName: v })}
            onPick={(k) => setPicked(list.find((p) => p.patient_id === k) ?? null)}
            items={list.map((p) => ({ key: p.patient_id, name: p.full_name, age: ageOf(p.date_of_birth), group: p.blood_group, id: p.hospital_no,
              extra: (p.open_requests ?? 0) > 0 ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Open request</span> : undefined }))} />
        </Field>
        <Field label="Hospital number"><input className="input" value={f.hospitalNo} onChange={set('hospitalNo')} required /></Field>
        <Field label="Ward"><input className="input" value={f.ward} onChange={set('ward')} /></Field>
        <Field label="Date of birth"><input type="date" className="input" value={f.dateOfBirth} onChange={set('dateOfBirth')} required /></Field>
        <Field label="Sex">
          <select className="input" value={f.sex} onChange={set('sex')}><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option></select>
        </Field>
        <Field label="Blood group" className="col-span-2">
          <select className="input" value={f.bloodGroup} onChange={set('bloodGroup')}>
            <option value="">Not known</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </Field>
        <div className="col-span-2 flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>Register</Button>
        </div>
      </form>
    </Modal>
  );
}

export function EditPatient({ patient, onClose }: { patient: Patient; onClose: () => void }) {
  const [f, setF] = useState({ fullName: patient.full_name, bloodGroup: patient.blood_group ?? '', ward: patient.ward ?? '', reason: '' });
  const save = useAction(() => api.put(`/desk/patients/${patient.patient_id}`, { ...f, bloodGroup: f.bloodGroup || null }), 'Patient details saved');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open title="Change patient details" onClose={onClose}>
      <form className="grid grid-cols-2 gap-4" onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(); onClose(); }}>
        <Field label="Full name" className="col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} required /></Field>
        <Field label="Blood group">
          <select className="input" value={f.bloodGroup} onChange={set('bloodGroup')}>
            <option value="">Not known</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </Field>
        <Field label="Ward"><input className="input" value={f.ward} onChange={set('ward')} /></Field>
        <Field label="Reason for the change (kept in the audit trail)" className="col-span-2">
          <input className="input" list="edit-reasons" placeholder="Pick or type a reason" value={f.reason} onChange={set('reason')} required minLength={3} />
          <datalist id="edit-reasons">{EDIT_PERSON_REASONS.map((r) => <option key={r} value={r} />)}</datalist>
        </Field>
        <div className="col-span-2 flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

/** New blood request; without `patientId` the patient is chosen from a list.
 *  1. details: the stock check and the bill update as the desk types
 *  2. payment: the bill in full; "Mark as paid" saves the request and its payment
 *  3. receipt: as the database recorded it; the request is now with the lab */
export function RequestBlood({ patientId, onClose }: { patientId?: number; onClose: () => void }) {
  const navigate = useNavigate();
  const patients = useApi<Patient[]>('/patients');
  const [f, setF] = useState({ patientId: patientId ? String(patientId) : '', component: 'RBC', units: '1', urgency: 'ROUTINE', doctor: '', bloodGroup: '' });
  const [step, setStep] = useState<'details' | 'pay'>('details');
  const [done, setDone] = useState<{ requestId: number; payment: Payment } | null>(null);
  const save = useAction(() => api.post<{ requestId: number; payment: Payment }>('/desk/requests',
    { ...f, bloodGroup: f.bloodGroup || null, paid: true }), 'Paid: request sent to the lab');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const patient = patients.data?.find((p) => String(p.patient_id) === f.patientId);
  const known = patient?.blood_group ?? null;
  const group = known ?? (f.bloodGroup || null);
  const units = Math.min(10, Math.max(1, Number(f.units) || 1));
  const q = useApi<Quote>(f.patientId
    ? `/requests/quote?patientId=${f.patientId}&component=${f.component}&units=${units}${group ? `&bloodGroup=${encodeURIComponent(group)}` : ''}`
    : null);

  if (done) {
    return (
      <Modal open title="Receipt" onClose={() => { onClose(); navigate(`/requests/${done.requestId}`); }}>
        <Receipt p={done.payment} actions={<Button variant="primary" onClick={() => { onClose(); navigate(`/requests/${done.requestId}`); }}>Open request</Button>} />
      </Modal>
    );
  }

  const bill = q.data && (
    <div className="space-y-1 text-sm">
      <div className="flex justify-between"><span className="text-slate-600">6 screening tests</span><span className="tabular-nums">{tk(q.data.testCharge)}</span></div>
      <div className="flex justify-between"><span className="text-slate-600">{q.data.processing.label}</span><span className="tabular-nums">{tk(q.data.processing.amount)}</span></div>
      <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold">
        <span>{units} bag{units > 1 ? 's' : ''} × {tk(q.data.perBag)}</span><span className="tabular-nums">{tk(q.data.total)}</span>
      </div>
    </div>
  );

  if (step === 'pay' && q.data && patient) {
    return (
      <Modal open title="Take the payment" onClose={onClose}>
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
            <div className="font-semibold">{patient.full_name} <span className="font-normal text-slate-500">· {patient.hospital_no}</span></div>
            <div className="text-slate-600">{units} × {SHORT[f.component]} {group ?? ''} · {f.urgency === 'URGENT' ? 'Urgent' : 'Routine'} · {f.doctor}</div>
          </div>
          <div className="rounded-xl border border-slate-200 px-4 py-3">
            {q.data.tests.map((t) => (
              <div key={t.item_code} className="flex justify-between py-0.5 text-sm"><span className="text-slate-600">{t.label}</span><span className="tabular-nums">{tk(t.amount)}</span></div>
            ))}
            <div className="flex justify-between py-0.5 text-sm"><span className="text-slate-600">{q.data.processing.label}</span><span className="tabular-nums">{tk(q.data.processing.amount)}</span></div>
            <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-900 px-3 py-2 text-white">
              <span className="text-sm">{units} bag{units > 1 ? 's' : ''} × {tk(q.data.perBag)}</span>
              <span className="text-lg font-semibold tabular-nums">{tk(q.data.total)}</span>
            </div>
          </div>
          <p className="text-xs text-slate-500">The blood is free: the patient pays for the tests and processing, per bag asked for. Refunded if cancelled before the crossmatch is done.</p>
          <div className="flex justify-between gap-2">
            <Button type="button" onClick={() => setStep('details')}>Back</Button>
            <Button variant="primary" busy={save.isPending} onClick={async () => setDone(await save.mutateAsync())}>
              Mark as paid · {tk(q.data.total)}
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open title="Request blood" onClose={onClose}>
      <form className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); setStep('pay'); }}>
        {!patientId && (
          <Field label="Patient" className="col-span-2">
            <select className="input" value={f.patientId} onChange={set('patientId')} required>
              <option value="">Choose…</option>
              {patients.data?.map((p) => <option key={p.patient_id} value={p.patient_id} disabled={(p.open_requests ?? 0) > 0}>{p.full_name} · {p.hospital_no} · {p.blood_group ?? '?'}{(p.open_requests ?? 0) > 0 ? ' · request open' : ''}</option>)}
            </select>
          </Field>
        )}
        <Field label="Blood needed">
          <select className="input" value={f.component} onChange={set('component')}>
            <option value="RBC">Red cells</option><option value="PLASMA">Plasma</option><option value="PLATELETS">Platelets</option>
          </select>
        </Field>
        <Field label="Bags"><input type="number" className="input" min={1} max={10} value={f.units} onChange={set('units')} required /></Field>
        <Field label="Urgency">
          <select className="input" value={f.urgency} onChange={set('urgency')}><option value="ROUTINE">Routine</option><option value="URGENT">Urgent</option></select>
        </Field>
        <Field label="Doctor"><input className="input" value={f.doctor} onChange={set('doctor')} required minLength={2} /></Field>
        {f.patientId && !known && (
          <Field label="Blood group (if known)" hint="Optional: not on record yet" className="col-span-2">
            <select className="input" value={f.bloodGroup} onChange={set('bloodGroup')}>
              <option value="">Not known</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}
            </select>
          </Field>
        )}
        {q.data && (
          <div className="col-span-2 overflow-hidden rounded-xl border border-slate-200">
            <div className={`px-4 py-2 text-sm font-medium ${q.data.enough ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
              {q.data.enough
                ? `In stock${group ? ` for ${group}` : ''}: ${q.data.available} suitable ${SHORT[f.component]} bag${q.data.available === 1 ? '' : 's'}`
                : `Not enough in stock: ${q.data.available} suitable bag${q.data.available === 1 ? '' : 's'}, ${units} asked for. The request cannot be made now.`}
            </div>
            <div className="px-4 py-3">{bill}</div>
          </div>
        )}
        <div className="col-span-2 flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!q.data?.enough}>Continue to payment</Button>
        </div>
      </form>
    </Modal>
  );
}
