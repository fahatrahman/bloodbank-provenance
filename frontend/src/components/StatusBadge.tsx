// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/StatusBadge.tsx
// Soft pill with a dot (Watermelon UI badge style) for a state, so the same
// state always looks the same.
// Hovering shows what the state means.
import { STATUS_HELP, statusWord } from '../lib/words';

const GREEN = 'bg-emerald-600/10 text-emerald-700 [--dot:var(--color-emerald-600)]';
const RED = 'bg-red-600/10 text-red-700 [--dot:var(--color-red-600)]';
const AMBER = 'bg-amber-500/15 text-amber-800 [--dot:var(--color-amber-500)]';
const BLUE = 'bg-sky-600/10 text-sky-700 [--dot:var(--color-sky-600)]';
const INDIGO = 'bg-indigo-600/10 text-indigo-700 [--dot:var(--color-indigo-600)]';
const GREY = 'bg-slate-500/10 text-slate-600 [--dot:var(--color-slate-400)]';

const TONE: Record<string, string> = {
  COLLECTED: GREY, TESTING: BLUE, PASSED: GREEN, FAILED: RED,
  IN_TESTING: GREY, IN_STOCK: GREEN, RESERVED: BLUE, ISSUED: INDIGO, TRANSFUSED: GREY,
  QUARANTINED: AMBER, RECALLED: 'bg-orange-500/15 text-orange-700 [--dot:var(--color-orange-500)]', DISCARDED: RED, EXPIRED: RED,
  REQUESTED: GREY, SAMPLE_COLLECTED: BLUE, CROSSMATCHING: INDIGO, CROSSMATCH_DONE: GREEN, NO_MATCH: AMBER,
  COMPLETED: GREEN, CANCELLED: 'bg-slate-500/10 text-slate-400 [--dot:var(--color-slate-300)]',
  ELIGIBLE: GREEN, DEFERRED: RED,
  NEGATIVE: GREEN, POSITIVE: RED, COMPATIBLE: GREEN, INCOMPATIBLE: RED,
  CRITICAL: 'bg-red-600 text-white [--dot:white]', WARNING: AMBER, INFO: BLUE,
  OPEN: RED, ACKNOWLEDGED: GREY, URGENT: AMBER, ROUTINE: GREY,
};

/** `label`: other words for this one place (e.g. "Partly issued · 1 of 2") */
export function StatusBadge({ status, label }: { status: string | null | undefined; label?: string }) {
  if (!status) return <span className="text-slate-400">-</span>;
  return (
    <span title={STATUS_HELP[status]} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[status] ?? GREY}`}>
      <span className="size-1.5 rounded-full bg-[var(--dot)]" aria-hidden="true" />
      {label ?? statusWord(status)}
    </span>
  );
}
