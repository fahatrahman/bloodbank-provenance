// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/TestChips.tsx
// The six screening results in one compact row.
import type { Tests } from '../lib/types';
import { TEST_NAMES } from '../lib/words';

export function TestChips({ t }: { t: Tests }) {
  return (
    <div className="flex flex-wrap gap-1">
      {TEST_NAMES.map(({ key, label }) => {
        const v = t[key];
        const cls = v === 'POSITIVE' ? 'bg-red-600 text-white' : v === 'NEGATIVE' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400';
        return <span key={key} title={v ?? 'not done yet'} className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${cls}`}>{label}{v === 'POSITIVE' ? ' +' : v === 'NEGATIVE' ? ' −' : ''}</span>;
      })}
      <span title="Blood group found by the lab" className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${t.blood_group ? 'bg-sky-50 text-sky-700' : 'bg-slate-100 text-slate-400'}`}>
        Group {t.blood_group ?? '?'}
      </span>
    </div>
  );
}
