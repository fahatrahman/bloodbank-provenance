// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/admin/AdminDashboard.tsx
// Admin overview and the decisions only the admin may take: a quarantined
// or recalled bag is either discarded or released back into stock.
import { useState } from 'react';
import { Link } from 'react-router';
import { api, fmt, useAction, useApi } from '../../lib/api';
import type { Dashboard } from '../../lib/types';
import { StatusBadge } from '../../components/StatusBadge';
import { ReasonDialog } from '../../components/ReasonDialog';
import { BLOOD_GROUPS, Button, Card, Empty, PageHeader, QueryView } from '../../components/ui';

interface QuarantinedBag {
  component_id: number; barcode: string; type_code: string; blood_group: string; status: string; unit_code: string | null;
  expires_at: string; since: string; by_role: string; by_whom: string; reason: string | null;
}

export function StockGrid({ stock }: { stock: Dashboard['stock'] }) {
  const types = ['RBC', 'PLASMA', 'PLATELETS', 'CRYO'];
  const n = (t: string, g: string) => stock.find((s) => s.type_code === t && s.blood_group === g)?.bags ?? 0;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead><tr><th className="th" />{BLOOD_GROUPS.map((g) => <th key={g} className="th text-center">{g}</th>)}</tr></thead>
        <tbody>
          {types.map((t) => (
            <tr key={t} className="border-t border-slate-100">
              <td className="td font-medium">{t}</td>
              {BLOOD_GROUPS.map((g) => {
                const v = n(t, g);
                return <td key={g} className={`td text-center tabular-nums ${v === 0 ? 'text-slate-300' : v < 2 ? 'font-semibold text-amber-600' : 'font-semibold text-slate-800'}`}>{v}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminDashboard() {
  const queue = useApi<QuarantinedBag[]>('/admin/quarantine');
  const [open, setOpen] = useState<number | null>(null);
  const [decide, setDecide] = useState<{ bag: QuarantinedBag; action: 'discard' | 'release' } | null>(null);
  const act = useAction((b: { id: number; action: string; reason: string }) => api.post(`/admin/components/${b.id}/${b.action}`, { reason: b.reason }),
    'Decision recorded');
  return (
    <>
      <PageHeader title="Decisions" subtitle="Bags the lab quarantined or recalled wait here. Only you can release a bag back to stock or discard it. Click a bag to decide." />
      <Card padded={false}>
        <QueryView q={queue}>{(rows) => rows.length === 0 ? <Empty>Nothing is waiting for you.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((b) => {
              const isOpen = open === b.component_id;
              return (
                <li key={b.component_id} className={isOpen ? 'bg-slate-50/70' : ''}>
                  <button onClick={() => setOpen(isOpen ? null : b.component_id)} aria-expanded={isOpen}
                    className="grid w-full grid-cols-[1rem_minmax(0,14rem)_minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-left hover:bg-slate-50">
                    <span className={`text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`}>›</span>
                    <span className="mono truncate font-medium">{b.barcode}</span>
                    <span className="truncate text-sm text-slate-600">{b.reason ?? '-'}</span>
                    <StatusBadge status={b.status} />
                  </button>
                  {isOpen && (
                    <div className="space-y-3 border-t border-slate-100 px-5 py-3 pl-12 text-sm">
                      <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1">
                        <dt className="text-slate-500">Bag</dt><dd>{b.type_code} {b.blood_group} · {b.unit_code ? `fridge ${b.unit_code}` : 'not in a fridge'} · expires {fmt(b.expires_at)}</dd>
                        <dt className="text-slate-500">Put here by</dt><dd>{b.by_whom} ({b.by_role.replace('_', ' ').toLowerCase()}), {fmt(b.since)}</dd>
                        <dt className="text-slate-500">Why</dt><dd>{b.reason ?? '-'}</dd>
                      </dl>
                      <div className="flex items-center gap-2">
                        {b.status === 'QUARANTINED' && <Button size="sm" variant="primary" onClick={() => setDecide({ bag: b, action: 'release' })}>Release to stock</Button>}
                        <Button size="sm" variant="danger" onClick={() => setDecide({ bag: b, action: 'discard' })}>Discard</Button>
                        <Link className="ml-auto text-xs font-medium text-red-700 hover:underline" to={`/trace/bag/${b.barcode}`}>Full history before deciding →</Link>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}</QueryView>
      </Card>

      {decide && (
        <ReasonDialog open title={`${decide.action === 'discard' ? 'Discard' : 'Release'} ${decide.bag.barcode}`}
          tone={decide.action === 'discard' ? 'danger' : 'primary'} confirmLabel={decide.action === 'discard' ? 'Discard bag' : 'Release to stock'}
          busy={act.isPending} onClose={() => setDecide(null)}
          description={decide.action === 'discard'
            ? 'The bag is destroyed. This is final.'
            : <>The bag becomes AVAILABLE again. It was quarantined because: <i>{decide.bag.reason ?? 'no reason given'}</i></>}
          onConfirm={(reason) => act.mutateAsync({ id: decide.bag.component_id, action: decide.action, reason }).then(() => setDecide(null))} />
      )}
    </>
  );
}
