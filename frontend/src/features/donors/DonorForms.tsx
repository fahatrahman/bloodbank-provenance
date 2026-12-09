// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/donors/DonorForms.tsx
// Register a donor, change a donor's details (with a reason), collect blood.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, fmtDate, useAction, useApi } from '../../lib/api';
import { ageOf, NameSuggest, Picked } from '../../components/NameSuggest';
import type { Donor } from '../../lib/types';
import { BLOOD_GROUPS, Button, Field, Modal } from '../../components/ui';
import { EDIT_PERSON_REASONS } from '../../lib/reasons';

export function RegisterDonor({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const donors = useApi<Donor[]>('/donors');
  const [picked, setPicked] = useState<Donor | null>(null);
  const [f, setF] = useState({ nationalId: '', fullName: '', dateOfBirth: '', sex: 'M', bloodGroup: '', phone: '' });
  const save = useAction(() => api.post<{ donorId: number }>('/desk/donors', { ...f, bloodGroup: f.bloodGroup || null }),
    'Donor registered: sent to lab');
  const checkIn = useAction(() => api.post(`/desk/donors/${picked!.donor_id}/check-in`), 'Sent to lab');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  if (picked) {
    const can = picked.eligibility === 'ELIGIBLE' && picked.ready === 'Y';
    return (
      <Modal open={open} title="Returning donor" onClose={onClose}>
        <Picked title={picked.full_name}
          rows={[['Age', `${ageOf(picked.date_of_birth) ?? '?'} years`], ['Blood group', <span className="text-red-700">{picked.blood_group ?? 'Not known'}</span>],
            ['National ID', <span className="font-mono text-xs">{picked.national_id}</span>], ['Phone', picked.phone ?? '-'],
            ['Donations', picked.donations ?? 0], ['Last donation', picked.last_donation ? fmtDate(picked.last_donation) : 'Never']]}
          status={picked.eligibility !== 'ELIGIBLE'
            ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">Deferred: failed a test. Cannot donate.</div>
            : picked.checked_in === 'Y'
              ? <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium text-sky-800">Already with the lab today</div>
              : can
                ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">Can donate now</div>
                : <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">Too soon: next donation on <b>{picked.next_donation}</b></div>}>
          <Button type="button" onClick={() => setPicked(null)}>Not this person</Button>
          <Button type="button" variant="primary" busy={checkIn.isPending} disabled={!can || picked.checked_in === 'Y'}
            onClick={async () => { await checkIn.mutateAsync(); onClose(); navigate(`/donors/${picked.donor_id}`); }}>Send to lab</Button>
        </Picked>
      </Modal>
    );
  }
  const list = donors.data ?? [];
  return (
    <Modal open={open} title="Register donor" onClose={onClose}>
      <form className="grid grid-cols-2 gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const r = await save.mutateAsync();
        onClose();
        navigate(`/donors/${r.donorId}`);
      }}>
        <Field label="Full name" hint="Already on record? Pick them from the list" className="col-span-2">
          <NameSuggest value={f.fullName} onChange={(v) => setF({ ...f, fullName: v })}
            onPick={(k) => setPicked(list.find((d) => d.donor_id === k) ?? null)}
            items={list.map((d) => ({ key: d.donor_id, name: d.full_name, age: ageOf(d.date_of_birth), group: d.blood_group, id: d.national_id,
              extra: d.eligibility !== 'ELIGIBLE' ? <span className="rounded-full bg-red-600/10 px-2 py-0.5 text-[11px] font-semibold text-red-700">Deferred</span>
                : d.ready === 'Y' ? <span className="rounded-full bg-emerald-600/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Can donate</span>
                : <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800">From {d.next_donation}</span> }))} />
        </Field>
        <Field label="National ID"><input className="input" value={f.nationalId} onChange={set('nationalId')} required minLength={5} /></Field>
        <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Date of birth" hint="18 to 65 years"><input type="date" className="input" value={f.dateOfBirth} onChange={set('dateOfBirth')} required /></Field>
        <Field label="Sex">
          <select className="input" value={f.sex} onChange={set('sex')}><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option></select>
        </Field>
        <Field label="Blood group (if known)" hint="The lab confirms it" className="col-span-2">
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

export function EditDonor({ donor, open, onClose }: { donor: Donor; open: boolean; onClose: () => void }) {
  const [f, setF] = useState({ fullName: donor.full_name, bloodGroup: donor.blood_group ?? '', phone: donor.phone ?? '', reason: '' });
  const update = useAction(() => api.put(`/desk/donors/${donor.donor_id}`, { ...f, bloodGroup: f.bloodGroup || null }), 'Donor details saved');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} title="Change donor details" onClose={onClose}>
      <form className="grid grid-cols-2 gap-4" onSubmit={async (e) => { e.preventDefault(); await update.mutateAsync(); onClose(); }}>
        <Field label="Full name" className="col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} required /></Field>
        <Field label="Blood group">
          <select className="input" value={f.bloodGroup} onChange={set('bloodGroup')}>
            <option value="">Not known</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </Field>
        <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Reason for the change (kept in the audit trail)" className="col-span-2">
          <input className="input" list="edit-reasons" placeholder="Pick or type a reason" value={f.reason} onChange={set('reason')} required minLength={3} />
          <datalist id="edit-reasons">{EDIT_PERSON_REASONS.map((r) => <option key={r} value={r} />)}</datalist>
        </Field>
        <div className="col-span-2 flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={update.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

const KINDS = [['RBC', 'Red cells'], ['PLASMA', 'Plasma'], ['PLATELETS', 'Platelets']] as const;
// The donor health check done just before the needle. The same limits are
// enforced again by PKG_BANK.COLLECT_BLOOD (WHO donor selection guidelines).
type Vitals = { weightKg: string; bpSystolic: string; bpDiastolic: string; pulse: string; temperature: string; hemoglobin: string };
function problems(v: Vitals, volume: number, questionsOk: boolean): string[] {
  const n = (k: keyof Vitals) => Number(v[k]);
  const out: string[] = [];
  if (!questionsOk) out.push('Health questions not passed');
  if (v.weightKg && n('weightKg') < (volume <= 350 ? 45 : 50)) out.push(`Weight under ${volume <= 350 ? 45 : 50} kg for ${volume} ml`);
  if (v.bpSystolic && (n('bpSystolic') < 100 || n('bpSystolic') > 180)) out.push('Top blood pressure must be 100-180');
  if (v.bpDiastolic && (n('bpDiastolic') < 60 || n('bpDiastolic') > 100)) out.push('Bottom blood pressure must be 60-100');
  if (v.pulse && (n('pulse') < 50 || n('pulse') > 100)) out.push('Pulse must be 50-100 per minute');
  if (v.temperature && n('temperature') > 37.5) out.push('Fever (above 37.5 °C)');
  if (v.hemoglobin && n('hemoglobin') < 12.5) out.push('Hemoglobin under 12.5 g/dL');
  return out;
}

export function CollectBlood({ donor, open, onClose }: { donor: Donor; open: boolean; onClose: () => void }) {
  const [v, setV] = useState<Vitals>({ weightKg: '', bpSystolic: '', bpDiastolic: '', pulse: '', temperature: '', hemoglobin: '' });
  const [questionsOk, setQuestionsOk] = useState(false);
  const [volumeMl, setVolumeMl] = useState('450');
  const [components, setComponents] = useState<string[]>(['RBC', 'PLASMA', 'PLATELETS']);
  const [bloodGroup, setBloodGroup] = useState(donor.blood_group ?? '');
  const save = useAction(() => api.post('/lab/donations', { donorId: donor.donor_id, volumeMl, ...v, questionsOk, components, bloodGroup: donor.blood_group ? null : bloodGroup || null }),
    'Blood taken');
  const toggle = (k: string) => setComponents(components.includes(k) ? components.filter((c) => c !== k) : [...components, k]);
  const set = (k: keyof Vitals) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const filled = Object.values(v).every((x) => x !== '');
  const bad = problems(v, Number(volumeMl), questionsOk);
  const ready = filled && bad.length === 0 && components.length > 0;
  const num = (k: keyof Vitals, label: string, hint: string, step = '1') => (
    <Field label={label} hint={hint}><input type="number" step={step} className="input" value={v[k]} onChange={set(k)} required /></Field>
  );
  return (
    <Modal open={open} title={`Collect blood: ${donor.full_name}`} onClose={onClose}>
      <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(); onClose(); }}>
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">1. Health check</h3>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={questionsOk} onChange={() => setQuestionsOk(!questionsOk)} />
            Health questions passed
          </label>
          <div className="grid grid-cols-3 gap-3">
            {num('weightKg', 'Weight (kg)', '50+ for 450 ml', '0.1')}
            {num('bpSystolic', 'BP top', '100-180')}
            {num('bpDiastolic', 'BP bottom', '60-100')}
            {num('pulse', 'Pulse (/min)', '50-100')}
            {num('temperature', 'Temperature (°C)', 'Up to 37.5', '0.1')}
            {num('hemoglobin', 'Hemoglobin (g/dL)', 'Finger-prick, 12.5+', '0.1')}
          </div>
          {bad.length > 0 && filled && (
            <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
              <b>Cannot donate:</b> {bad.join('; ')}
            </div>
          )}
          {!filled && bad.filter((x) => !x.startsWith('Health')).length > 0 && <p className="text-sm text-red-700">{bad.filter((x) => !x.startsWith('Health')).join('; ')}</p>}
          {ready && <p className="text-sm font-medium text-emerald-700">OK to donate</p>}
        </section>
        <section className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4">
          <h3 className="col-span-2 -mb-2 text-sm font-semibold">2. Blood</h3>
          <Field label="Volume taken (ml)" hint="450 (350 if 45-50 kg)"><input type="number" className="input" value={volumeMl} onChange={(e) => setVolumeMl(e.target.value)} min={100} max={600} required /></Field>
          <Field label="Blood group (if known)" hint={donor.blood_group ? 'On record; the test confirms it' : 'Optional; the test confirms it'}>
            <select className="input" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} disabled={!!donor.blood_group}>
              <option value="">Not known</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}
            </select>
          </Field>
          <fieldset className="col-span-2">
            <legend className="mb-1 text-xs font-medium text-slate-600">Bags</legend>
            <div className="flex gap-5">
              {KINDS.map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={components.includes(k)} onChange={() => toggle(k)} /> {l}
                </label>
              ))}
            </div>
          </fieldset>
        </section>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending} disabled={!ready}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
