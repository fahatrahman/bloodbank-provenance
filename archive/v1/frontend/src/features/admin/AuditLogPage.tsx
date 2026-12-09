// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/admin/AuditLogPage.tsx
// The audit trail, read the way people think about it:
//   left  - one line per ACTION somebody (or the system) took, by day
//   right - that action in full: who, why, what set it off, every record it
//           changed with BEFORE and AFTER side by side, and every automatic
//           follow-up the database ran because of it.
// The data comes from CHANGE_CONTEXT (who/why) and AUDIT_LOG (row snapshots
// written by the generic audit triggers), so no change can skip it.
import { useState } from 'react';
import { Link } from 'react-router';
import { fmt, fmtDate, useApi } from '../../lib/api';
import type { ActionDetail, ActionRow } from '../../lib/types';
import { actionText, pretty, ROLE_TEXT, TABLE_TEXT } from '../../lib/words';
import { Button, Card, Empty, Field, Loading, PageHeader, QueryView, Tabs } from '../../components/ui';
import { ChangeList, type ChangeKind } from '../../components/ChangeList';

const KINDS: { value: ChangeKind | 'actions'; label: string }[] = [
  { value: 'tests', label: 'Test results' }, { value: 'bags', label: 'Bag states' }, { value: 'moves', label: 'Bag moves' },
  { value: 'donations', label: 'Donations' }, { value: 'requests', label: 'Requests' }, { value: 'donors', label: 'Donors' },
  { value: 'records', label: 'Admin edits' }, { value: 'actions', label: 'By action (full detail)' },
];

const TABLES = ['DONORS', 'DONATIONS', 'LAB_TESTS', 'BLOOD_COMPONENTS', 'COMPONENT_LINEAGE', 'PATIENTS', 'TRANSFUSION_REQUESTS',
  'CROSSMATCHES', 'TRANSFUSIONS', 'ADVERSE_REACTIONS', 'STAFF', 'STORAGE_UNITS', 'FACILITIES', 'STATUS_TRANSITIONS'];
const ROLE_TONE: Record<string, string> = {
  FRONT_DESK: 'bg-sky-50 text-sky-700', LAB_OFFICER: 'bg-violet-50 text-violet-700',
  ADMIN: 'bg-red-50 text-red-700', SYSTEM: 'bg-amber-50 text-amber-800',
};

type Row = Record<string, unknown>;
const parse = (s: string | null): Row => (s ? JSON.parse(s) as Row : {});
const show = (v: unknown) => (v === null || v === undefined || v === ''
  ? <span className="text-slate-300">empty</span>
  : typeof v === 'string' && /^[A-Z][A-Z_]+$/.test(v) ? pretty(v) : String(v).replace(/T00:00:00$/, ''));

/** Before / after of one row. Only the changed fields unless `all`. */
export function Diff({ oldData, newData, all = true }: { oldData: string | null; newData: string | null; all?: boolean }) {
  const o = parse(oldData);
  const n = parse(newData);
  const keys = Array.from(new Set([...Object.keys(o), ...Object.keys(n)]));
  if (!oldData || !newData) {
    const only = oldData ? o : n;
    return (
      <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1 p-3 text-xs">
        {keys.map((k) => <div key={k} className="contents"><dt className="text-slate-500">{pretty(k)}</dt><dd className="mono text-slate-800">{show(only[k])}</dd></div>)}
      </dl>
    );
  }
  const changed = (k: string) => JSON.stringify(o[k]) !== JSON.stringify(n[k]);
  const rows = all ? keys : keys.filter(changed);
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-slate-500">
          <th className="w-1/4 px-3 py-1.5 font-medium">Field</th>
          <th className="px-3 py-1.5 font-medium">Before</th>
          <th className="px-3 py-1.5 font-medium">After</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((k) => {
          const c = changed(k);
          return (
            <tr key={k} className={c ? 'bg-amber-50/60' : ''}>
              <td className="px-3 py-1.5 font-medium text-slate-600">{pretty(k)}</td>
              <td className={`mono px-3 py-1.5 ${c ? 'text-red-700 line-through decoration-red-300' : 'text-slate-500'}`}>{show(o[k])}</td>
              <td className={`mono px-3 py-1.5 ${c ? 'font-semibold text-emerald-700' : 'text-slate-500'}`}>{show(n[k])}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** A readable name for a changed record: its barcode, code or name if it has one */
function recordName(table: string, rowPk: string, data: Row) {
  const name = data.BARCODE ?? data.DONATION_CODE ?? data.FULL_NAME ?? data.HOSPITAL_NO ?? data.UNIT_CODE;
  return <>{TABLE_TEXT[table] ?? pretty(table)} <span className="mono font-semibold">{name ? String(name) : `#${rowPk}`}</span></>;
}

function Who({ role, who }: { role: string; who: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${ROLE_TONE[role] ?? 'bg-slate-100 text-slate-600'}`}>{role === 'SYSTEM' ? 'Automatic' : ROLE_TEXT[role] ?? role}</span>
      {role !== 'SYSTEM' && <span className="text-slate-700">{who}</span>}
    </span>
  );
}

function ChangeCard({ c }: { c: ActionDetail['changes'][number] }) {
  const [all, setAll] = useState(false);
  const data = { ...parse(c.old_data), ...parse(c.new_data) };
  const verb = c.operation === 'INSERT' ? 'added' : c.operation === 'DELETE' ? 'deleted' : 'changed';
  const tone = c.operation === 'INSERT' ? 'text-emerald-700' : c.operation === 'DELETE' ? 'text-red-700' : 'text-amber-700';
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-3 py-2 text-sm">
        <span>{recordName(c.table_name, c.row_pk, data)}</span>
        <span className={`text-xs font-semibold ${tone}`}>{verb}</span>
        <span className="ml-auto flex items-center gap-3 text-xs">
          {c.operation === 'UPDATE' && <button className="text-slate-500 hover:text-slate-800" onClick={() => setAll(!all)}>{all ? 'Only what changed' : 'Show every field'}</button>}
          <Link className="font-medium text-red-700 hover:underline" to={`/trace/people?tab=record&table=${c.table_name}&row=${encodeURIComponent(c.row_pk)}`}>Full history of this record →</Link>
        </span>
      </div>
      {c.operation === 'INSERT' && <p className="px-3 pt-2 text-xs text-slate-500">New record with these values:</p>}
      {c.operation === 'DELETE' && <p className="px-3 pt-2 text-xs text-slate-500">Deleted. Its last values are kept here:</p>}
      <Diff oldData={c.old_data} newData={c.new_data} all={all} />
    </div>
  );
}

function ActionPanel({ id }: { id: number }) {
  const q = useApi<ActionDetail>(`/admin/actions/${id}`);
  if (q.isLoading) return <Card><Loading /></Card>;
  return (
    <QueryView q={q}>{({ steps, changes, cause }) => {
      const [main, ...follow] = steps;
      if (!main) return <Card><Empty>Not found.</Empty></Card>;
      const changesOf = (ctx: number) => changes.filter((c) => c.context_id === ctx);
      return (
        <div className="space-y-5">
          <Card>
            <div className="text-xs text-slate-500">{fmt(main.started_at, true)} · action #{main.context_id}</div>
            <h2 className="mt-1 text-lg font-semibold">{actionText(main.action_name)}</h2>
            <div className="mt-2 text-sm"><Who role={main.acting_role} who={main.who} /></div>
            <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Why</span>
              <p className="text-slate-800">{main.reason ?? <span className="text-slate-400">No reason was needed for this action.</span>}</p>
            </div>
            {cause.length > 0 && (
              <div className="mt-3 text-sm text-slate-600">
                Set off by: {cause.map((c, i) => <span key={c.context_id}>{i > 0 && ' ← '}<b>{actionText(c.action_name)}</b> ({c.acting_role === 'SYSTEM' ? 'automatic' : c.who})</span>)}
              </div>
            )}
            <p className="mt-3 text-xs text-slate-400">Database user {main.db_user}{main.client_identifier && <>, signed in as {main.client_identifier}</>}</p>
          </Card>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-700">Records this action changed</h3>
            {changesOf(main.context_id).length === 0
              ? <p className="text-sm text-slate-500">None directly{follow.length > 0 ? '; see the automatic follow-ups below.' : '.'}</p>
              : <div className="space-y-3">{changesOf(main.context_id).map((c) => <ChangeCard key={c.audit_id} c={c} />)}</div>}
          </section>

          {follow.length > 0 && (
            <section>
              <h3 className="mb-1 text-sm font-semibold text-slate-700">What the database did next, automatically</h3>
              <p className="mb-3 text-xs text-slate-500">Rules in the database run these by themselves; each is recorded as caused by the step above it.</p>
              <ol className="space-y-4 border-l-2 border-amber-200 pl-4">
                {follow.map((s) => (
                  <li key={s.context_id} style={{ marginLeft: `${(s.depth - 2) * 16}px` }}>
                    <div className="text-sm"><b>{actionText(s.action_name)}</b> <span className="text-xs text-slate-500">· {fmt(s.started_at, true)}</span></div>
                    {s.reason && <p className="text-xs text-slate-600">{s.reason}</p>}
                    <div className="mt-2 space-y-2">
                      {changesOf(s.context_id).map((c) => <ChangeCard key={c.audit_id} c={c} />)}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      );
    }}</QueryView>
  );
}

export function AuditLogPage() {
  const [kind, setKind] = useState<ChangeKind | 'actions'>('tests');
  return (
    <>
      <PageHeader title="Audit trail" can={[]}
        subtitle="Each kind of change has its own audit table. One line per change; click a line to see when, who and why." />
      <div className="mb-5 overflow-x-auto"><Tabs value={kind} onChange={setKind} options={KINDS} /></div>
      {kind === 'actions' ? <ActionsView /> : <Card padded={false}><ChangeList key={kind} kind={kind} limit={200} /></Card>}
    </>
  );
}

function ActionsView() {
  const empty = { role: '', who: '', table: '', row: '' };
  const [f, setF] = useState(empty);
  const [applied, setApplied] = useState(empty);
  const [picked, setPicked] = useState<number | null>(null);
  const params = new URLSearchParams(Object.entries(applied).filter(([, v]) => v)).toString();
  const q = useApi<ActionRow[]>(`/admin/actions?${params}`);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const rows = q.data ?? [];
  const current = picked ?? rows[0]?.context_id ?? null;
  const days = rows.reduce<{ day: string; items: ActionRow[] }[]>((acc, r) => {
    const day = fmtDate(r.started_at);
    if (acc.at(-1)?.day === day) acc.at(-1)!.items.push(r); else acc.push({ day, items: [r] });
    return acc;
  }, []);
  return (
    <>
      <Card className="mb-5">
        <form className="grid grid-cols-2 items-end gap-3 lg:grid-cols-5" onSubmit={(e) => { e.preventDefault(); setPicked(null); setApplied(f); }}>
          <Field label="Done by">
            <select className="input" value={f.role} onChange={set('role')}>
              <option value="">Anyone</option>
              {['FRONT_DESK', 'LAB_OFFICER', 'ADMIN', 'SYSTEM'].map((r) => <option key={r} value={r}>{r === 'SYSTEM' ? 'Automatic jobs' : pretty(r)}</option>)}
            </select>
          </Field>
          <Field label="Name"><input className="input" value={f.who} onChange={set('who')} placeholder="Part of a name" /></Field>
          <Field label="Touched this kind of record">
            <select className="input" value={f.table} onChange={set('table')}>
              <option value="">Any</option>{TABLES.map((t) => <option key={t} value={t}>{TABLE_TEXT[t] ?? t}</option>)}
            </select>
          </Field>
          <Field label="Record number"><input className="input" value={f.row} onChange={set('row')} inputMode="numeric" disabled={!f.table} placeholder={f.table ? '' : 'Pick a kind first'} /></Field>
          <div className="flex gap-2">
            <Button type="submit" variant="primary">Show</Button>
            <Button type="button" onClick={() => { setF(empty); setApplied(empty); setPicked(null); }}>Clear</Button>
          </div>
        </form>
      </Card>
      <div className="grid items-start gap-5 lg:grid-cols-[22rem_1fr]">
        <Card padded={false} className="lg:sticky lg:top-4">
          <QueryView q={q}>{() => rows.length === 0 ? <Empty>No actions match.</Empty> : (
            <div className="max-h-[calc(100vh-14rem)] overflow-y-auto">
              {days.map((d) => (
                <div key={d.day}>
                  <div className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-500">{d.day}</div>
                  <ul>
                    {d.items.map((r) => (
                      <li key={r.context_id}>
                        <button onClick={() => setPicked(r.context_id)}
                          className={`block w-full border-l-4 px-4 py-2.5 text-left ${current === r.context_id ? 'border-red-600 bg-red-50/50' : 'border-transparent hover:bg-slate-50'}`}>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-sm font-medium text-slate-900">{actionText(r.action_name)}</span>
                            <span className="shrink-0 text-xs text-slate-400">{fmt(r.started_at).slice(-5)}</span>
                          </div>
                          <div className="mt-0.5 text-xs"><Who role={r.acting_role} who={r.who} /></div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {r.rows_changed} record{r.rows_changed === 1 ? '' : 's'}
                            {r.follow_ups > 0 && <span className="ml-1.5 rounded bg-amber-100 px-1 text-amber-800">+{r.follow_ups} automatic</span>}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}</QueryView>
        </Card>
        <div>{current ? <ActionPanel id={current} /> : <Card><Empty>Pick an action on the left.</Empty></Card>}</div>
      </div>
    </>
  );
}
