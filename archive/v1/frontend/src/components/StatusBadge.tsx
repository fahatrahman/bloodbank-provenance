// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/StatusBadge.tsx
// Coloured pill for a state, so the same state always looks the same.
// Hovering shows what the state means.
import { STATUS_HELP } from '../lib/words';
const TONE: Record<string, string> = {
  // bags
  AVAILABLE: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  QUARANTINED: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  RESERVED: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  ISSUED: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  TRANSFUSED: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  RECALLED: 'bg-orange-50 text-orange-700 ring-orange-600/25',
  DISCARDED: 'bg-red-50 text-red-700 ring-red-600/20',
  EXPIRED: 'bg-red-50 text-red-700 ring-red-600/20',
  PROCESSED: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  // donations
  REGISTERED: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  COLLECTED: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  SEPARATED: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  CLEARED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  REJECTED: 'bg-red-50 text-red-700 ring-red-600/20',
  // requests
  REQUESTED: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  SAMPLE_COLLECTED: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  CROSSMATCHING: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  NO_MATCH: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  DELIVERED: 'bg-teal-50 text-teal-700 ring-teal-600/20',
  COMPLETED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  CANCELLED: 'bg-slate-100 text-slate-500 ring-slate-400/20',
  // tests, crossmatch, alerts, donors
  NEGATIVE: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  POSITIVE: 'bg-red-50 text-red-700 ring-red-600/20',
  PENDING: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  DONE: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  COMPATIBLE: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  INCOMPATIBLE: 'bg-red-50 text-red-700 ring-red-600/20',
  NOT_DONE: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  APPROVED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  ELIGIBLE: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  TEMP_DEFERRED: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  PERM_DEFERRED: 'bg-red-50 text-red-700 ring-red-600/20',
  CRITICAL: 'bg-red-600 text-white ring-red-700',
  HIGH: 'bg-red-50 text-red-700 ring-red-600/20',
  MEDIUM: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  LOW: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  WARNING: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  INFO: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  OPEN: 'bg-red-50 text-red-700 ring-red-600/20',
  ACKNOWLEDGED: 'bg-slate-100 text-slate-500 ring-slate-400/20',
  EMERGENCY: 'bg-red-600 text-white ring-red-700',
  URGENT: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  ROUTINE: 'bg-slate-100 text-slate-600 ring-slate-500/20',
};

export function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-slate-400">-</span>;
  return (
    <span title={STATUS_HELP[status]} className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${TONE[status] ?? 'bg-slate-100 text-slate-700 ring-slate-500/20'}`}>
      {status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
    </span>
  );
}
