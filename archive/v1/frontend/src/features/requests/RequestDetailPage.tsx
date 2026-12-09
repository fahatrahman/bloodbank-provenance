// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/requests/RequestDetailPage.tsx
// One transfusion request. Every role sees its history; the buttons depend
// on the role and on the request's state (the database checks both again).
//   front desk: sample taken, cancel, delivery, transfusion, reaction
//   lab: crossmatch candidates, approve / reject, no match, issue,
//        emergency release without crossmatch, late crossmatch
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, fmt, useAction, useApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { Candidate, RequestDetail } from '../../lib/types';
import { StatusBadge } from '../../components/StatusBadge';
import { ReasonDialog } from '../../components/ReasonDialog';
import { Button, Card, Field, Modal, PageHeader, QueryView, Table } from '../../components/ui';

type Dialog =
  | { kind: 'cancel' } | { kind: 'nomatch' } | { kind: 'reject'; id: number } | { kind: 'approve'; id: number }
  | { kind: 'emergency'; bag: Candidate } | { kind: 'reaction'; transfusionId: number; barcode: string } | null;

function ReactionForm({ transfusionId, onDone }: { transfusionId: number; onDone: () => void }) {
  const [f, setF] = useState({ type: 'FEVER', severity: 'MILD', notes: '' });
  const save = useAction(() => api.post('/front-desk/reactions', { transfusionId, ...f }),
    'Reaction reported. Serious reactions start a trace-back automatically.');
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onDone }); }}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Type">
          <select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            {['FEVER', 'ALLERGIC', 'INFECTION', 'HEMOLYTIC', 'OTHER'].map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Severity">
          <select className="input" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>
            {['MILD', 'MODERATE', 'SEVERE', 'FATAL'].map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
      </div>
      <Field label="What happened"><textarea className="input min-h-24" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} required minLength={3} /></Field>
      <div className="flex justify-end"><Button type="submit" variant="primary" busy={save.isPending}>Report reaction</Button></div>
    </form>
  );
}

export function RequestDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const role = user?.role;
  const detail = useApi<RequestDetail>(`/requests/${id}`);
  const status = detail.data?.request.status ?? '';
  const labCanMatch = role === 'LAB_OFFICER' && ['SAMPLE_COLLECTED', 'CROSSMATCHING', 'NO_MATCH', 'REQUESTED'].includes(status);
  const candidates = useApi<Candidate[]>(labCanMatch ? `/lab/requests/${id}/candidates` : null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  const post = (path: string, msg: string) => useAction((body: object | void) => api.post(path, body ?? {}), msg);
  const sample = post(`/front-desk/requests/${id}/sample`, 'Sample recorded. The lab can crossmatch now.');
  const deliver = post(`/front-desk/requests/${id}/deliver`, 'Delivery confirmed');
  const transfuse = useAction((componentId: number) => api.post(`/front-desk/requests/${id}/transfuse`, { componentId }), 'Transfusion recorded');
  const cancel = useAction((reason: string) => api.post(`/front-desk/requests/${id}/cancel`, { reason }), 'Request cancelled');
  const crossmatch = useAction((b: { componentId: number; labResult: string }) => api.post(`/lab/requests/${id}/crossmatch`, b), 'Crossmatch recorded');
  const approve = useAction((b: { id: number; reason: string }) => api.post(`/lab/crossmatches/${b.id}/approve`, { reason: b.reason || undefined }), 'Approved: the bag is reserved for this patient');
  const reject = useAction((b: { id: number; reason: string }) => api.post(`/lab/crossmatches/${b.id}/reject`, { reason: b.reason }), 'Crossmatch rejected');
  const noMatch = useAction((reason: string) => api.post(`/lab/requests/${id}/no-match`, { reason }), 'Marked as no match');
  const issue = post(`/lab/requests/${id}/issue`, 'Bags issued');
  const emergency = useAction((b: { componentId: number; reason: string }) => api.post(`/lab/requests/${id}/emergency`, b),
    'Emergency release done. A crossmatch is still owed: record it below.');
  const late = useAction((b: { componentId: number; labResult: string }) => api.post(`/lab/requests/${id}/late-crossmatch`, b), 'Late crossmatch recorded');

  return (
    <QueryView q={detail}>{({ request: r, crossmatches, transfusions, history }) => {
      const issuedBags = crossmatches.filter((x) => x.bag_status === 'ISSUED');
      const owed = crossmatches.filter((x) => x.lab_result === 'NOT_DONE');
      const pending = crossmatches.filter((x) => x.approval_status === 'PENDING');
      return (
        <>
          <PageHeader
            title={`Request #${r.request_id}`}
            subtitle={<>{r.patient} ({r.hospital_no}) · blood group <b>{r.patient_group ?? 'unknown'}</b> · {r.units_requested} × {r.type_code} · {String(r.requesting_doctor ?? '')}</>}
            actions={<><StatusBadge status={r.urgency} /><StatusBadge status={r.status} /></>}
          />

          {role === 'FRONT_DESK' && (
            <Card title="Front desk actions" className="mb-6">
              <div className="flex flex-wrap gap-2">
                {status === 'REQUESTED' && <Button variant="primary" busy={sample.isPending} onClick={() => sample.mutate()}>Patient sample taken</Button>}
                {status === 'ISSUED' && <Button variant="primary" busy={deliver.isPending} onClick={() => deliver.mutate()}>Confirm delivery to the ward</Button>}
                {status === 'DELIVERED' && issuedBags.map((x) => (
                  <Button key={x.component_id} variant="primary" busy={transfuse.isPending && transfuse.variables === x.component_id}
                    onClick={() => transfuse.mutate(x.component_id)}>Transfused bag {x.barcode}</Button>
                ))}
                {['REQUESTED', 'SAMPLE_COLLECTED', 'CROSSMATCHING', 'NO_MATCH', 'APPROVED'].includes(status) &&
                  <Button variant="danger" onClick={() => setDialog({ kind: 'cancel' })}>Cancel request</Button>}
                {status === 'DELIVERED' && issuedBags.length === 0 && (
                  <p className="text-sm text-amber-800">No issued bag is left to give: {crossmatches.some((x) => x.bag_status === 'RECALLED')
                    ? 'a bag was recalled by the lab (see the alerts). Do not use it; the lab will send a replacement.' : 'every bag has been transfused.'}</p>
                )}
                {['COMPLETED', 'CANCELLED'].includes(status) && <p className="text-sm text-slate-500">This request is closed.</p>}
                {['SAMPLE_COLLECTED', 'CROSSMATCHING', 'APPROVED', 'NO_MATCH'].includes(status) && <p className="self-center text-sm text-slate-500">Waiting for the lab.</p>}
              </div>
            </Card>
          )}

          {role === 'LAB_OFFICER' && (
            <Card title="Lab actions" className="mb-6" actions={<>
              {status === 'APPROVED' && <Button variant="primary" busy={issue.isPending} onClick={() => issue.mutate()}>Issue reserved bags</Button>}
              {status === 'CROSSMATCHING' && <Button variant="danger" onClick={() => setDialog({ kind: 'nomatch' })}>No compatible blood</Button>}
            </>}>
              {status === 'REQUESTED' && r.urgency !== 'EMERGENCY' && <p className="text-sm text-slate-500">Waiting for the front desk to take the patient's sample.</p>}
              {labCanMatch && (status !== 'REQUESTED' || r.urgency === 'EMERGENCY') && (
                <QueryView q={candidates}>{(c) => (
                  <>
                    <p className="mb-3 text-sm text-slate-600">
                      Available {r.type_code} bags. <b>Rule check</b> is the database's ABO/Rh compatibility table; the lab result is yours.
                      {r.urgency === 'EMERGENCY' && ' This is an emergency: a bag can be released now and crossmatched afterwards.'}
                    </p>
                    <div className="-mx-5 border-t border-slate-100">
                      <Table head={['Bag', 'Group', 'Rule check', 'Fridge', 'Expires', '']} empty={c.length === 0}>
                        {c.map((b) => (
                          <tr key={b.component_id}>
                            <td className="td mono">{b.barcode}</td>
                            <td className="td">{b.blood_group}</td>
                            <td className="td"><StatusBadge status={b.rule_check} /></td>
                            <td className="td">{b.unit_code ?? '-'}</td>
                            <td className="td">{fmt(b.expires_at)}</td>
                            <td className="td text-right whitespace-nowrap">
                              {status !== 'REQUESTED' && <>
                                <Button size="sm" onClick={() => crossmatch.mutate({ componentId: b.component_id, labResult: 'COMPATIBLE' })}>Lab: compatible</Button>{' '}
                                <Button size="sm" variant="danger" onClick={() => crossmatch.mutate({ componentId: b.component_id, labResult: 'INCOMPATIBLE' })}>Lab: incompatible</Button>
                              </>}
                              {r.urgency === 'EMERGENCY' && <> <Button size="sm" variant="warning" onClick={() => setDialog({ kind: 'emergency', bag: b })}>Emergency release</Button></>}
                            </td>
                          </tr>
                        ))}
                      </Table>
                    </div>
                  </>
                )}</QueryView>
              )}
              {pending.length > 0 && <p className="mt-4 text-sm text-slate-600">Decide the crossmatches waiting below.</p>}
              {owed.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-medium text-amber-900">Crossmatch owed for an emergency release</p>
                  {owed.map((x) => (
                    <div key={x.crossmatch_id} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      <span className="mono">{x.barcode}</span>
                      <Button size="sm" onClick={() => late.mutate({ componentId: x.component_id, labResult: 'COMPATIBLE' })}>Compatible</Button>
                      <Button size="sm" variant="danger" onClick={() => late.mutate({ componentId: x.component_id, labResult: 'INCOMPATIBLE' })}>Incompatible (alerts the ward)</Button>
                    </div>
                  ))}
                </div>
              )}
              {status === 'APPROVED' && <p className="text-sm text-slate-600">Every unit is reserved. Issue the bags when the ward is ready for them.</p>}
              {!labCanMatch && status !== 'APPROVED' && owed.length === 0 && <p className="text-sm text-slate-500">Nothing for the lab to do at this stage.</p>}
            </Card>
          )}

          <div className="grid gap-6 xl:grid-cols-2">
            <Card title="Crossmatches" padded={false}>
              <Table head={['Bag', 'Rule', 'Lab', 'Decision', 'By', '']} empty={crossmatches.length === 0}>
                {crossmatches.map((x) => (
                  <tr key={x.crossmatch_id}>
                    <td className="td"><span className="mono">{x.barcode}</span> <StatusBadge status={x.bag_status} /></td>
                    <td className="td"><StatusBadge status={x.system_check} /></td>
                    <td className="td"><StatusBadge status={x.lab_result} /></td>
                    <td className="td"><StatusBadge status={x.approval_status} />{x.approval_reason && <div className="mt-1 text-xs text-slate-500">“{x.approval_reason}”</div>}</td>
                    <td className="td text-xs text-slate-500">{x.performed_by}{x.approved_by && <><br />decided: {x.approved_by}</>}</td>
                    <td className="td text-right whitespace-nowrap">
                      {role === 'LAB_OFFICER' && x.approval_status === 'PENDING' && <>
                        <Button size="sm" variant="primary" onClick={() => setDialog({ kind: 'approve', id: x.crossmatch_id })}>Approve</Button>{' '}
                        <Button size="sm" variant="danger" onClick={() => setDialog({ kind: 'reject', id: x.crossmatch_id })}>Reject</Button>
                      </>}
                    </td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Transfusions" padded={false}>
              <Table head={['Bag', 'Started', 'Emergency', 'Reactions', '']} empty={transfusions.length === 0}>
                {transfusions.map((t) => (
                  <tr key={t.transfusion_id}>
                    <td className="td mono">{t.barcode}</td>
                    <td className="td">{fmt(t.started_at)}</td>
                    <td className="td">{t.is_emergency === 'Y' ? <StatusBadge status="EMERGENCY" /> : 'No'}</td>
                    <td className="td">{t.reactions}</td>
                    <td className="td text-right">
                      {role === 'FRONT_DESK' && <Button size="sm" variant="danger" onClick={() => setDialog({ kind: 'reaction', transfusionId: t.transfusion_id, barcode: t.barcode })}>Report reaction</Button>}
                      {role !== 'FRONT_DESK' && <Link className="text-sm text-red-700 hover:underline" to={`/trace/bag/${t.barcode}`}>Bag history</Link>}
                    </td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>

          <Card title="Status history" subtitle="From AUDIT_STATUS_HISTORY: every move, who made it and why" className="mt-6" padded={false}>
            <Table head={['When', 'Change', 'Who', 'Reason']}>
              {history.map((h, i) => (
                <tr key={i}>
                  <td className="td whitespace-nowrap text-slate-500">{fmt(h.changed_at, true)}</td>
                  <td className="td whitespace-nowrap">{h.from_status ? <StatusBadge status={h.from_status} /> : <span className="text-slate-400">created</span>} → <StatusBadge status={h.to_status} />
                    {h.is_override === 'Y' && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-800">override</span>}</td>
                  <td className="td">{h.who} <span className="text-xs text-slate-500">({h.acting_role.replace('_', ' ').toLowerCase()})</span></td>
                  <td className="td text-slate-600">{h.reason ?? '-'}</td>
                </tr>
              ))}
            </Table>
          </Card>

          <ReasonDialog open={dialog?.kind === 'cancel'} title="Cancel request" tone="danger" confirmLabel="Cancel request" busy={cancel.isPending}
            onClose={close} onConfirm={(reason) => cancel.mutateAsync(reason).then(close)} />
          <ReasonDialog open={dialog?.kind === 'nomatch'} title="No compatible blood" tone="warning" confirmLabel="Mark no match" busy={noMatch.isPending}
            description="The request waits until new stock arrives. The front desk is told." onClose={close} onConfirm={(reason) => noMatch.mutateAsync(reason).then(close)} />
          <ReasonDialog open={dialog?.kind === 'approve'} title="Approve crossmatch" optional confirmLabel="Approve and reserve" busy={approve.isPending}
            description="The bag becomes RESERVED for this patient." onClose={close}
            onConfirm={(reason) => dialog?.kind === 'approve' && approve.mutateAsync({ id: dialog.id, reason }).then(close)} />
          <ReasonDialog open={dialog?.kind === 'reject'} title="Reject crossmatch" tone="danger" confirmLabel="Reject" busy={reject.isPending} onClose={close}
            onConfirm={(reason) => dialog?.kind === 'reject' && reject.mutateAsync({ id: dialog.id, reason }).then(close)} />
          <ReasonDialog open={dialog?.kind === 'emergency'} title="Emergency release without crossmatch" tone="warning" confirmLabel="Release now" busy={emergency.isPending}
            description={dialog?.kind === 'emergency' && <>Bag <b className="mono">{dialog.bag.barcode}</b> ({dialog.bag.blood_group}) goes to the patient before any crossmatch.
              Only blood that is safe without testing is accepted. The transfusion is flagged and the crossmatch must be recorded later.</>}
            onClose={close} onConfirm={(reason) => dialog?.kind === 'emergency' && emergency.mutateAsync({ componentId: dialog.bag.component_id, reason }).then(close)} />
          <Modal open={dialog?.kind === 'reaction'} title={`Report reaction${dialog?.kind === 'reaction' ? ` to bag ${dialog.barcode}` : ''}`} onClose={close}>
            {dialog?.kind === 'reaction' && <ReactionForm transfusionId={dialog.transfusionId} onDone={close} />}
          </Modal>
        </>
      );
    }}</QueryView>
  );
}
