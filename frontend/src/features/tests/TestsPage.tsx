// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/tests/TestsPage.tsx
// Donor's blood (lab, donor side): Donors to collect (ready donors) -> To test: enter the 6 results; the database passes or fails the
// donation by itself. Passed: bags go to stock (bag number + fridge).
// Failed: bags are thrown away.
import { useState } from 'react';
import { Link } from 'react-router';
import { api, useAction, useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { Donation, Donor, Result } from '../../lib/types';
import { CollectBlood } from '../donors/DonorForms';
import { COMPONENT, TEST_NAMES } from '../../lib/words';
import { FAIL_DONATION_REASONS, TEST_CORRECTION_REASONS } from '../../lib/reasons';
import { BLOOD_GROUPS, Button, Card, Empty, Field, PageHeader, QueryView, Stat } from '../../components/ui';
import { CircleCheck, CircleX, FlaskConical, Syringe, type LucideIcon } from 'lucide-react';
import { TestChips } from '../../components/TestChips';
import { Act } from '../../components/Act';

type Stage = 'collect' | 'todo' | 'passed' | 'failed';
const STAGES: { key: Stage; statuses: string[]; title: string; icon: LucideIcon; stat: 'amber' | 'sky' | 'emerald' | 'red' }[] = [
  { key: 'collect', statuses: [], title: 'Donors to collect', icon: Syringe, stat: 'amber' },
  { key: 'todo', statuses: ['COLLECTED', 'TESTING'], title: 'Donations to test', icon: FlaskConical, stat: 'sky' },
  { key: 'passed', statuses: ['PASSED'], title: 'Donations passed', icon: CircleCheck, stat: 'emerald' },
  { key: 'failed', statuses: ['FAILED'], title: 'Donations failed', icon: CircleX, stat: 'red' },
];

export function TestsPage() {
  const all = useApi<Donation[]>('/lab/donations?view=all');
  const donors = useApi<Donor[]>('/donors');
  // sent to the lab by the front desk today, and allowed to donate
  const ready = (donors.data ?? []).filter((d) => d.checked_in === 'Y' && d.ready === 'Y' && d.eligibility === 'ELIGIBLE');
  const [picked, setPicked] = useState<Stage | null>(null);
  return (
    <>
      <PageHeader icon={FlaskConical} title="Donor's blood" />
      <QueryView q={all}>{(list) => {
        const rowsOf = (s: typeof STAGES[number]) => list.filter((d) => s.statuses.includes(d.status));
        const size = (s: typeof STAGES[number]) => s.key === 'collect' ? ready.length : rowsOf(s).length;
        const stage = picked ?? (rowsOf(STAGES[1]).length ? 'todo' : 'collect');
        const cur = STAGES.find((s) => s.key === stage)!;
        const rows = rowsOf(cur);
        return (
          <>
            <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
              {STAGES.map((s) => (
                <Stat key={s.key} icon={s.icon} label={s.title} value={size(s)} tone={s.stat}
                  active={stage === s.key} onClick={() => setPicked(s.key)} />
              ))}
            </div>
            <Card padded={false} icon={cur.icon} title={cur.title}>
              {stage === 'collect' ? (ready.length === 0 ? <Empty>None</Empty> : (
                <ul className="divide-y divide-slate-100">
                  <li className="flex gap-4 bg-slate-50 px-5 py-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    <span className="w-48">Donor</span><span className="w-10">Group</span><span className="flex-1">Donated before</span>
                  </li>
                  {ready.map((d) => <CollectRow key={d.donor_id} d={d} />)}
                </ul>
              )) : rows.length === 0 ? <Empty>None</Empty> : (
                <ul className="divide-y divide-slate-100">
                  <li className="hidden gap-x-4 bg-slate-50 px-5 py-2 text-xs font-semibold tracking-wide text-slate-500 uppercase sm:flex">
                    <span className="w-16">Donation</span><span className="w-40">Donor</span><span className="flex-1">{stage === 'todo' ? 'Tests' : 'Bags'}</span>
                  </li>
                  {rows.map((d) => <Row key={d.donation_id} d={d} stage={stage} />)}
                </ul>
              )}
            </Card>
          </>
        );
      }}</QueryView>
    </>
  );
}

function CollectRow({ d }: { d: Donor }) {
  const { lab } = useRoles();
  const [open, setOpen] = useState(false);
  return (
    <li className="flex items-center gap-4 px-5 py-3 text-sm">
      <Link to={`/donors/${d.donor_id}`} className="w-48 truncate font-medium hover:underline">{d.full_name}</Link>
      <b className="w-10">{d.blood_group ?? '?'}</b>
      <span className="flex-1 text-slate-500">{d.donations ? `${d.donations} time${d.donations > 1 ? 's' : ''}` : 'First time'}</span>
      {lab && <Button size="sm" variant="primary" onClick={() => setOpen(true)}>Collect</Button>}
      {open && <CollectBlood donor={d} open onClose={() => setOpen(false)} />}
    </li>
  );
}

function Row({ d, stage }: { d: Donation; stage: Stage }) {
  const { lab } = useRoles();
  const [form, setForm] = useState(false);
  const bags = (d.bags ?? '').split(',').filter(Boolean).map((s) => s.split(':') as [string, string]);
  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="mono w-16 shrink-0">{d.donation_code}</span>
        <Link to={`/donors/${d.donor_id}`} className="w-40 shrink-0 truncate text-sm font-medium hover:underline">{d.donor_name}</Link>
        {/* phones: the tests or bags go on their own line under the donor */}
        <span className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          {stage === 'todo' ? <TestChips t={d} /> : (
            <span className="flex flex-wrap gap-1.5">
              {bags.map(([c, s]) => <span key={c} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{COMPONENT[c]}: {s === 'IN_STOCK' ? 'in stock' : s.toLowerCase().replace('_', ' ')}</span>)}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {lab && stage === 'todo' && <Button size="sm" variant={form ? 'secondary' : 'primary'} onClick={() => setForm(!form)}>{form ? 'Close' : 'Enter results'}</Button>}
          {lab && stage === 'passed' && <>
            <Button size="sm" onClick={() => setForm(!form)}>{form ? 'Close' : 'Correct'}</Button>
            <Act label="Fail" variant="danger" done="Donation failed: bags pulled back"
              ask={{ title: `Fail ${d.donation_code}?`, choices: FAIL_DONATION_REASONS, text: 'Its bags are pulled back.' }}
              run={(reason) => api.post(`/lab/donations/${d.donation_id}/fail`, { reason })} />
          </>}
          {stage === 'failed' && <Link to={`/donors/${d.donor_id}`} className="text-sm font-medium text-red-700 hover:underline">History →</Link>}
        </span>
      </div>
      {form && <div className="mt-3 rounded-lg bg-slate-50 p-4"><ResultsForm d={d} correcting={stage === 'passed'} onDone={() => setForm(false)} /></div>}
    </li>
  );
}

function ResultsForm({ d, correcting, onDone }: { d: Donation; correcting?: boolean; onDone: () => void }) {
  const [v, setV] = useState<Record<string, string>>({
    hiv: d.hiv ?? '', hbv: d.hbv ?? '', hcv: d.hcv ?? '', syphilis: d.syphilis ?? '', malaria: d.malaria ?? '', bloodGroup: d.blood_group ?? '',
  });
  const [reason, setReason] = useState('');
  const changed = TEST_NAMES.some(({ key }) => (d[key] ?? '') !== v[key]) || (d.blood_group ?? '') !== v.bloodGroup;
  const fixing = TEST_NAMES.some(({ key }) => d[key] && d[key] !== v[key]) || (d.blood_group && d.blood_group !== v.bloodGroup);
  const save = useAction(() => api.post(`/lab/donations/${d.donation_id}/tests`, {
    ...Object.fromEntries(TEST_NAMES.map(({ key }) => [key, (v[key] || null) as Result])),
    bloodGroup: v.bloodGroup || null, reason: reason || undefined,
  }), 'Results saved');
  const allNeg = () => setV({ ...v, ...Object.fromEntries(TEST_NAMES.map(({ key }) => [key, 'NEGATIVE'])) });

  return (
    <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(); onDone(); }}>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {TEST_NAMES.map(({ key, label }) => (
          <Field key={key} label={label}>
            <select className={`input ${v[key] === 'POSITIVE' ? 'border-red-400 text-red-700' : ''}`} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })}>
              <option value="">Not done</option><option value="NEGATIVE">Negative</option><option value="POSITIVE">Positive</option>
            </select>
          </Field>
        ))}
        <Field label="Blood group">
          <select className="input" value={v.bloodGroup} onChange={(e) => setV({ ...v, bloodGroup: e.target.value })}>
            <option value="">Not done</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </Field>
      </div>
      {fixing && (
        <Field label="Why is a result being changed? (kept in the audit trail)">
          <input className="input" list="correction-reasons" placeholder="Pick or type a reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} />
          <datalist id="correction-reasons">{TEST_CORRECTION_REASONS.map((r) => <option key={r} value={r} />)}</datalist>
        </Field>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={save.isPending} disabled={!changed}>{correcting ? 'Save correction' : 'Save results'}</Button>
        {!correcting && <Button type="button" onClick={allNeg}>All negative</Button>}
      </div>
    </form>
  );
}
