// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/requests/RequestPage.tsx
// One blood request on one page:
//   front desk : requests (and may cancel)
//   lab        : sample collected -> crossmatch bag by bag (pass / fail)
//                -> issue (only after the crossmatch passes)
// Below: one Provenance panel (Why / Where / How), the history inside How.
import { ClipboardList, TestTube, UserRound } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { api, useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { BloodRequest, Crossmatch, Decision, Payment, Step } from '../../lib/types';
import { useState } from 'react';
import { REFUNDABLE, tk } from '../../lib/words';
import { PaymentBadge, Receipt } from '../../components/Receipt';
import { SHORT } from '../../lib/stock';
import { Back, Button, Card, HistoryPanel, Meta, Modal, PageHeader, QueryView, Section } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { Act } from '../../components/Act';
import { CANCEL_REASONS, CROSSMATCH_FIX_REASONS } from '../../lib/reasons';
import { ProvenancePanel } from '../../components/ProvenancePanel';
import { HistoryTable, type HistoryRow } from '../../components/HistoryTable';
import { BagTrack } from '../../components/BagTrack';
import { tracksOf, type Req } from '../../lib/visits';

interface Data { request: BloodRequest; crossmatches: Crossmatch[]; steps: Step[]; decisions: Decision[]; payment: Payment | null; history: HistoryRow[] }
interface Candidate { bag_id: number; barcode: string; blood_group: string; unit_code: string | null; donor_name: string }

export function RequestPage() {
  const { id } = useParams();
  const q = useApi<Data>(`/requests/${id}`);
  return <QueryView q={q}>{(d) => <View d={d} />}</QueryView>;
}

function View({ d }: { d: Data }) {
  const { desk, lab } = useRoles();
  const r = d.request;
  const open = !['COMPLETED', 'CANCELLED'].includes(r.status);
  const passed = d.crossmatches.filter((x) => x.result === 'COMPATIBLE' && ['RESERVED', 'ISSUED', 'TRANSFUSED'].includes(x.bag_status)).length;
  const tracks = tracksOf({ ...r, closed_at: null } as Req, d.history);
  const [receipt, setReceipt] = useState(false);
  const given = d.crossmatches.filter((x) => x.result === 'COMPATIBLE' && x.bag_status === 'TRANSFUSED').length;
  // ISSUED while bags are still to give = only some bags given so far
  const statusLabel = r.status === 'ISSUED' && given < r.units_needed ? `Partly issued · ${given} of ${r.units_needed}` : undefined;
  const pay = d.payment;
  const refund = REFUNDABLE.includes(r.status);
  return (
    <>
      <Back to="/requests">Patient's requests</Back>
      <PageHeader icon={UserRound} title={r.patient_name}
        subtitle={<>Needs <b className="text-slate-800">{r.units_needed} {SHORT[r.component]} {r.patient_group ?? ''}</b> · Request #{r.request_id}</>}
        meta={<>
          <Meta label="Hospital no"><Link to={`/patients/${r.patient_id}`} className="font-mono text-xs hover:text-red-700 hover:underline">{r.hospital_no}</Link></Meta>
          <Meta label="Ward">{r.ward}</Meta>
          <Meta label="Doctor">{r.doctor_name}</Meta>
          <Meta label="Urgency"><StatusBadge status={r.urgency} /></Meta>
          <Meta label="Status"><StatusBadge status={r.status} label={statusLabel} /></Meta>
          {pay && <Meta label="Payment"><span className="flex items-center gap-1.5">{tk(pay.total_amount)} <PaymentBadge p={pay} /></span></Meta>}
        </>}
        actions={<>
          {pay && <Button onClick={() => setReceipt(true)}>Receipt</Button>}
          {desk && open && !['ISSUED'].includes(r.status) && <Act label="Cancel request" variant="danger" size="md"
            done={pay ? (refund ? `Request cancelled: ${tk(pay.total_amount)} refunded` : 'Request cancelled: not refunded') : 'Request cancelled'}
            ask={{ title: 'Cancel request?', choices: CANCEL_REASONS,
              text: pay && (refund
                ? <>The crossmatch is not done yet, so the <b>{tk(pay.total_amount)}</b> paid ({pay.receipt_no}) is <b>refunded</b>.</>
                : <>The crossmatch is already done, so the <b>{tk(pay.total_amount)}</b> paid is <b>not refunded</b>.</>) }}
            run={(reason) => api.post(`/desk/requests/${r.request_id}/cancel`, { reason })} />}
        </>}
      />

      <Section title="Bags" icon={ClipboardList} count={r.units_needed}
        actions={open && !lab ? <span className="text-xs text-slate-600">With the lab · <b className="text-slate-900">{passed}/{r.units_needed}</b> passed</span> : undefined}>
        <div className="grid gap-3 lg:grid-cols-2">
          {tracks.map((t) => {
            // the lab issues each passed bag on its own, while the others may still be crossmatched
            const cm = lab && open && t.crossmatch && !t.issued
              ? d.crossmatches.find((c) => c.barcode === t.crossmatch!.bag && c.result === 'COMPATIBLE' && c.bag_status === 'RESERVED') : undefined;
            return <BagTrack key={t.n} t={t} label={`Bag ${t.n} · ${SHORT[r.component]} ${r.patient_group ?? ''}`}
              action={cm && <Act label="Issue" variant="primary" done={`${cm.barcode} issued`}
                run={() => api.post(`/lab/requests/${r.request_id}/bags/${cm.bag_id}/give`)} />} />;
          })}
        </div>
        {open && lab && <LabWork r={r} passed={passed} />}
      </Section>

      {receipt && pay && <Modal open title="Receipt" onClose={() => setReceipt(false)}><Receipt p={pay} /></Modal>}

      <ProvenancePanel decisions={d.decisions} empty="No decision yet: the first crossmatch shows here."
        history={<HistoryPanel count={d.history.length}><HistoryTable rows={d.history} person="Donor" /></HistoryPanel>}
        action={(x) => {
          // a crossmatch can be corrected while its bag is still in the lab
          const cm = d.crossmatches.find((c) => c.crossmatch_id === x.crossmatch_id);
          if (!lab || !cm || !['CROSSMATCHING', 'CROSSMATCH_DONE', 'NO_MATCH'].includes(r.status)
              || !['RESERVED', 'IN_STOCK'].includes(cm.bag_status)) return null;
          const to = cm.result === 'COMPATIBLE' ? 'INCOMPATIBLE' : 'COMPATIBLE';
          return <Act label={`Correct to ${to === 'COMPATIBLE' ? 'passed' : 'failed'}`} variant="warning" done={`Corrected to ${to === 'COMPATIBLE' ? 'passed' : 'failed'}`}
            ask={{ title: `Correct ${cm.barcode} to ${to === 'COMPATIBLE' ? 'Passed' : 'Failed'}?`,
              text: `The first result stays on record with what it was based on. This becomes revision ${cm.revision_no + 1}.`,
              choices: CROSSMATCH_FIX_REASONS[to] }}
            run={(reason) => api.post(`/lab/crossmatches/${cm.crossmatch_id}/correct`, { result: to, reason })} />;
        }} />
    </>
  );
}

/** What the lab does next: collect the sample, crossmatch bag by bag.
 *  Each passed bag is issued on its own track; "Issue all" when every bag passed. No bag to try: Waiting. */
function LabWork({ r, passed }: { r: BloodRequest; passed: number }) {
  const lb = `/lab/requests/${r.request_id}`;
  const candidates = useApi<{ bags: Candidate[] }>(r.status === 'REQUESTED' ? null : `/requests/${r.request_id}/candidates`);
  const ready = passed >= r.units_needed;
  const kept = Number(r.kept ?? 0);   // passed and still in the lab, not issued yet

  if (r.status === 'REQUESTED') {
    return (
      <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <span className="flex items-center gap-3 text-sm font-medium"><TestTube className="size-5 text-red-600" />Take {r.patient_name}'s sample</span>
        <Act label="Collect sample" variant="primary" size="md" done="Sample collected" run={() => api.post(`${lb}/sample`)} />
      </div>
    );
  }
  return (
    <Card padded={false} icon={TestTube}
      title={`Crossmatch for ${r.patient_name}: ${passed}/${r.units_needed} passed`}
      subtitle={ready ? 'Every bag passed: issue each on its own track above, or all at once'
        : kept > 0 ? "Passed bags can be issued now from their track; pick a donor's bag for the rest" : "Pick a donor's bag, then Pass or Fail"}
      actions={ready && kept > 1 ? <Act label={`Issue all ${kept}`} variant="primary" size="md" done="Blood issued" run={() => api.post(`${lb}/give`)} /> : undefined}>
      {ready ? null : <QueryView q={candidates}>{({ bags }) => bags.length === 0 ? (
        <div className="px-5 py-4 text-sm font-medium text-amber-800">Waiting: no matching bag in stock</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
            <tr><th className="px-5 py-2.5">Donor's bag</th><th className="px-3 py-2.5">Group</th><th className="px-3 py-2.5">Donor</th>
              <th className="px-3 py-2.5">Fridge</th><th className="px-5 py-2.5 text-right">Crossmatch with {r.patient_name}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bags.map((c) => (
              <tr key={c.bag_id} className="transition-colors hover:bg-slate-50/70">
                <td className="px-5 py-2.5"><Link to={`/bags/${c.bag_id}`} className="font-mono text-xs hover:underline">{c.barcode}</Link></td>
                <td className="px-3 py-2.5 font-bold text-red-700">{c.blood_group}</td>
                <td className="px-3 py-2.5 font-medium">{c.donor_name}</td>
                <td className="px-3 py-2.5 text-slate-500">{c.unit_code}</td>
                <td className="px-5 py-2.5"><span className="flex justify-end gap-2">
                  <Act label="Pass" variant="primary" done={`${c.barcode} passed`}
                    run={() => api.post(`${lb}/crossmatch`, { bagId: c.bag_id, result: 'COMPATIBLE' })} />
                  <Act label="Fail" variant="danger" done={`${c.barcode} failed`}
                    run={() => api.post(`${lb}/crossmatch`, { bagId: c.bag_id, result: 'INCOMPATIBLE' })} />
                </span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}</QueryView>}
    </Card>
  );
}
