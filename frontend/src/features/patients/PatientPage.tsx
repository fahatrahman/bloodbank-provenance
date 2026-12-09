// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/patients/PatientPage.tsx
// A patient and their requests, in one table grouped by visit (requests made
// together; a later request after everything finished starts a new visit),
// newest first. Each row opens the request page, which is the one home of
// the per-bag tracks, the history and the Provenance panel.
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ArrowRight, CalendarDays, UserRound } from 'lucide-react';
import { fmtDate, useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { Patient } from '../../lib/types';
import { SHORT } from '../../lib/stock';
import { groupVisits, type Req } from '../../lib/visits';
import { nextStep } from '../../lib/words';
import { Back, Button, Card, Empty, Meta, PageHeader, QueryView } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import type { HistoryRow } from '../../components/HistoryTable';
import { EditPatient, RequestBlood } from './PatientForms';

interface Data { patient: Patient; requests: Req[]; history: HistoryRow[] }

export function PatientPage() {
  const { id } = useParams();
  const q = useApi<Data>(`/patients/${id}`);
  return <QueryView q={q}>{(d) => <View d={d} />}</QueryView>;
}

function View({ d }: { d: Data }) {
  const { desk } = useRoles();
  const p = d.patient;
  const open = d.requests.filter((r) => !['COMPLETED', 'CANCELLED'].includes(r.status));
  const sent = (useLocation().state as { request?: boolean } | null)?.request;
  const [requesting, setRequesting] = useState(!!sent && open.length === 0);
  const [editing, setEditing] = useState(false);
  const visits = groupVisits(d.requests);
  const navigate = useNavigate();
  return (
    <>
      <Back to="/patients">Patients</Back>
      <PageHeader icon={UserRound} title={p.full_name}
        meta={<>
          <Meta label="Hospital no"><span className="font-mono text-xs">{p.hospital_no}</span></Meta>
          <Meta label="Group"><span className="text-red-700">{p.blood_group ?? '?'}</span></Meta>
          <Meta label="Ward">{p.ward ?? 'None'}</Meta>
          <Meta label="Born">{fmtDate(p.date_of_birth)}</Meta>
        </>}
        actions={desk && <>
          <Button onClick={() => setEditing(true)}>Change details</Button>
          {open.length === 0
            ? <Button variant="primary" onClick={() => setRequesting(true)}>Request blood</Button>
            : <span className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 ring-1 ring-amber-200">Request open: with the lab</span>}
        </>} />

      <Card padded={false} icon={CalendarDays} title={`Requests · ${visits.length} visit${visits.length === 1 ? '' : 's'}`}>
        {visits.length === 0 ? <Empty>No blood requested yet.</Empty> : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              <tr><th className="px-5 py-2.5">Visit</th><th className="px-3 py-2.5">Request</th><th className="px-3 py-2.5">Need</th>
                <th className="px-3 py-2.5">Doctor</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Progress</th><th className="px-5 py-2.5" /></tr>
            </thead>
            {visits.map((v, i) => (
              <tbody key={v[0].request_id} className="border-t border-slate-200">
                {v.map((r, k) => {
                  const issued = d.history.filter((h) => h.request_id === r.request_id && h.decision === 'Issued').length;
                  const next = nextStep(r.status);
                  return (
                    <tr key={r.request_id} className="cursor-pointer transition-colors hover:bg-slate-50" onClick={() => navigate(`/requests/${r.request_id}`)}>
                      {k === 0 && <td rowSpan={v.length} className="px-5 py-3 align-top font-medium whitespace-nowrap">
                        Visit {visits.length - i}<div className="text-xs font-normal text-slate-500">{fmtDate(v[0].requested_at)}</div></td>}
                      <td className="px-3 py-3 font-mono text-xs">#{r.request_id}</td>
                      <td className="px-3 py-3 whitespace-nowrap">{r.units_needed} {SHORT[r.component]} {p.blood_group ?? ''} {r.urgency !== 'ROUTINE' && <StatusBadge status={r.urgency} />}</td>
                      <td className="px-3 py-3 text-slate-600">{r.doctor_name}</td>
                      <td className="px-3 py-3"><StatusBadge status={r.status} label={r.status === 'ISSUED' && issued < r.units_needed ? 'Partly issued' : undefined} /></td>
                      <td className="px-3 py-3 text-xs text-slate-600">
                        <b className="text-slate-800">{issued}/{r.units_needed}</b> issued{next.who && <span className="text-slate-500"> · next: {next.text.replace(/ \d+\/\d+$/, '').toLowerCase()}</span>}
                      </td>
                      <td className="px-5 py-3 text-right"><Link to={`/requests/${r.request_id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline">Open <ArrowRight className="size-3.5" /></Link></td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        )}
      </Card>

      {requesting && <RequestBlood patientId={p.patient_id} onClose={() => setRequesting(false)} />}
      {editing && <EditPatient patient={p} onClose={() => setEditing(false)} />}
    </>
  );
}
