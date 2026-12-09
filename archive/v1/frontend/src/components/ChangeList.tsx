// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/ChangeList.tsx
// One audit table, shown as a plain list of changes: one line per change
// (what, before -> after, by whom). Clicking a line folds open the details:
// when exactly, why, and - for automatic changes - what set them off.
import { useState } from 'react';
import { Link } from 'react-router';
import { fmt, useApi } from '../lib/api';
import { actionText, pretty, ROLE_TEXT } from '../lib/words';
import { Empty, QueryView } from './ui';

export type ChangeKind = 'tests' | 'bags' | 'moves' | 'donations' | 'requests' | 'donors' | 'records';

interface Change {
  id: number; changed_at: string; subject: string; link: string | null; what: string;
  before_v: string | null; after_v: string | null; reason: string | null; is_override: 'Y' | 'N';
  who: string; acting_role: string; is_cascade: 'Y' | 'N'; context_id: number; action_name: string;
  cause_action: string | null; cause_reason: string | null;
}

const BAD = ['POSITIVE', 'DISCARDED', 'REJECTED', 'RECALLED', 'EXPIRED', 'PERM_DEFERRED', 'CANCELLED', 'DELETE'];
const word = (v: string | null) => (v === null ? 'new' : /^[A-Z][A-Z_]+( until .*)?$/.test(v) ? pretty(v.split(' until ')[0]) + (v.includes(' until ') ? ' until ' + v.split(' until ')[1] : '') : v);

/** for record edits: only the fields that changed */
function fieldChanges(before: string | null, after: string | null) {
  const o = before ? JSON.parse(before) as Record<string, unknown> : {};
  const n = after ? JSON.parse(after) as Record<string, unknown> : {};
  return Object.keys({ ...o, ...n }).filter((k) => JSON.stringify(o[k]) !== JSON.stringify(n[k]))
    .map((k) => ({ field: pretty(k), before: o[k] == null ? 'empty' : String(o[k]), after: n[k] == null ? 'empty' : String(n[k]) }));
}

function Line({ c, open, onToggle, kind }: { c: Change; open: boolean; onToggle: () => void; kind: ChangeKind }) {
  const auto = c.is_cascade === 'Y' || c.acting_role === 'SYSTEM';
  const record = kind === 'records';
  return (
    <li className={open ? 'bg-slate-50/70' : ''}>
      <button onClick={onToggle} aria-expanded={open}
        className="grid w-full grid-cols-[1rem_7.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-slate-50">
        <span className={`text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
        <span className="text-xs text-slate-500">{fmt(c.changed_at)}</span>
        <span className="min-w-0 truncate">
          <span className="font-medium text-slate-900">{c.subject}</span>
          {!record && <>
            <span className="mx-2 text-slate-400">{c.what !== 'State' && c.what !== 'Place' ? c.what : ''}</span>
            <span className="text-slate-500">{word(c.before_v)}</span>
            <span className="mx-1.5 text-slate-400">→</span>
            <span className={`font-semibold ${BAD.includes(c.after_v ?? '') ? 'text-red-700' : 'text-slate-900'}`}>{word(c.after_v)}</span>
          </>}
          {record && <span className="ml-2 text-slate-600">{c.what === 'DELETE' ? 'deleted' : 'corrected'}</span>}
        </span>
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${auto ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
          {auto ? 'Automatic' : c.who}
        </span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-slate-100 px-4 py-3 pl-12 text-sm">
          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5">
            <dt className="text-slate-500">When</dt><dd>{fmt(c.changed_at, true)}</dd>
            <dt className="text-slate-500">Done by</dt>
            <dd>{auto ? <>The database, automatically{c.who !== '(automatic)' && <>, after an action by {c.who}</>}</> : <>{c.who} ({ROLE_TEXT[c.acting_role] ?? c.acting_role})</>}
              {c.is_override === 'Y' && <span className="ml-2 rounded bg-red-100 px-1.5 text-xs font-semibold text-red-800">Forced by the admin</span>}</dd>
            <dt className="text-slate-500">Why</dt><dd>{c.reason ?? <span className="text-slate-400">No reason was needed</span>}</dd>
            {auto && c.cause_action && <><dt className="text-slate-500">Set off by</dt><dd>{actionText(c.cause_action)}{c.cause_reason && <span className="text-slate-500"> ({c.cause_reason})</span>}</dd></>}
          </dl>
          {record && (
            <table className="mt-1 w-full max-w-xl text-xs">
              <thead><tr className="text-left text-slate-500"><th className="py-1 font-medium">Field</th><th className="py-1 font-medium">Before</th><th className="py-1 font-medium">After</th></tr></thead>
              <tbody>{fieldChanges(c.before_v, c.after_v).map((f) => (
                <tr key={f.field}><td className="py-0.5 pr-3 text-slate-600">{f.field}</td><td className="mono py-0.5 pr-3 text-red-700 line-through">{f.before}</td><td className="mono py-0.5 font-semibold text-emerald-700">{f.after}</td></tr>
              ))}</tbody>
            </table>
          )}
          <div className="flex gap-4 text-xs font-medium">
            {c.link && <Link className="text-red-700 hover:underline" to={c.link}>Open it →</Link>}
            <Link className="text-red-700 hover:underline" to={`/trace/context/${c.context_id}`}>Everything this action changed →</Link>
          </div>
        </div>
      )}
    </li>
  );
}

export function ChangeList({ kind, limit = 100, search = true }: { kind: ChangeKind; limit?: number; search?: boolean }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const changes = useApi<Change[]>(`/trace/changes/${kind}?limit=${limit}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  return (
    <div>
      {search && (
        <div className="border-b border-slate-100 px-4 py-2.5">
          <input className="input max-w-xs py-1.5" placeholder="Search…" value={q} onChange={(e) => { setQ(e.target.value); setOpen(null); }} aria-label="Search changes" />
        </div>
      )}
      <QueryView q={changes}>{(rows) => rows.length === 0 ? <Empty>No changes.</Empty> : (
        <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto">
          {rows.map((c) => <Line key={c.id} c={c} kind={kind} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)} />)}
        </ul>
      )}</QueryView>
    </div>
  );
}

/** A folded section ("dropdown") holding one change list; nothing loads until it is opened */
export function ChangesSection({ title, hint, kinds }: { title: string; hint: string; kinds: { kind: ChangeKind; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(kinds[0].kind);
  return (
    <section className="mt-8 rounded-xl border border-slate-200 bg-white shadow-xs">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-5 py-3.5 text-left">
        <span className={`text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
        <span>
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block text-xs text-slate-500">{hint}</span>
        </span>
      </button>
      {open && (
        <div className="border-t border-slate-100">
          {kinds.length > 1 && (
            <div className="flex gap-1 px-4 pt-3">
              {kinds.map((k) => (
                <button key={k.kind} onClick={() => setKind(k.kind)}
                  className={`rounded-md px-3 py-1 text-sm ${kind === k.kind ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{k.label}</button>
              ))}
            </div>
          )}
          <ChangeList key={kind} kind={kind} />
        </div>
      )}
    </section>
  );
}
