// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/trace/BagTimelinePage.tsx
// One bag, explained: what it is, where it is now, how far it got, what
// the signed-in role may do with it, and its history written as sentences.
// Rows recorded by the same action (for example "status changed" and
// "location changed" when a bag is made) are shown as one entry.
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, fmt, fmtDate, useAction, useApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { BagEvent, BagTrace, ContextStep, Lookups } from '../../lib/types';
import { actionText, pretty, ROLE_TEXT, STATUS_HELP } from '../../lib/words';
import { StatusBadge } from '../../components/StatusBadge';
import { ReasonDialog } from '../../components/ReasonDialog';
import { QuarantineDialog } from '../../components/QuarantineDialog';
import { Button, Card, Field, Loading, PageHeader, QueryView, Tabs } from '../../components/ui';
import { Graph } from './LineagePage';

interface BagHit { component_id: number; barcode: string; type_code: string; blood_group: string; status: string }
type Bag = BagTrace['bag'] & {
  donation_code: string | null; donor: string | null; made_from: string | null; made_by: string | null;
  children: number; for_patient: string | null;
};

// ---------------------------------------------------------------- search
function BagSearch({ autoFocus }: { autoFocus?: boolean }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const hits = useApi<BagHit[]>(q.trim().length >= 2 ? `/trace/bags?q=${encodeURIComponent(q.trim())}` : null);
  const go = (b: string) => { setQ(''); setOpen(false); navigate(`/trace/bag/${b}`); };
  return (
    <div className="relative w-full max-w-md">
      <input className="input" type="search" value={q} autoFocus={autoFocus} placeholder="Type a barcode, e.g. DN1009 or PL0001"
        aria-label="Find a bag by barcode" onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && hits.data?.[0]) go(hits.data[0].barcode); }} />
      {open && q.trim().length >= 2 && (
        <ul className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {hits.data?.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No bag matches “{q}”.</li>}
          {hits.data?.map((b) => (
            <li key={b.component_id}>
              <button onMouseDown={() => go(b.barcode)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50">
                <span><span className="mono font-medium">{b.barcode}</span> <span className="text-xs text-slate-500">{b.type_code} · {b.blood_group}</span></span>
                <StatusBadge status={b.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- journey
const PATH = [
  { s: 'QUARANTINED', label: 'Testing' },
  { s: 'AVAILABLE', label: 'In stock' },
  { s: 'RESERVED', label: 'Reserved' },
  { s: 'ISSUED', label: 'Sent to ward' },
  { s: 'TRANSFUSED', label: 'Given' },
];
const END: Record<string, { label: string; tone: string }> = {
  DISCARDED: { label: 'Discarded', tone: 'bg-red-600' },
  EXPIRED: { label: 'Expired', tone: 'bg-red-600' },
  RECALLED: { label: 'Recalled', tone: 'bg-orange-500' },
  PROCESSED: { label: 'Made into other bags', tone: 'bg-violet-600' },
};

function Journey({ status, events }: { status: string; events: BagEvent[] }) {
  const reached = new Set(events.filter((e) => e.event === 'STATUS').map((e) => e.detail.split(' -> ')[1]));
  const end = END[status];
  // a bag put back on hold is "Testing" again: show where it is now, not the furthest point
  const current = PATH.findIndex((p) => p.s === status);
  return (
    <ol className="flex flex-wrap items-center gap-y-3">
      {PATH.map((p, i) => {
        const done = reached.has(p.s);
        const now = i === current;
        return (
          <li key={p.s} className="flex items-center">
            <span className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
              now ? 'bg-red-700 text-white' : done ? 'bg-slate-200 text-slate-700' : 'border border-dashed border-slate-300 text-slate-400'}`}>
              {done && !now && <span aria-hidden>✓</span>}{p.label}
            </span>
            {i < PATH.length - 1 && <span className={`mx-1 h-px w-5 ${done ? 'bg-slate-300' : 'bg-slate-200'}`} />}
          </li>
        );
      })}
      {end && (
        <li className="ml-3 flex items-center gap-2">
          <span className="text-slate-300">→</span>
          <span className={`rounded-full px-3 py-1 text-xs font-medium text-white ${end.tone}`}>{end.label}</span>
        </li>
      )}
    </ol>
  );
}

// ---------------------------------------------------------------- history
interface Entry {
  key: string; at: string; title: string; who: string; role: string; reason: string | null;
  auto: boolean; override: boolean; contextId: number | null;
  status?: [string, string]; move?: [string, string]; note?: string; kind: 'change' | 'test' | 'alert';
}

function toEntries(events: BagEvent[]): Entry[] {
  const groups = new Map<string, BagEvent[]>();
  events.forEach((e, i) => {
    const key = e.context_id && e.event !== 'ALERT' ? `c${e.context_id}` : `e${i}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  });
  return [...groups.entries()].map(([key, g]) => {
    const first = g[0];
    const st = g.find((e) => e.event === 'STATUS');
    const loc = g.find((e) => e.event === 'LOCATION');
    const entry: Entry = {
      key, at: first.at, who: first.who, role: first.role, reason: g.find((e) => e.reason)?.reason ?? null,
      auto: g.some((e) => e.is_cascade === 'Y'), override: g.some((e) => e.is_override === 'Y'),
      contextId: first.context_id, title: actionText(first.action_name), kind: 'change',
    };
    if (st) {
      const [from, to] = st.detail.split(' -> ');
      entry.status = [from, to];
    }
    if (loc) {
      const [from, to] = loc.detail.split(' -> ');
      entry.move = [from, to];
      if (!st && from !== '(new)') entry.title = 'Moved to another fridge';
    }
    if (first.event === 'CROSSMATCH') {
      const m = first.detail.match(/Request (\d+): rules (\w+), lab (\w+)/);
      entry.kind = 'test';
      entry.title = `Tested against the patient of request ${m?.[1] ?? '?'}`;
      entry.note = m ? `Rule check: ${pretty(m[2])}. Lab result: ${pretty(m[3])}.` : first.detail;
    } else if (first.event === 'DECISION') {
      entry.kind = 'test';
      entry.title = first.detail.includes('APPROVED') ? 'Crossmatch approved by the lab' : first.detail.replace(/_/g, ' ').toLowerCase();
    } else if (first.event === 'ALERT') {
      entry.kind = 'alert';
      const m = first.detail.match(/^\w+ to (\w+): ([\s\S]*)$/);
      entry.title = `Alert sent to the ${ROLE_TEXT[m?.[1] ?? ''] ?? 'staff'}`;
      entry.note = m?.[2] ?? first.detail;
      entry.reason = null;
    }
    return entry;
  });
}

function WhyChain({ contextId }: { contextId: number }) {
  const q = useApi<ContextStep[]>(`/trace/context/${contextId}/chain`);
  if (q.isLoading) return <Loading />;
  const steps = [...(q.data ?? [])].reverse();
  return (
    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-sm">
      <p className="mb-2 text-xs font-semibold text-amber-900">Nobody did this by hand. It happened because:</p>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={s.context_id} className="flex gap-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-200 text-[11px] font-semibold text-amber-900">{i + 1}</span>
            <span>
              <b>{actionText(s.action_name)}</b>
              <span className="text-slate-600"> {s.is_cascade === 'Y' ? '(automatic)' : `by ${s.who}`}, {fmt(s.started_at, true)}</span>
              {s.reason && <span className="block text-slate-700">“{s.reason}”</span>}
            </span>
          </li>
        ))}
      </ol>
      <Link to={`/trace/context/${steps[0]?.context_id ?? contextId}`} className="mt-2 inline-block text-xs font-medium text-amber-900 hover:underline">
        See everything this caused →
      </Link>
    </div>
  );
}

function History({ events }: { events: BagEvent[] }) {
  const entries = useMemo(() => toEntries(events), [events]);
  const [why, setWhy] = useState<string | null>(null);
  const [showAlerts, setShowAlerts] = useState(true);
  const shown = entries.filter((e) => showAlerts || e.kind !== 'alert');
  let lastDay = '';
  return (
    <>
      <label className="mb-4 flex items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" className="accent-red-700" checked={showAlerts} onChange={(e) => setShowAlerts(e.target.checked)} />
        Show alerts that were sent about this bag
      </label>
      <ol className="space-y-1">
        {shown.map((e) => {
          const day = fmtDate(e.at);
          const header = day !== lastDay ? (lastDay = day) : null;
          return (
            <li key={e.key}>
              {header && <p className="mt-4 mb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase first:mt-0">{header}</p>}
              <div className={`rounded-lg border px-4 py-3 ${e.kind === 'alert' ? 'border-amber-200 bg-amber-50/40' : e.auto ? 'border-slate-200 bg-slate-50/60' : 'border-slate-200 bg-white'}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <p className="font-medium text-slate-900">{e.title}</p>
                  <span className="text-xs text-slate-500">{fmt(e.at).split(', ')[1]}</span>
                </div>
                {(e.status || e.move) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    {e.status && (
                      <span className="flex items-center gap-1.5">
                        {e.status[0] === '(created)' ? <span className="text-slate-500">New bag:</span> : <><StatusBadge status={e.status[0]} /> →</>}
                        <StatusBadge status={e.status[1]} />
                      </span>
                    )}
                    {e.move && <span className="text-slate-600">{e.move[0] === '(new)' ? `Placed in ${e.move[1]}` : `${e.move[0]} → ${e.move[1]}`}</span>}
                  </div>
                )}
                {e.note && <p className="mt-1 text-sm text-slate-700">{e.note}</p>}
                {e.reason && <p className="mt-1 text-sm text-slate-700">Reason: “{e.reason}”</p>}
                {e.kind !== 'alert' && (
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {e.auto
                      ? <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800">Automatic</span>
                      : <span>By {e.who} ({ROLE_TEXT[e.role] ?? e.role})</span>}
                    {e.override && <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-800">Admin override</span>}
                    {e.auto && e.contextId && (
                      <button className="font-medium text-red-700 hover:underline" onClick={() => setWhy(why === e.key ? null : e.key)}>
                        {why === e.key ? 'Hide' : 'Why did this happen?'}
                      </button>
                    )}
                  </p>
                )}
                {why === e.key && e.contextId && <WhyChain contextId={e.contextId} />}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

// ---------------------------------------------------------------- actions
type Act = 'hold' | 'recall' | 'move' | 'release' | 'discard';

function BagActions({ bag }: { bag: Bag }) {
  const { user } = useAuth();
  const [act, setAct] = useState<Act | null>(null);
  const [unitId, setUnitId] = useState('');
  const lookups = useApi<Lookups>(act === 'move' ? '/lookups' : null);
  const id = bag.component_id;
  const run = useAction((b: { act: Act; reason: string }) => {
    if (b.act === 'move') return api.post(`/lab/components/${id}/move`, { unitId: Number(unitId), reason: b.reason || undefined });
    return api.post(`/admin/components/${id}/${b.act}`, { reason: b.reason });
  }, 'Done. The history below now shows it.');
  const s = bag.status;

  const options: { act: Act; label: string; tone: 'primary' | 'secondary' | 'warning' | 'danger'; what: string }[] = [];
  if (user?.role === 'LAB_OFFICER') {
    if (['AVAILABLE', 'RESERVED'].includes(s)) options.push({ act: 'hold', label: 'Quarantine', tone: 'warning', what: 'Takes the bag out of use and sends it to the admin to decide. Use it if you doubt an earlier clearance.' });
    if (s === 'ISSUED') options.push({ act: 'recall', label: 'Recall from the ward', tone: 'danger', what: 'The ward is told not to use the bag. It then waits for the admin.' });
    if (['QUARANTINED', 'AVAILABLE', 'RESERVED'].includes(s)) options.push({ act: 'move', label: 'Move to another fridge', tone: 'secondary', what: '' });
  }
  if (user?.role === 'ADMIN') {
    if (s === 'QUARANTINED') options.push({ act: 'release', label: 'Release to stock', tone: 'primary', what: 'The bag becomes available again.' });
    if (['QUARANTINED', 'RECALLED', 'AVAILABLE', 'RESERVED'].includes(s)) options.push({ act: 'discard', label: 'Discard', tone: 'danger', what: 'The bag is destroyed. This is final.' });
  }

  const none = user?.role === 'LAB_OFFICER'
    ? (s === 'QUARANTINED' || s === 'RECALLED' ? 'This bag is waiting for the admin, who decides whether it is discarded or released.' : 'No lab action is possible in this state.')
    : 'No action is possible in this state.';
  const chosen = options.find((o) => o.act === act);

  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">What you can do</h3>
      {options.length === 0 ? <p className="text-sm text-slate-600">{none}</p> : (
        <div className="flex flex-wrap gap-2">
          {options.map((o) => <Button key={o.act} variant={o.tone} onClick={() => { setUnitId(''); setAct(o.act); }}>{o.label}</Button>)}
        </div>
      )}
      {chosen && (act === 'hold' || act === 'recall') && <QuarantineDialog bag={bag} onClose={() => setAct(null)} />}
      {chosen && act !== 'hold' && act !== 'recall' && (
        <ReasonDialog open title={`${chosen.label}: ${bag.barcode}`} optional={act === 'move'} tone={chosen.tone === 'danger' ? 'danger' : chosen.tone === 'warning' ? 'warning' : 'primary'}
          confirmLabel={chosen.label} busy={run.isPending} description={chosen.what || undefined} onClose={() => setAct(null)}
          onConfirm={(reason) => (act === 'move' && !unitId ? undefined : run.mutateAsync({ act: act!, reason }).then(() => setAct(null)))}>
          {act === 'move' && (
            <Field label="Move to">
              <select className="input" value={unitId} onChange={(e) => setUnitId(e.target.value)} required>
                <option value="">Choose a fridge…</option>
                {lookups.data?.units.filter((u) => u.unit_code !== bag.unit_code).map((u) => (
                  <option key={u.unit_id} value={u.unit_id}>{u.unit_code} ({u.min_temp_c} to {u.max_temp_c} °C), {u.facility_name}</option>
                ))}
              </select>
            </Field>
          )}
        </ReasonDialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- page
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-slate-900">{children}</dd>
    </div>
  );
}

function BagView({ barcode }: { barcode: string }) {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'tree' ? 'tree' : 'history';
  const trace = useApi<{ bag: Bag; events: BagEvent[] }>(`/trace/bag/${encodeURIComponent(barcode)}`);
  const tree = useApi<{ nodes: never[]; edges: never[] }>(view === 'tree' ? `/trace/bag/${encodeURIComponent(barcode)}/lineage` : null);
  return (
    <QueryView q={trace}>{({ bag, events }) => {
      const where = bag.status === 'TRANSFUSED' ? `Given to ${bag.for_patient ?? 'a patient'}`
        : bag.status === 'ISSUED' ? `On the ward for ${bag.for_patient ?? 'a patient'}`
        : bag.status === 'RECALLED' ? 'On the ward, must be sent back to the lab'
        : ['DISCARDED', 'EXPIRED', 'PROCESSED'].includes(bag.status) ? 'No longer in stock'
        : bag.unit_code ? `Fridge ${bag.unit_code}, ${bag.facility_name}` : bag.facility_name;
      const origin = bag.donation_code ? <>Donation {bag.donation_code} by {bag.donor}</>
        : bag.made_from ? <>{bag.made_by === 'POOLED' ? 'Pooled from' : 'Split from'} {bag.made_from}</> : '-';
      return (
        <div className="space-y-6">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="mono text-2xl font-semibold">{bag.barcode}</h2>
                  <StatusBadge status={bag.status} />
                </div>
                <p className="mt-1 text-sm text-slate-600">{STATUS_HELP[bag.status]}</p>
              </div>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-100 pt-5 md:grid-cols-3 xl:grid-cols-6">
              <Fact label="Blood group">{bag.blood_group}</Fact>
              <Fact label="Component">{pretty(bag.type_code === 'RBC' ? 'RED_CELLS' : bag.type_code)}, {bag.volume_ml} ml</Fact>
              <Fact label="Where it is now">{where}</Fact>
              <Fact label="Came from">{origin}</Fact>
              <Fact label="Reserved for">{bag.for_patient && ['RESERVED', 'ISSUED', 'TRANSFUSED', 'RECALLED'].includes(bag.status) ? bag.for_patient : '-'}</Fact>
              <Fact label="Use by">{fmtDate(bag.expires_at)}</Fact>
            </dl>
            <div className="mt-5 border-t border-slate-100 pt-5"><Journey status={bag.status} events={events} /></div>
            <div className="mt-5 border-t border-slate-100 pt-5"><BagActions bag={bag} /></div>
          </Card>

          <Card padded={false} title={
            <Tabs value={view} onChange={(v) => setParams(v === 'tree' ? { view: 'tree' } : {}, { replace: true })}
              options={[{ value: 'history', label: 'History' }, { value: 'tree', label: 'Family tree' }]} />
          } subtitle={view === 'history' ? 'Oldest first. Grey entries were done automatically by the system.' : 'Where this bag came from and what was made from it. Double-click a bag to open it.'}>
            {view === 'history'
              ? <div className="p-5"><History events={events} /></div>
              : <QueryView q={tree}>{(t) => <Graph nodes={t.nodes} edges={t.edges} barcode={bag.barcode} />}</QueryView>}
          </Card>
        </div>
      );
    }}</QueryView>
  );
}

function AllBags() {
  const q = useApi<BagHit[]>('/trace/bags');
  return (
    <Card padded={false} title="Recent bags" subtitle="Or search by barcode above. Click a bag to open it.">
      <QueryView q={q}>{(rows) => (
        <ul className="divide-y divide-slate-100">
          {rows.map((b) => (
            <li key={b.component_id}>
              <Link to={`/trace/bag/${b.barcode}`} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                <span className="mono truncate font-medium text-red-700">{b.barcode}</span>
                <span className="text-sm text-slate-600">{b.type_code} <b className="text-slate-900">{b.blood_group}</b></span>
                <StatusBadge status={b.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}</QueryView>
    </Card>
  );
}

export function BagTimelinePage() {
  const { barcode } = useParams();
  const { user } = useAuth();
  const can = user?.role === 'ADMIN'
    ? ['see any bag’s full history', 'release a quarantined bag', 'discard a bag']
    : ['see any bag’s full history', 'quarantine a bag', 'recall a bag from a ward', 'move a bag'];
  return (
    <>
      <PageHeader title="Find a bag" subtitle="Everything about one bag: where it came from, where it is, and every change made to it." can={can}
        actions={<BagSearch autoFocus={!barcode} />} />
      {barcode ? <BagView barcode={barcode} /> : <AllBags />}
    </>
  );
}

