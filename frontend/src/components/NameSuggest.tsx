// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/NameSuggest.tsx
// Full-name box that suggests people already on record while the front desk
// types, with age, blood group and ID so the right person can be picked.
import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { UserCheck } from 'lucide-react';

export interface Suggestion { key: number; name: string; age: number | null; group: string | null; id: string; extra?: ReactNode }

export const ageOf = (dob?: string | null) => dob ? Math.floor((Date.now() - new Date(dob).getTime()) / 31_557_600_000) : null;

export function NameSuggest({ value, onChange, items, onPick }:
  { value: string; onChange: (v: string) => void; items: Suggestion[]; onPick: (key: number) => void }) {
  const [focus, setFocus] = useState(false);
  const q = value.trim().toLowerCase();
  const hits = q.length < 2 ? [] : items.filter((s) => s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q)).slice(0, 6);
  return (
    <div className="relative">
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} required autoComplete="off"
        onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)} placeholder="Type a name or ID" />
      <AnimatePresence>
        {focus && hits.length > 0 && (
          <motion.ul initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }}
            className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <li className="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">Already on record</li>
            {hits.map((s) => (
              <li key={s.key}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(s.key); setFocus(false); }}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-red-50">
                  <UserCheck className="size-4 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-900">{s.name}</span>
                    <span className="block text-xs text-slate-500">{s.age ?? '?'} yrs · <b className="text-red-700">{s.group ?? '?'}</b> · <span className="font-mono">{s.id}</span></span>
                  </span>
                  {s.extra}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The picked person, shown instead of an empty form */
export function Picked({ title, rows, status, children }: { title: string; rows: [string, ReactNode][]; status: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="mb-3 flex items-center gap-2 font-semibold"><UserCheck className="size-5 text-emerald-600" />{title}</div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {rows.map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium text-slate-800">{v}</dd></div>)}
        </dl>
      </div>
      {status}
      <div className="flex justify-end gap-2">{children}</div>
    </div>
  );
}
