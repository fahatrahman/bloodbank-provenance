// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/HistoryTable.tsx
// The history the database keeps, one line per decision:
//   Time | Decision | Donor (or Patient) | By
// Never edited: a changed decision is a new line.
import { Link } from 'react-router';
import { fmt } from '../lib/api';

export interface HistoryRow {
  at: string; decision: string; detail: string | null; person: string | null; person_id: number | null;
  by_name: string | null; reason: string | null; request_id: number | null; donation_id?: number | null;
}

const BAD = /^(Failed|Cancelled|Recalled|On hold|Discarded|Expired|Corrected to failed|Not refunded)/;
const GOOD = /^(Passed|Issued|Released|Returned|Completed|Corrected to passed|Paid|Refunded)/;
const tone = (d: string) => BAD.test(d) ? 'bg-red-600/10 text-red-700 [--dot:var(--color-red-600)]'
  : GOOD.test(d) ? 'bg-emerald-600/10 text-emerald-700 [--dot:var(--color-emerald-600)]'
  : 'bg-slate-500/10 text-slate-700 [--dot:var(--color-slate-400)]';

export function HistoryTable({ rows, person, showRequest }: { rows: HistoryRow[]; person: 'Donor' | 'Patient'; showRequest?: boolean }) {
  if (rows.length === 0) return <p className="px-5 py-10 text-center text-sm text-red-900/40">Nothing yet.</p>;
  const link = person === 'Donor' ? '/donors/' : '/patients/';
  return (
    <table className="w-full text-sm">
      <thead className="bg-red-100/60">
        <tr className="border-b border-red-200/70 text-left text-[11px] font-semibold tracking-wide text-red-900/60 uppercase">
          <th className="w-48 px-5 py-2.5">Time</th><th className="px-3 py-2.5">Decision</th>
          <th className="px-3 py-2.5">{person}</th><th className="px-5 py-2.5">By</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-red-100/80">
        {rows.map((r, i) => (
          <tr key={i} className="transition-colors odd:bg-white/70 hover:bg-red-100/40">
            <td className="px-5 py-3 whitespace-nowrap text-slate-500 tabular-nums">{fmt(r.at)}</td>
            <td className="px-3 py-3">
              <div className="flex flex-wrap items-center gap-2">
                {showRequest && r.request_id && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">#{r.request_id}</span>}
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone(r.decision)}`}>
                  <span className="size-1.5 rounded-full bg-[var(--dot)]" />{r.decision}
                </span>
                {r.detail && <span className="font-mono text-xs text-slate-500">{r.detail}</span>}
              </div>
              {r.reason && <div className="mt-1 text-xs text-slate-500 italic">“{r.reason}”</div>}
            </td>
            <td className="px-3 py-3 whitespace-nowrap">{r.person && r.person_id
              ? <Link to={link + r.person_id} className="font-medium text-slate-800 hover:text-red-700 hover:underline">{r.person}</Link> : <span className="text-slate-300">—</span>}</td>
            <td className="px-5 py-3 whitespace-nowrap text-slate-700">{r.by_name ?? 'system'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
