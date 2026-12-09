// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/requests/RequestsPage.tsx
// Patient blood requests. The menu calls them "Patient's requests", the
// lab "Patient samples" (the lab works on the sample the desk sends).
import { ClipboardList } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { BloodRequest } from '../../lib/types';
import { COMPONENT, nextStep } from '../../lib/words';
import { available, useStock } from '../../lib/stock';
import { Button, Card, PageHeader, QueryView, Table, Tabs } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { RequestBlood } from '../patients/PatientForms';

export function RequestsPage() {
  const { desk } = useRoles();
  const navigate = useNavigate();
  const [view, setView] = useState<'open' | 'all'>('open');
  const [adding, setAdding] = useState(false);
  const rows = useApi<BloodRequest[]>(`/requests?view=${view}`, 20_000);
  return (
    <>
      <PageHeader icon={ClipboardList} title="Patient's requests"
        actions={desk && <Button variant="primary" onClick={() => setAdding(true)}>Request blood</Button>} />
      <Card padded={false} actions={<Tabs value={view} onChange={setView} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} />}
        title={view === 'open' ? 'Open' : 'All'}>
        <QueryView q={rows}>{(list) => (
          <Table head={['Patient', 'Need', 'Next', '']} empty={list.length === 0}>
            {list.map((r) => (
              <tr key={r.request_id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/requests/${r.request_id}`)}>
                <td className="td">
                  <div className="font-medium text-slate-900">{r.patient_name}</div>
                  <div className="text-xs text-slate-500">{r.hospital_no} · group {r.patient_group ?? '?'} · {r.ward}</div>
                </td>
                <td className="td"><span className="mr-2">{r.units_needed} × {COMPONENT[r.component]} {r.patient_group ?? ''}</span>{r.urgency === 'URGENT' && <StatusBadge status="URGENT" />}</td>
                <td className="td"><NextStep r={r} /></td>
                <td className="td text-right text-sm font-medium whitespace-nowrap text-red-700">Open ›</td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
      </Card>
      {adding && <RequestBlood onClose={() => setAdding(false)} />}
    </>
  );
}

function NextStep({ r }: { r: BloodRequest }) {
  const { count, ready } = useStock();
  let n = nextStep(r.status, r.kept, r.units_needed);
  // nothing left to crossmatch: the request waits for new stock
  if (ready && ['SAMPLE_COLLECTED', 'CROSSMATCHING', 'NO_MATCH'].includes(r.status) && r.kept < r.units_needed
      && available(count, r.component, r.patient_group ?? null) === 0) n = { who: 'Lab', text: 'Waiting: no stock' };
  return (
    <div>
      {n.who && <span className={`mr-2 rounded px-1.5 py-0.5 text-xs font-semibold ${n.who === 'Lab' ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-800'}`}>{n.who}</span>}
      <span className="text-sm text-slate-700">{n.text}</span>
      {r.given > 0 && r.status !== 'COMPLETED' && <div className="mt-0.5 text-xs text-slate-500">{r.given} of {r.units_needed} issued</div>}
    </div>
  );
}
