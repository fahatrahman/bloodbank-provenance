// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/lab/CollectionsPage.tsx
// Collections: the lab takes the blood from a donor the front desk has
// registered, then separates it into bags. The new bags wait in
// quarantine until the Tests section clears them.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api, fmt, useAction, useApi } from '../../lib/api';
import type { Donation } from '../../lib/types';
import { StatusBadge } from '../../components/StatusBadge';
import { Button, Card, Empty, Field, Modal, PageHeader, QueryView } from '../../components/ui';

const TYPES = [
  { code: 'RBC', name: 'Red cells' }, { code: 'PLASMA', name: 'Plasma' },
  { code: 'PLATELETS', name: 'Platelets' }, { code: 'CRYO', name: 'Cryo' },
] as const;

function CollectForm({ d, onDone }: { d: Donation; onDone: () => void }) {
  const [volume, setVolume] = useState('450');
  const [hb, setHb] = useState('13.5');
  const save = useAction(() => api.post(`/lab/donations/${d.donation_id}/collect`, { volume: Number(volume), hemoglobin: Number(hb) }),
    'Collection recorded. The 6 screening tests are now waiting in Tests.');
  return (
    <form className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onDone }); }}>
      <Field label="Volume taken (ml)"><input className="input" type="number" min={100} max={600} value={volume} onChange={(e) => setVolume(e.target.value)} required /></Field>
      <Field label="Hemoglobin (g/dL)"><input className="input" type="number" step="0.1" min={5} max={25} value={hb} onChange={(e) => setHb(e.target.value)} required /></Field>
      <div className="col-span-2 flex justify-end"><Button type="submit" variant="primary" busy={save.isPending}>Record collection</Button></div>
    </form>
  );
}

function SeparateForm({ d, onDone }: { d: Donation; onDone: () => void }) {
  const [types, setTypes] = useState<string[]>(['RBC', 'PLASMA', 'PLATELETS']);
  const save = useAction(() => api.post(`/lab/donations/${d.donation_id}/separate`, { types }),
    'Separated. The new bags are quarantined until every test is negative.');
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onDone }); }}>
      <p className="text-sm text-slate-600">Which bags are made from this donation?</p>
      <div className="grid grid-cols-2 gap-2">
        {TYPES.map((t) => (
          <label key={t.code} className="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm">
            <input type="checkbox" className="accent-red-700" checked={types.includes(t.code)}
              onChange={(e) => setTypes(e.target.checked ? [...types, t.code] : types.filter((x) => x !== t.code))} />
            {t.name}
          </label>
        ))}
      </div>
      <p className="text-xs text-slate-500">Each bag gets its own barcode and a family link back to this donation.</p>
      <div className="flex justify-end"><Button type="submit" variant="primary" busy={save.isPending} disabled={types.length === 0}>Separate into bags</Button></div>
    </form>
  );
}

function Lane({ n, title, hint, children, count }: { n: string; title: string; hint: string; children: ReactNode; count: number }) {
  return (
    <Card padded={false} title={<span className="flex items-center gap-2"><span className="flex size-6 items-center justify-center rounded-full bg-red-700 text-xs font-bold text-white">{n}</span>{title}
      <span className="rounded-full bg-slate-100 px-2 text-xs font-semibold text-slate-600">{count}</span></span>} subtitle={hint}>
      {children}
    </Card>
  );
}

function DonationLine({ d, action }: { d: Donation; action?: ReactNode }) {
  return (
    <li className="flex items-center gap-4 px-5 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2"><span className="mono font-semibold">{d.donation_code}</span><StatusBadge status={d.status} /></div>
        <div className="text-sm text-slate-600">{d.donor}{d.donor_group && <span className="ml-1.5 rounded bg-red-50 px-1.5 text-xs font-semibold text-red-700">{d.donor_group}</span>}</div>
        <div className="text-xs text-slate-400">
          {d.collection_time ? <>Collected {fmt(d.collection_time)} · {d.volume_ml} ml</> : <>Registered {fmt(d.created_at)}</>}
          {d.bags > 0 && <> · {d.bags} bag{d.bags > 1 ? 's' : ''}</>}
        </div>
      </div>
      {action}
    </li>
  );
}

export function CollectionsPage() {
  const q = useApi<Donation[]>('/lab/donations?status=ALL');
  const [form, setForm] = useState<{ kind: 'collect' | 'separate'; d: Donation } | null>(null);
  return (
    <>
      <PageHeader title="Collections"
        subtitle={<>The front desk registers the donor. You take the blood, then separate it into bags. The bags stay in quarantine until <Link className="font-medium text-red-700 hover:underline" to="/lab/tests">Tests</Link> clears them.</>}
        can={['record a collection', 'separate a donation into bags']} />
      <QueryView q={q}>{(rows) => {
        const waiting = rows.filter((d) => d.status === 'REGISTERED');
        const collected = rows.filter((d) => d.status === 'COLLECTED');
        const done = rows.filter((d) => !['REGISTERED', 'COLLECTED'].includes(d.status)).slice(0, 8);
        return (
          <div className="grid gap-6 xl:grid-cols-2">
            <Lane n="1" title="Take the blood" hint="Donors registered at the front desk, waiting for collection" count={waiting.length}>
              {waiting.length === 0 ? <Empty>No donor is waiting.</Empty> : <ul className="divide-y divide-slate-100">
                {waiting.map((d) => <DonationLine key={d.donation_id} d={d} action={<Button size="sm" variant="primary" onClick={() => setForm({ kind: 'collect', d })}>Record collection</Button>} />)}
              </ul>}
            </Lane>
            <Lane n="2" title="Separate into bags" hint="Blood taken; split it into red cells, plasma, platelets" count={collected.length}>
              {collected.length === 0 ? <Empty>Nothing to separate.</Empty> : <ul className="divide-y divide-slate-100">
                {collected.map((d) => <DonationLine key={d.donation_id} d={d} action={<Button size="sm" variant="primary" onClick={() => setForm({ kind: 'separate', d })}>Separate</Button>} />)}
              </ul>}
            </Lane>
            <div className="xl:col-span-2">
              <Card padded={false} title="Recently finished" subtitle="Separated donations; their bags are in Tests or already decided">
                {done.length === 0 ? <Empty>Nothing yet.</Empty> : <ul className="grid divide-y divide-slate-100 md:grid-cols-2 md:divide-y-0">
                  {done.map((d) => <DonationLine key={d.donation_id} d={d}
                    action={<Link className="text-xs font-medium text-red-700 hover:underline" to={`/lab/tests?tab=${d.status === 'CLEARED' ? 'passed' : d.status === 'REJECTED' ? 'failed' : 'todo'}`}>Test report →</Link>} />)}
                </ul>}
              </Card>
            </div>
          </div>
        );
      }}</QueryView>
      <Modal open={form?.kind === 'collect'} title={`Record collection: ${form?.d.donation_code ?? ''}`} onClose={() => setForm(null)}>
        {form?.kind === 'collect' && <CollectForm d={form.d} onDone={() => setForm(null)} />}
      </Modal>
      <Modal open={form?.kind === 'separate'} title={`Separate ${form?.d.donation_code ?? ''}`} onClose={() => setForm(null)}>
        {form?.kind === 'separate' && <SeparateForm d={form.d} onDone={() => setForm(null)} />}
      </Modal>
    </>
  );
}
