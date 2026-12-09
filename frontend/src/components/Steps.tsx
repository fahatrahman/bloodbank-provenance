// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/Steps.tsx
// The history of one donation / bag / request: each state, when, who, why.
// Automatic steps (done by the database after someone's action) are marked.
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import { fmt } from '../lib/api';
import type { Step } from '../lib/types';
import { STEP_WORDS, statusWord } from '../lib/words';

/** request id -> its patient, so "request 5" in a reason becomes the patient's name as a link */
export type RequestPatients = Record<number, { patient_id: number; patient_name: string }>;

function withPatients(text: string, who?: RequestPatients): ReactNode {
  if (!who) return text;
  // "Kept for Name (H-1001, request 5)" from the database, or a bare "request 5"
  const re = /(?:(?<=for )[^()]+ \([^,()]+, request (\d+)\))|(?:request (\d+))/gi;
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const p = who[Number(m[1] ?? m[2])];
    if (!p) continue;
    out.push(<Fragment key={m.index}>{text.slice(last, m.index)}</Fragment>);
    out.push(<Link key={`l${m.index}`} to={`/patients/${p.patient_id}`} className="font-medium not-italic text-red-700 hover:underline">{p.patient_name}</Link>);
    last = m.index! + m[0].length;
  }
  out.push(<Fragment key="end">{text.slice(last)}</Fragment>);
  return out;
}

export function Steps({ steps, patients }: { steps: Step[]; patients?: RequestPatients }) {
  if (steps.length === 0) return <p className="text-sm text-slate-400">No history yet.</p>;
  return (
    <ol className="relative space-y-3 border-l border-slate-200 pl-4">
      {steps.map((s, i) => (
        <li key={i} className="relative">
          <span className={`absolute top-1.5 -left-[21px] size-2.5 rounded-full ring-2 ring-white ${s.is_automatic === 'Y' ? 'bg-slate-300' : 'bg-red-600'}`} />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
            <span className="font-medium text-slate-900">{STEP_WORDS[s.to_status] ?? statusWord(s.to_status)}</span>
            <span className="text-xs text-slate-500">{fmt(s.changed_at)} · {s.is_automatic === 'Y' ? 'system' : s.who}</span>
          </div>
          {s.reason && <p className="mt-0.5 text-sm text-slate-600 italic">“{withPatients(s.reason, patients)}”</p>}
        </li>
      ))}
    </ol>
  );
}
