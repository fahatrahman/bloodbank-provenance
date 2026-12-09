// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/bags/BagPage.tsx
// One bag: where it is now, where it came from, who received it, and every
// state it went through (who, when, why): the facts in the header, the
// rest in one Provenance panel (Why / Where / How).
import { Package } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, fmt, useAction, useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { Bag, Decision, Step, Unit } from '../../lib/types';
import { ProvenancePanel } from '../../components/ProvenancePanel';
import { bagFate, COMPONENT } from '../../lib/words';
import { Back, Button, Field, HistoryPanel, Meta, Modal, PageHeader, QueryView } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { Steps } from '../../components/Steps';
import { Act } from '../../components/Act';
import { discardReasons, quarantineReasons, RECALL_REASONS, RELEASE_REASONS } from '../../lib/reasons';

interface Data {
  bag: Bag & { donation_status: string; volume_ml: number };
  steps: Step[];
  crossmatches: { crossmatch_id: number; request_id: number; result: string; done_at: string; revision_no: number; correction_reason: string | null;
    replaced: 'Y' | 'N'; patient_id: number; patient_name: string; request_status: string }[];
  decisions: Decision[];
}

export function BagPage() {
  const { id } = useParams();
  const q = useApi<Data>(`/bags/${id}`);
  return <QueryView q={q}>{(d) => <View d={d} />}</QueryView>;
}

function View({ d }: { d: Data }) {
  const { lab, admin } = useRoles();
  const [moving, setMoving] = useState(false);
  const b = d.bag;
  const fate = bagFate(b);
  const path = `/bags/${b.bag_id}`;
  return (
    <>
      <Back to="/bags">Blood bags</Back>
      <PageHeader icon={Package} title={b.barcode}
        subtitle={<span className="flex items-center gap-2"><StatusBadge status={b.status} /><span className={fate.tone === 'bad' ? 'font-medium text-red-700' : ''}>{fate.text}</span></span>}
        meta={<>
          <Meta label="Kind">{COMPONENT[b.component]}</Meta>
          <Meta label="Group"><b className="text-red-700">{b.blood_group ?? '?'}</b></Meta>
          <Meta label="Volume">{b.volume_ml} ml</Meta>
          <Meta label="Fridge">{b.unit_code ?? '-'}</Meta>
          <Meta label="Use by">{fmt(b.expires_at).slice(0, 11)}</Meta>
          <Meta label="Donation"><span className="flex items-center gap-1.5"><span className="mono text-xs">{b.donation_code}</span><StatusBadge status={b.donation_status} /></span></Meta>
          <Meta label="Donor"><Link to={`/donors/${b.donor_id}`} className="text-red-700 hover:underline">{b.donor_name}</Link></Meta>
          {b.patient_id && <Meta label="Given to"><Link to={`/patients/${b.patient_id}`} className="text-red-700 hover:underline">{b.patient_name}</Link>{b.given_at ? <span className="ml-1 text-xs text-slate-500">{fmt(b.given_at)}</span> : null}</Meta>}
        </>}
        actions={<>
          {lab && ['IN_STOCK', 'RESERVED', 'IN_TESTING', 'QUARANTINED'].includes(b.status) && <Button onClick={() => setMoving(true)}>Move</Button>}
          {lab && ['IN_STOCK', 'RESERVED'].includes(b.status) && (
            <Act label="Quarantine" variant="warning" size="md" done="Bag quarantined"
              ask={{ title: `Quarantine ${b.barcode}?`, text: 'Only the admin can release it again.', choices: quarantineReasons(b.component) }}
              run={(reason) => api.post(`/lab${path}/quarantine`, { reason })} />
          )}
          {lab && b.status === 'ISSUED' && (
            <Act label="Recall from ward" variant="warning" size="md" done="Bag recalled"
              ask={{ title: `Recall ${b.barcode}?`, text: 'The ward is told not to use it.', choices: RECALL_REASONS }}
              run={(reason) => api.post(`/lab${path}/quarantine`, { reason })} />
          )}
          {lab && b.status === 'RECALLED' && (
            <Act label="Bag is back in the lab" size="md" done="Bag back in quarantine" run={() => api.post(`/lab${path}/return`)} />
          )}
          {admin && b.status === 'QUARANTINED' && (
            <Act label="Release to stock" variant="primary" size="md" done="Bag released"
              ask={{ title: `Release ${b.barcode}?`, text: 'It becomes usable again.', choices: RELEASE_REASONS }}
              run={(reason) => api.post(`/admin${path}/release`, { reason })} />
          )}
          {admin && ['QUARANTINED', 'RECALLED'].includes(b.status) && (
            <Act label="Discard" variant="danger" size="md" done="Bag discarded"
              ask={{ title: `Discard ${b.barcode}?`, text: 'This cannot be undone.', choices: discardReasons(b.component) }}
              run={(reason) => api.post(`/admin${path}/discard`, { reason })} />
          )}
        </>} />

      <ProvenancePanel decisions={d.decisions} empty="No decision about this bag yet."
        history={<HistoryPanel count={d.steps.length}><div className="p-4"><Steps steps={d.steps} patients={Object.fromEntries(d.crossmatches.map((x) => [x.request_id, x]))} /></div></HistoryPanel>}
        whereExtra={d.crossmatches.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-3.5 py-2 text-xs font-semibold tracking-wide text-slate-600 uppercase">Crossmatched for</div>
            <ul className="divide-y divide-slate-100 text-sm">
              {d.crossmatches.map((x) => (
                <li key={x.crossmatch_id} className={`flex items-center justify-between gap-2 px-3.5 py-2 ${x.replaced === 'Y' ? 'opacity-50 line-through' : ''}`}>
                  <span>{x.revision_no > 1 && <span className="mr-1 rounded bg-amber-100 px-1 text-[11px] font-semibold text-amber-800">Rev {x.revision_no}</span>}<Link to={`/patients/${x.patient_id}`} className="font-medium text-red-700 hover:underline">{x.patient_name}</Link> <Link to={`/requests/${x.request_id}`} className="text-xs text-slate-500 hover:underline">request #{x.request_id}</Link></span>
                  <StatusBadge status={x.result} />
                </li>
              ))}
            </ul>
          </div>
        )} />
      {moving && <MoveDialog bag={b} onClose={() => setMoving(false)} />}
    </>
  );
}

function MoveDialog({ bag, onClose }: { bag: Bag; onClose: () => void }) {
  const units = useApi<Unit[]>('/units');
  const [unitId, setUnitId] = useState('');
  const [reason, setReason] = useState('');
  const save = useAction(() => api.post(`/lab/bags/${bag.bag_id}/move`, { unitId, reason }), 'Bag moved');
  return (
    <Modal open title={`Move ${bag.barcode}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(); onClose(); }}>
        <Field label="To">
          <select className="input" value={unitId} onChange={(e) => setUnitId(e.target.value)} required>
            <option value="">Choose…</option>
            {units.data?.filter((u) => u.unit_code !== bag.unit_code).map((u) => <option key={u.unit_id} value={u.unit_id}>{u.unit_code} · {u.unit_name}</option>)}
          </select>
        </Field>
        <Field label="Note (optional)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>Move</Button>
        </div>
      </form>
    </Modal>
  );
}
