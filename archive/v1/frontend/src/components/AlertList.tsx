// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/AlertList.tsx
// Alerts raised by the cascades (recalls, look-backs, fridge failures...).
// Only the role an alert was sent to may acknowledge it, and must say what
// was done about it; the note is kept with the alert and in the audit trail.
import { useState } from 'react';
import { Link } from 'react-router';
import { api, fmt, useAction } from '../lib/api';
import type { Alert } from '../lib/types';
import { ROLE_TEXT } from '../lib/words';
import { StatusBadge } from './StatusBadge';
import { ReasonDialog } from './ReasonDialog';
import { Button, Empty } from './ui';

export function AlertList({ alerts, compact }: { alerts: Alert[]; compact?: boolean }) {
  const [acking, setAcking] = useState<Alert | null>(null);
  const ack = useAction((b: { id: number; note: string }) => api.post(`/alerts/${b.id}/ack`, { note: b.note }), 'Alert acknowledged');
  if (alerts.length === 0) return <Empty>No alerts here.</Empty>;
  return (
    <>
      <ul className="divide-y divide-slate-100">
        {alerts.map((a) => (
          <li key={a.alert_id} className={`flex gap-3 px-5 py-3 ${a.alert_status !== 'OPEN' ? 'opacity-70' : ''}`}>
            <div className="pt-0.5"><StatusBadge status={a.severity} /></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-slate-800">{a.message}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {a.alert_type.replace(/_/g, ' ').toLowerCase()} · for the {ROLE_TEXT[a.target_role] ?? a.target_role} · {fmt(a.created_at)}
                {a.context_id && !compact && <> · <Link className="text-red-700 hover:underline" to={`/trace/context/${a.context_id}`}>what caused it</Link></>}
              </p>
              {a.acknowledged_by && (
                <p className="mt-1.5 rounded-md bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
                  <b>Acknowledged</b> by {a.acknowledged_by}, {fmt(a.acknowledged_at)}{a.ack_note && <>: “{a.ack_note}”</>}
                </p>
              )}
            </div>
            {a.alert_status === 'OPEN' && (a.can_ack === 'Y'
              ? <Button size="sm" onClick={() => setAcking(a)}>Acknowledge</Button>
              : <span className="self-start rounded bg-slate-100 px-2 py-1 text-xs text-slate-500" title="Only the role the alert was sent to can acknowledge it">
                  Waiting for the {ROLE_TEXT[a.target_role]}
                </span>)}
          </li>
        ))}
      </ul>
      <ReasonDialog open={!!acking} title="Acknowledge alert" confirmLabel="Acknowledge" busy={ack.isPending}
        onClose={() => setAcking(null)}
        description={acking && <><p className="mb-2 rounded-md bg-slate-50 p-2.5 text-slate-800">{acking.message}</p>Say what you did about it. The note is kept with the alert.</>}
        onConfirm={(note) => acking && ack.mutateAsync({ id: acking.alert_id, note }).then(() => setAcking(null))} />
    </>
  );
}
