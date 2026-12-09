// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/BagFate.tsx
// One line per bag: what it is, and where it ended up. Click opens the bag.
import { Link } from 'react-router';
import type { Bag } from '../lib/types';
import { bagFate, COMPONENT } from '../lib/words';

const DOT = { good: 'bg-emerald-500', given: 'bg-slate-500', bad: 'bg-red-500', wait: 'bg-slate-300' };

export function BagFateList({ bags, failed }: { bags: Bag[]; failed?: boolean }) {
  if (bags.length === 0) return <p className="p-3.5 text-sm text-slate-400">No bags.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {bags.map((b) => {
        const f = bagFate(b);
        return (
          <li key={b.bag_id}>
            <Link to={`/bags/${b.bag_id}`} className="flex items-center gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-slate-50">
              <span className={`size-2 shrink-0 rounded-full ${DOT[f.tone]}`} />
              <span className="w-24 shrink-0 font-medium">{COMPONENT[b.component] ?? b.component}</span>
              <span className={`flex-1 ${f.tone === 'bad' ? 'font-medium text-red-700' : 'text-slate-700'}`}>
                {f.text}
                {failed && f.tone === 'given' && <span className="block text-xs font-medium text-red-700">Donation failed later: the doctor must be told</span>}
              </span>
              <span className="mono hidden text-xs text-slate-400 xl:inline">{b.barcode}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
