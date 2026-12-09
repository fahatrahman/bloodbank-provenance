// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/alerts/AlertsPage.tsx
// Problems the database found by itself, for one role. Only that role (or
// the admin) can acknowledge one, with a note saying what was done.
// The admin also gets the "Bags to decide" tab: quarantined / recalled bags
// to release or discard (both are things waiting for the admin).
import { Bell } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, fmt, useApi } from '../../lib/api';
import type { Alert, Counts } from '../../lib/types';
import { useRoles } from '../../lib/roles';
import { BagDecisions } from '../admin/DecisionsPage';
import { ROLE_LABEL } from '../../lib/auth';
import { Card, Empty, PageHeader, QueryView, Tabs } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { Act } from '../../components/Act';
import { ALERT_ACK_REASONS } from '../../lib/reasons';

type View = 'open' | 'decide' | 'all';

function target(a: Alert): string | null {
  if (a.entity === 'BAG') return `/bags/${a.entity_id}`;
  if (a.entity === 'REQUEST') return `/requests/${a.entity_id}`;
  if (a.entity === 'DONATION' && a.donor_id) return `/donors/${a.donor_id}`;
  if (a.entity === 'UNIT') return '/bags';
  return null;
}

export function AlertsPage() {
  const { admin } = useRoles();
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') ?? 'open') as View;
  const setView = (v: View) => setParams(v === 'open' ? {} : { view: v }, { replace: true });
  const alerts = useApi<Alert[]>(view === 'decide' ? null : `/alerts${view === 'all' ? '?status=all' : ''}`, 20_000);
  const counts = useApi<Counts>('/counts', 20_000);
  const badge = (n?: number) => n ? <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[11px] text-white tabular-nums">{n}</span> : null;
  const tabs: { value: View; label: ReactNode }[] = [
    { value: 'open', label: <>Open{badge(counts.data?.alerts)}</> },
    ...(admin ? [{ value: 'decide' as View, label: <>Bags to decide{badge(counts.data?.decisions)}</> }] : []),
    { value: 'all', label: 'All alerts' },
  ];
  return (
    <>
      <PageHeader icon={Bell} title="Alerts" />
      <Card padded={false} title={<Tabs value={view} onChange={setView} options={tabs} />}>
        {view === 'decide' ? <BagDecisions /> : <QueryView q={alerts}>{(list) => list.length === 0 ? <Empty>No alerts.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {list.map((a) => {
              const to = target(a);
              return (
                <li key={a.alert_id} className={`flex flex-wrap items-start gap-4 px-5 py-3 ${a.alert_status === 'OPEN' ? '' : 'opacity-70'}`}>
                  <div className="w-20 shrink-0 pt-0.5"><StatusBadge status={a.severity} /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-800">{a.message}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {fmt(a.created_at)} · for {ROLE_LABEL[a.target_role]}
                      {to && a.entity_label && <> · <Link to={to} className="font-medium text-red-700 hover:underline">{a.entity_label}</Link></>}
                    </p>
                    {a.alert_status === 'ACKNOWLEDGED' && (
                      <p className="mt-1 text-xs text-slate-600">✓ {a.acknowledged_by}, {fmt(a.acknowledged_at)}: <i>“{a.ack_note}”</i></p>
                    )}
                  </div>
                  {a.alert_status === 'OPEN' && a.can_ack === 'Y' && (
                    <Act label="Acknowledge" done="Alert acknowledged"
                      ask={{ title: 'Acknowledge alert', text: a.message, confirm: 'Acknowledge', choices: ALERT_ACK_REASONS }}
                      run={(note) => api.post(`/alerts/${a.alert_id}/ack`, { note })} />
                  )}
                </li>
              );
            })}
          </ul>
        )}</QueryView>}
      </Card>
    </>
  );
}
