// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/common/AlertsPage.tsx
// Alerts for the signed-in role. The admin sees every alert but, like
// everyone, can only acknowledge the ones sent to the admin.
import { useState } from 'react';
import { useApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { Alert } from '../../lib/types';
import { ROLE_TEXT } from '../../lib/words';
import { AlertList } from '../../components/AlertList';
import { Card, PageHeader, QueryView, Tabs } from '../../components/ui';

export function AlertsPage() {
  const { user } = useAuth();
  const [show, setShow] = useState<'open' | 'all'>('open');
  const q = useApi<Alert[]>(show === 'all' ? '/alerts?status=all' : '/alerts');
  const mine = (q.data ?? []).filter((a) => a.can_ack === 'Y' && a.alert_status === 'OPEN');
  const others = (q.data ?? []).filter((a) => !(a.can_ack === 'Y' && a.alert_status === 'OPEN'));
  return (
    <>
      <PageHeader title="Alerts"
        subtitle="Sent automatically when something found later affects bags or patients. Each alert goes to one role; only that role can acknowledge it, with a note of what was done."
        can={[`acknowledge alerts sent to the ${ROLE_TEXT[user?.role ?? ''] ?? ''}`]}
        actions={<Tabs value={show} onChange={setShow} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'With history' }]} />} />
      <QueryView q={q}>{() => (
        <div className="space-y-6">
          <Card title="Needs your action" subtitle="Sent to you and not yet acknowledged" padded={false}>
            <AlertList alerts={mine} compact={user?.role === 'FRONT_DESK'} />
          </Card>
          {others.length > 0 && (
            <Card title={show === 'all' ? 'Other alerts and history' : 'For other roles'} subtitle={user?.role === 'ADMIN' ? 'You can see these, but only the role they were sent to can acknowledge them' : undefined} padded={false}>
              <AlertList alerts={others} compact={user?.role === 'FRONT_DESK'} />
            </Card>
          )}
        </div>
      )}</QueryView>
    </>
  );
}
