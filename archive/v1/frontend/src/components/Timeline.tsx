// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/Timeline.tsx
// A bag's life, oldest first. Each status change can be asked "why?": the
// answer is the chain of change contexts from this change up to the human
// action that started it (for example a positive test -> withdraw -> this bag).
import { useState } from 'react';
import { fmt, useApi } from '../lib/api';
import type { BagEvent, ContextStep } from '../lib/types';
import { StatusBadge } from './StatusBadge';
import { Loading } from './ui';

const DOT: Record<string, string> = {
  STATUS: 'bg-red-600', LOCATION: 'bg-sky-500', CROSSMATCH: 'bg-indigo-500', DECISION: 'bg-violet-500', ALERT: 'bg-amber-500',
};

function WhyChain({ contextId }: { contextId: number }) {
  const q = useApi<ContextStep[]>(`/trace/context/${contextId}/chain`);
  if (q.isLoading) return <Loading />;
  if (q.error) return <p className="text-sm text-red-700">{q.error.message}</p>;
  const steps = [...(q.data ?? [])].reverse();
  return (
    <ol className="mt-2 space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm">
      <li className="text-xs font-semibold text-amber-900">Why this happened (cause first)</li>
      {steps.map((s, i) => (
        <li key={s.context_id} className="flex gap-2">
          <span className="mono w-14 shrink-0 text-amber-700">#{s.context_id}</span>
          <span>
            {i > 0 && <span className="text-amber-700">→ </span>}
            <span className="font-medium">{s.action_name.replace(/_/g, ' ').toLowerCase()}</span>
            <span className="text-slate-500"> by {s.who} ({s.acting_role}) at {fmt(s.started_at, true)}</span>
            {s.reason && <span className="block text-slate-700">“{s.reason}”</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function Timeline({ events }: { events: BagEvent[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ol className="relative ml-2 border-l border-slate-200">
      {events.map((e, i) => {
        const [from, to] = e.event === 'STATUS' ? e.detail.split(' -> ') : [];
        return (
          <li key={i} className="relative mb-5 ml-5">
            <span className={`absolute -left-[27px] top-1.5 size-3 rounded-full ring-4 ring-white ${DOT[e.event] ?? 'bg-slate-400'}`} />
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="mono">{fmt(e.at, true)}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">{e.event.toLowerCase()}</span>
              {e.is_cascade === 'Y' && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800">automatic</span>}
              {e.is_override === 'Y' && <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-800">admin override</span>}
            </div>
            <div className="mt-1 text-sm">
              {e.event === 'STATUS'
                ? <span className="inline-flex items-center gap-1.5">{from === '(created)' ? <span className="text-slate-400">created</span> : <StatusBadge status={from} />} → <StatusBadge status={to} /></span>
                : <span className="text-slate-800">{e.detail}</span>}
              <span className="text-slate-500"> · {e.who}{e.role && e.role !== 'SYSTEM' ? ` (${e.role.replace('_', ' ').toLowerCase()})` : ''}</span>
            </div>
            {e.reason && <p className="mt-0.5 text-sm text-slate-600">“{e.reason}”</p>}
            {e.context_id && e.event !== 'ALERT' && (
              <button className="mt-1 text-xs font-medium text-red-700 hover:underline" onClick={() => setOpen(open === i ? null : i)}>
                {open === i ? 'Hide why' : 'Why?'}
              </button>
            )}
            {open === i && e.context_id && <WhyChain contextId={e.context_id} />}
          </li>
        );
      })}
    </ol>
  );
}
