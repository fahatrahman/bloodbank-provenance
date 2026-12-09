// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/admin/AuditPage.tsx
// The audit trail, one list per kind of change. Every row folds open.
//   Actions        who did what, why - and everything it set off automatically
//   State changes  donations, bags and requests moving from state to state
//   Test changes   test results changed after they were entered
//   Row changes    the raw before / after of every record (hash-chained)
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import { fmt, useApi } from '../../lib/api';
import { ROLE_LABEL } from '../../lib/auth';
import type { Role } from '../../lib/types';
import { actionLabel, statusWord } from '../../lib/words';
import { Card, Empty, PageHeader, QueryView, Tabs } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';

type View = 'actions' | 'statuses' | 'tests' | 'rows';

export function AuditPage() {
  const [view, setView] = useState<View>('actions');
  const chain = useApi<{ ok: boolean; brokenAt: number | null; rows: number }>('/admin/audit/verify');
  return (
    <>
      <PageHeader icon={ScrollText} title="Audit trail" actions={chain.data && (
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${chain.data.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-600 text-white'}`}
          title="Each audit row stores a SHA-256 hash of the row before it; editing or deleting any row breaks the chain">
          {chain.data.ok ? `✓ Hash chain intact · ${chain.data.rows} rows` : `✗ Tampering found at audit row ${chain.data.brokenAt}`}
        </span>
      )} />
      <div className="mb-4">
        <Tabs value={view} onChange={setView} options={[
          { value: 'actions', label: 'Actions' }, { value: 'statuses', label: 'State changes' },
          { value: 'tests', label: 'Test changes' }, { value: 'rows', label: 'Row changes' },
        ]} />
      </div>
      {view === 'actions' && <Actions />}
      {view === 'statuses' && <Statuses />}
      {view === 'tests' && <TestChanges />}
      {view === 'rows' && <Rows />}
    </>
  );
}

const who = (w: string, role: string, auto?: string) => (
  <span>{auto === 'Y' ? <span className="text-slate-400">automatic · </span> : null}{w}
    <span className="text-slate-400"> · {role === 'SYSTEM' ? 'system' : ROLE_LABEL[role as Role] ?? role}</span></span>
);

/** a list whose rows fold open */
function Fold<T>({ rows, id, line, open: body }: { rows: T[]; id: (r: T) => number; line: (r: T) => React.ReactNode; open: (r: T) => React.ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  if (rows.length === 0) return <Empty>Nothing here.</Empty>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((r) => (
        <li key={id(r)}>
          <button onClick={() => setOpen(open === id(r) ? null : id(r))}
            className={`flex w-full min-w-0 items-center gap-4 px-5 py-2.5 text-left text-sm hover:bg-slate-50 ${open === id(r) ? 'bg-slate-50' : ''}`}>
            {line(r)}<span className="ml-auto shrink-0 text-slate-400">{open === id(r) ? '▴' : '▾'}</span>
          </button>
          {open === id(r) && <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-4">{body(r)}</div>}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- actions
interface Action { context_id: number; started_at: string; action_name: string; acting_role: string; reason: string | null; who: string; rows_changed: number; follow_ups: number }

function Actions() {
  const [role, setRole] = useState('');
  const [signins, setSignins] = useState(false);
  const q = useApi<Action[]>(`/admin/audit/actions?role=${role}&signins=${signins ? 1 : 0}`);
  return (
    <Card padded={false} actions={<>
      <select className="input w-40" value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="">Everyone</option><option value="FRONT_DESK">Front desk</option><option value="LAB_OFFICER">Lab</option><option value="ADMIN">Admin</option>
      </select>
      <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={signins} onChange={(e) => setSignins(e.target.checked)} /> sign-ins</label>
    </>} title="Who did what">
      <QueryView q={q}>{(rows) => (
        <Fold rows={rows} id={(r) => r.context_id}
          line={(r) => <>
            <span className="w-32 shrink-0 text-slate-500 tabular-nums">{fmt(r.started_at)}</span>
            <span className="w-44 shrink-0 font-medium text-slate-800">{actionLabel(r.action_name)}</span>
            <span className="min-w-0 truncate">{who(r.who, r.acting_role)}</span>
            <span className="hidden min-w-0 flex-1 truncate text-slate-600 italic xl:block">{r.reason ? `“${r.reason}”` : ''}</span>
            {r.follow_ups > 0 && <span className="ml-auto shrink-0 rounded-full bg-amber-50 px-2 text-xs font-medium text-amber-800">+{r.follow_ups} automatic</span>}
          </>}
          open={(r) => <ActionTree id={r.context_id} />} />
      )}</QueryView>
    </Card>
  );
}

interface Ctx {
  context_id: number; depth: number; action_name: string; acting_role: string; reason: string | null; is_automatic: string; who: string; started_at: string;
  statuses: { entity: string; label: string; from_status: string | null; to_status: string }[];
  tests: { donation_code: string; test_name: string; old_result: string | null; new_result: string }[];
  alerts: { alert_id: number; severity: string; message: string }[];
  rows: RowChange[];
}

function ActionTree({ id }: { id: number }) {
  const q = useApi<Ctx[]>(`/admin/audit/actions/${id}`);
  return (
    <QueryView q={q}>{(ctxs) => (
      <div className="space-y-3">
        {ctxs.map((c) => (
          <div key={c.context_id} style={{ marginLeft: c.depth * 24 }} className={c.depth ? 'border-l-2 border-amber-300 pl-3' : ''}>
            <div className="text-sm font-medium text-slate-800">
              {c.depth > 0 && <span className="mr-1 text-amber-700">↳ automatic:</span>}{actionLabel(c.action_name)}
              {c.reason && c.depth > 0 && <span className="ml-2 font-normal text-slate-500 italic">“{c.reason}”</span>}
            </div>
            <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
              {c.statuses.map((s, i) => (
                <li key={`s${i}`}><span className="mono">{s.label}</span>: {s.from_status ? statusWord(s.from_status) : 'new'} → <b>{statusWord(s.to_status)}</b></li>
              ))}
              {c.tests.map((t, i) => (
                <li key={`t${i}`}><span className="mono">{t.donation_code}</span> {t.test_name}: {t.old_result ? `${t.old_result.toLowerCase()} → ` : ''}<b>{t.new_result.toLowerCase()}</b></li>
              ))}
              {c.alerts.map((a) => <li key={a.alert_id}><StatusBadge status={a.severity} /> <span className="text-slate-600">{a.message}</span></li>)}
            </ul>
            {c.rows.length > 0 && <RowDiffs rows={c.rows} />}
          </div>
        ))}
      </div>
    )}</QueryView>
  );
}

// ---------------------------------------------------------------- state changes
interface StatusRow { history_id: number; changed_at: string; entity: string; label: string; from_status: string | null; to_status: string; who: string; acting_role: string; action_name: string; reason: string | null; is_automatic: string }

function Statuses() {
  const [entity, setEntity] = useState('');
  const [text, setText] = useState('');
  const q = useApi<StatusRow[]>(`/admin/audit/statuses?entity=${entity}&q=${encodeURIComponent(text.trim())}`);
  return (
    <Card padded={false} title="State changes" actions={<>
      <select className="input w-36" value={entity} onChange={(e) => setEntity(e.target.value)}>
        <option value="">All</option><option value="DONATION">Donations</option><option value="BAG">Bags</option><option value="REQUEST">Requests</option>
      </select>
      <input className="input w-56" placeholder="Search e.g. DN1003" value={text} onChange={(e) => setText(e.target.value)} />
    </>}>
      <QueryView q={q}>{(rows) => (
        <Fold rows={rows} id={(r) => r.history_id}
          line={(r) => <>
            <span className="w-32 shrink-0 text-slate-500 tabular-nums">{fmt(r.changed_at)}</span>
            <span className="mono w-40 shrink-0 truncate">{r.label}</span>
            <span className="flex shrink-0 items-center gap-1.5">{r.from_status ? <StatusBadge status={r.from_status} /> : <span className="text-xs text-slate-400">new</span>} → <StatusBadge status={r.to_status} /></span>
            <span className="min-w-0 truncate">{who(r.who, r.acting_role, r.is_automatic)}</span>
          </>}
          open={(r) => (
            <dl className="grid gap-2 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-slate-500">Action</dt><dd>{actionLabel(r.action_name)}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Reason</dt><dd className="italic">{r.reason ? `“${r.reason}”` : '-'}</dd></div>
            </dl>
          )} />
      )}</QueryView>
    </Card>
  );
}

// ---------------------------------------------------------------- test changes
interface TestRow { test_audit_id: number; changed_at: string; donation_code: string; donor_name: string; test_name: string; old_result: string | null; new_result: string; kind: string; who: string; reason: string | null }

function TestChanges() {
  const [all, setAll] = useState(false);
  const q = useApi<TestRow[]>(`/admin/audit/tests${all ? '?all=1' : ''}`);
  return (
    <Card padded={false} title={all ? 'Every test result' : 'Results changed after they were entered'}
      actions={<label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> include first entries</label>}>
      <QueryView q={q}>{(rows) => (
        <Fold rows={rows} id={(r) => r.test_audit_id}
          line={(r) => <>
            <span className="w-32 shrink-0 text-slate-500 tabular-nums">{fmt(r.changed_at)}</span>
            <span className="mono w-16 shrink-0">{r.donation_code}</span>
            <span className="w-24 shrink-0 font-medium">{r.test_name}</span>
            <span className="flex shrink-0 items-center gap-1.5">{r.old_result ? <><StatusBadge status={r.old_result} /> →</> : null} <StatusBadge status={r.new_result} /></span>
            <span className="min-w-0 truncate">{r.who}</span>
          </>}
          open={(r) => (
            <dl className="grid gap-2 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-slate-500">Donor</dt><dd>{r.donor_name}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Reason</dt><dd className="italic">{r.reason ? `“${r.reason}”` : '-'}</dd></div>
            </dl>
          )} />
      )}</QueryView>
    </Card>
  );
}

// ---------------------------------------------------------------- raw rows
interface RowChange { audit_id: number; changed_at?: string; table_name: string; row_pk: string; operation: string; old_data: string | null; new_data: string | null; who?: string; acting_role?: string; action_name?: string; is_automatic?: string }
const TABLES = ['DONORS', 'PATIENTS', 'DONATIONS', 'BLOOD_BAGS', 'BLOOD_REQUESTS', 'CROSSMATCHES', 'TRANSFUSIONS', 'STORAGE_UNITS', 'STAFF'];

function Rows() {
  const [table, setTable] = useState('');
  const q = useApi<RowChange[]>(`/admin/audit/rows?table=${table}`);
  return (
    <Card padded={false} title="Row changes" actions={
      <select className="input w-44" value={table} onChange={(e) => setTable(e.target.value)}>
        <option value="">All tables</option>{TABLES.map((t) => <option key={t} value={t}>{t.toLowerCase()}</option>)}
      </select>}>
      <QueryView q={q}>{(rows) => (
        <Fold rows={rows} id={(r) => r.audit_id}
          line={(r) => <>
            <span className="w-32 shrink-0 text-slate-500 tabular-nums">{fmt(r.changed_at)}</span>
            <span className="mono w-36 shrink-0">{r.table_name.toLowerCase()} #{r.row_pk}</span>
            <span className="w-16 shrink-0 text-xs font-semibold text-slate-500">{r.operation}</span>
            <span className="w-44 shrink-0 truncate">{actionLabel(r.action_name ?? '')}</span>
            <span className="min-w-0 truncate">{who(r.who ?? '', r.acting_role ?? '', r.is_automatic)}</span>
          </>}
          open={(r) => <Diff r={r} />} />
      )}</QueryView>
    </Card>
  );
}

function RowDiffs({ rows }: { rows: RowChange[] }) {
  const [show, setShow] = useState(false);
  return (
    <div className="mt-1">
      <button onClick={() => setShow(!show)} className="text-xs font-medium text-slate-500 hover:text-slate-800">
        {show ? '▴ hide' : '▾ show'} {rows.length} row change(s)
      </button>
      {show && <div className="mt-2 space-y-2">{rows.map((r) => (
        <div key={r.audit_id}><div className="mono mb-1 text-xs text-slate-500">{r.operation} {r.table_name.toLowerCase()} #{r.row_pk}</div><Diff r={r} /></div>
      ))}</div>}
    </div>
  );
}

/** only the columns that changed (all of them for an insert) */
function Diff({ r }: { r: RowChange }) {
  const before = r.old_data ? JSON.parse(r.old_data) as Record<string, unknown> : {};
  const after = r.new_data ? JSON.parse(r.new_data) as Record<string, unknown> : {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((k) => r.operation !== 'UPDATE' || JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  const show = (v: unknown) => (v === null || v === undefined ? <span className="text-slate-300">empty</span> : String(v));
  return (
    <table className="text-sm">
      <tbody>
        {keys.map((k) => (
          <tr key={k}>
            <td className="mono pr-4 align-top text-xs text-slate-500">{k.toLowerCase()}</td>
            {r.operation !== 'INSERT' && <td className="pr-3 align-top text-red-700 line-through decoration-red-300">{show(before[k])}</td>}
            {r.operation !== 'DELETE' && <td className="align-top text-emerald-700">{show(after[k])}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
