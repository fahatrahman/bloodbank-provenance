// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/BagTrack.tsx
// One bag's progress: Requested -> Sample -> Crossmatch -> Issued.
// Under every step: who did it and when (and the donor for the crossmatch).
import { Check, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { fmt } from '../lib/api';
import type { Track } from '../lib/visits';
import { cn } from '@/lib/utils';

/** `action`: a control for this bag only (e.g. the lab's Issue for a bag that passed) */
export function BagTrack({ t, label, action }: { t: Track; label: string; action?: ReactNode }) {
  const steps = [
    { name: 'Requested', info: t.requested && [t.requested.by, fmt(t.requested.at)] },
    { name: 'Sample', info: t.sample && [t.sample.by, fmt(t.sample.at)] },
    { name: 'Crossmatch', info: t.crossmatch && [`${t.crossmatch.donor}'s bag · by ${t.crossmatch.by}`, fmt(t.crossmatch.at)],
      waiting: t.failed.length ? `${t.failed.length} failed (${t.failed.map((f) => f.donor).join(', ')})` : undefined },
    { name: 'Issued', info: t.issued && [t.issued.by, fmt(t.issued.at)] },
  ];
  const at = steps.findIndex((s) => !s.info);   // first step not done (-1: all done)
  const cancelled = !!t.cancelled;
  return (
    <div className={cn('rounded-xl border bg-white px-4 py-3.5', cancelled ? 'border-slate-200 bg-slate-50' : at === -1 ? 'border-emerald-200' : 'border-slate-200')}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-slate-800">{label}</span>
        {cancelled ? <span className="rounded-full bg-slate-500/10 px-2.5 py-0.5 text-xs font-semibold text-slate-600">Cancelled</span>
          : at === -1 ? <span className="rounded-full bg-emerald-600/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">Issued</span>
          : <span className="flex items-center gap-2">
              <span className="rounded-full bg-red-600/10 px-2.5 py-0.5 text-xs font-semibold text-red-700">{at === 3 ? 'Ready to issue' : `At ${steps[at].name.toLowerCase()}`}</span>
              {at === 3 && action}
            </span>}
      </div>
      <ol className="grid grid-cols-4">
        {steps.map((s, i) => {
          const done = !!s.info, now = !cancelled && i === at;
          return (
            <li key={s.name} className="relative pr-3">
              {i < steps.length - 1 && (
                <span className="absolute top-3.5 left-8 right-1 h-0.5 rounded bg-slate-200">
                  <motion.span className="block h-full rounded bg-emerald-500" initial={{ width: 0 }}
                    animate={{ width: steps[i + 1].info ? '100%' : '0%' }} transition={{ duration: 0.6, delay: i * 0.15 }} />
                </span>
              )}
              <span className={cn('relative z-10 flex size-7 items-center justify-center rounded-full text-xs font-semibold',
                done ? 'bg-emerald-600 text-white' : now ? 'bg-red-600 text-white ring-4 ring-red-100' : cancelled ? 'bg-slate-200 text-slate-400' : 'bg-slate-100 text-slate-400')}>
                {done ? <Check className="size-3.5" /> : cancelled && i === Math.max(at, 0) ? <X className="size-3.5" /> : i + 1}
              </span>
              <div className={cn('mt-1.5 text-sm font-medium', done ? 'text-emerald-700' : now ? 'text-slate-900' : 'text-slate-400')}>{s.name}</div>
              {s.info ? (
                <div className="text-xs leading-snug text-slate-500"><div className="text-slate-700">{s.info[0] ?? 'system'}</div>{s.info[1]}</div>
              ) : cancelled && i === Math.max(at, 0) ? (
                <div className="text-xs leading-snug text-slate-500"><div className="text-slate-700">Cancelled · {t.cancelled!.by}</div>{t.cancelled!.reason}</div>
              ) : now ? (
                <div className="text-xs text-red-700">{s.waiting ?? 'Waiting'}</div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
