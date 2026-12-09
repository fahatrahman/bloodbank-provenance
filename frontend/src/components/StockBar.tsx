// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/StockBar.tsx
// Stock at the top of every page: one tile per blood group.
//   big number = usable bags; three bars = red cells / plasma / platelets
//   colour = level (empty red with a moving border, low amber, ok green)
// Numbers count up and down as stock changes (Motion Primitives).
// The whole panel is red; the group tiles keep their own colours on it.
// compact (a record's own page): one slim row of group counts; it opens into the full tiles.
import { useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, Droplet } from 'lucide-react';
import { GROUPS, SHORT, useStock } from '../lib/stock';
import { AnimatedNumber } from '@/components/motion/animated-number';
import { BorderTrail } from '@/components/motion/border-trail';
import { AnimatedGroup } from '@/components/motion/animated-group';
import { cn } from '@/lib/utils';

const KINDS = [
  { key: 'RBC', bar: 'bg-red-500' },
  { key: 'PLASMA', bar: 'bg-amber-400' },
  { key: 'PLATELETS', bar: 'bg-sky-500' },
];
const LOW = 3;   // fewer bags than this in a group: low stock

const LEVEL = {
  empty: { tile: 'bg-gradient-to-br from-red-50 to-white ring-red-200', group: 'text-red-600', badge: 'bg-red-600 text-white', word: 'Empty' },
  low: { tile: 'bg-gradient-to-br from-amber-50 to-white ring-amber-200', group: 'text-amber-700', badge: 'bg-amber-500 text-white', word: 'Low' },
  ok: { tile: 'bg-gradient-to-br from-emerald-50 to-white ring-slate-200', group: 'text-slate-900', badge: 'bg-emerald-600/10 text-emerald-700', word: 'OK' },
};

export function StockBar({ compact = false }: { compact?: boolean }) {
  const { ready, count } = useStock();
  const [open, setOpen] = useState(false);
  if (!ready) return null;
  const totals = GROUPS.map((g) => KINDS.reduce((s, k) => s + count(g, k.key), 0));
  const all = totals.reduce((a, b) => a + b, 0);
  if (compact && !open) {
    return (
      <button onClick={() => setOpen(true)} title="Show the stock in full"
        className="mb-5 flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-white px-4 py-2 text-left shadow-sm ring-1 ring-slate-200 transition hover:ring-red-200">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <span className="flex size-5 items-center justify-center rounded-md bg-red-600 text-white"><Droplet className="size-3 fill-white" /></span>
          Stock <span className="rounded-full bg-slate-900 px-2 text-xs text-white tabular-nums">{all}</span>
        </span>
        {GROUPS.map((g, i) => (
          <span key={g} className={cn('flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs ring-1',
            totals[i] === 0 ? 'bg-red-50 text-red-600 ring-red-200' : totals[i] < LOW ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'bg-slate-50 text-slate-700 ring-slate-200')}>
            <b>{g}</b><span className="tabular-nums">{totals[i]}</span>
          </span>
        ))}
        <ChevronDown className="ml-auto size-4 text-slate-400" />
      </button>
    );
  }
  const max = Math.max(1, ...GROUPS.flatMap((g) => KINDS.map((k) => count(g, k.key))));
  return (
    <section className="relative mb-8 overflow-hidden rounded-2xl bg-gradient-to-br from-red-700 via-red-600 to-rose-600 shadow-lg shadow-red-900/20">
      <div className="pointer-events-none absolute -top-20 -right-16 size-64 rounded-full bg-white/10 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-24 left-1/3 size-72 rounded-full bg-rose-400/20 blur-3xl" />
      <header className="relative flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-3 text-white sm:px-5">
        <h2 className="flex items-center gap-2 font-semibold text-white">
          <span className="flex size-7 items-center justify-center rounded-lg bg-white/15 text-white ring-1 ring-white/30"><Droplet className="size-4 fill-white" /></span>
          Blood stock
          <span className="ml-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-red-700"><AnimatedNumber value={all} /> bags</span>
        </h2>
        <div className="flex items-center gap-4 text-xs text-white/85">
          {KINDS.map((k) => <span key={k.key} className="flex items-center gap-1.5"><span className={cn('h-2 w-4 rounded-full ring-1 ring-white/70', k.bar)} />{SHORT[k.key]}</span>)}
        </div>
      </header>
      <AnimatedGroup preset="scale" className="relative grid grid-cols-4 gap-2 p-3 sm:gap-3 sm:p-4 xl:grid-cols-8">
        {GROUPS.map((g, i) => {
          const level = totals[i] === 0 ? 'empty' : totals[i] < LOW ? 'low' : 'ok';
          const L = LEVEL[level];
          return (
            <motion.div key={g} whileHover={{ y: -3, scale: 1.02 }} transition={{ type: 'spring', stiffness: 400, damping: 25 }}
              title={KINDS.map((k) => `${SHORT[k.key]}: ${count(g, k.key)}`).join(' · ')}
              className={cn('relative rounded-xl bg-white px-2 pt-2 pb-2 shadow-md sm:px-3 sm:pt-2.5 sm:pb-3 shadow-red-950/25 ring-1 transition-shadow hover:shadow-lg', L.tile)}>
              {level === 'empty' && <BorderTrail size={40} className="bg-gradient-to-l from-red-300 via-red-500 to-red-300" />}
              <div className="flex items-start justify-between gap-1">
                <span className={cn('text-base leading-none font-bold sm:text-xl', L.group)}>{g}</span>
                {/* phones: a coloured dot instead of the word */}
                <span className={cn('size-2 rounded-full sm:hidden', L.badge)} title={L.word} />
                <span className={cn('hidden rounded-full px-1.5 py-0.5 text-[10px] leading-none font-semibold sm:inline', L.badge)}>{L.word}</span>
              </div>
              <AnimatedNumber value={totals[i]} className={cn('mt-1.5 block text-2xl leading-none font-bold sm:text-3xl', level === 'empty' ? 'text-red-300' : 'text-slate-900')} />
              <div className="mt-2.5 hidden space-y-1 sm:block">
                {KINDS.map((k) => {
                  const n = count(g, k.key);
                  return (
                    <div key={k.key} className="flex items-center gap-1.5 text-[10px] text-slate-500">
                      <span className="w-6">{SHORT[k.key]}</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/70">
                        <motion.span className={cn('block h-full rounded-full', k.bar)} initial={{ width: 0 }}
                          animate={{ width: `${(n / max) * 100}%` }} transition={{ duration: 0.8, ease: 'easeOut' }} />
                      </span>
                      <b className={cn('w-3 text-right tabular-nums', n ? 'text-slate-800' : 'text-slate-300')}>{n}</b>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          );
        })}
      </AnimatedGroup>
    </section>
  );
}
