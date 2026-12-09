// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/lab/CrossmatchPage.tsx
// Requests the lab must act on: crossmatch, approve, issue, emergencies.
import { useApi } from '../../lib/api';
import type { RequestRow } from '../../lib/types';
import { Card, PageHeader, QueryView } from '../../components/ui';
import { RequestTable } from '../front-desk/RequestForm';

const LAB_STATES = ['SAMPLE_COLLECTED', 'CROSSMATCHING', 'APPROVED', 'NO_MATCH'];

export function CrossmatchPage() {
  const q = useApi<RequestRow[]>('/requests?status=OPEN');
  return (
    <>
      <PageHeader title="Blood requests" subtitle="Open a request to test bags against the patient and send the blood."
        can={['test bags against a patient', 'approve or reject a match', 'send reserved bags to the ward', 'release blood in an emergency']} />
      <QueryView q={q}>{(rows) => {
        const mine = rows.filter((r) => LAB_STATES.includes(r.status) || (r.urgency === 'EMERGENCY' && r.status === 'REQUESTED'));
        const rest = rows.filter((r) => !mine.includes(r));
        return (
          <div className="space-y-6">
            <Card title="Waiting for the lab" padded={false}><RequestTable rows={mine} /></Card>
            <Card title="Other open requests" subtitle="Waiting for the front desk (sample, delivery, transfusion)" padded={false}><RequestTable rows={rest} /></Card>
          </div>
        );
      }}</QueryView>
    </>
  );
}
