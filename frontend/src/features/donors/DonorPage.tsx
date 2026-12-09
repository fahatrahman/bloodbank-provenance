// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/donors/DonorPage.tsx
// A donor's whole journey, compact:
//   header (who, can they donate today, the numbers, Collect blood)
//   -> each donation: health check + tests beside its bags, then its
//   history (Time | Decision | Patient | By; older ones fold away).
import { useState } from 'react';
import { useParams } from 'react-router';
import { CalendarClock, CheckCircle2, HeartHandshake, HeartPulse, Package, ShieldAlert, Syringe } from 'lucide-react';
import { fmt, fmtDate, useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { DonationJourney, Donor } from '../../lib/types';
import { bagFate } from '../../lib/words';
import { Back, Button, HistoryPanel, Meta, PageHeader, Panel, QueryView, Section } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { TestChips } from '../../components/TestChips';
import { BagFateList } from '../../components/BagFate';
import { HistoryTable, type HistoryRow } from '../../components/HistoryTable';
import { CollectBlood, EditDonor } from './DonorForms';

interface Journey { donor: Donor; donations: DonationJourney[]; history: HistoryRow[] }

export function DonorPage() {
  const { id } = useParams();
  const q = useApi<Journey>(`/donors/${id}`);
  return <QueryView q={q}>{(j) => <Journey j={j} />}</QueryView>;
}

function Journey({ j }: { j: Journey }) {
  const { desk, lab } = useRoles();
  const [collecting, setCollecting] = useState(false);
  const [editing, setEditing] = useState(false);
  const d = j.donor;
  const allBags = j.donations.flatMap((x) => x.bags);
  const count = (tone: string) => allBags.filter((b) => bagFate(b).tone === tone).length;

  return (
    <>
      <Back to="/donors">Donors</Back>
      <PageHeader icon={HeartHandshake} title={d.full_name}
        subtitle={<Eligibility d={d} />}
        actions={<>
          {desk && <Button onClick={() => setEditing(true)}>Change details</Button>}
          {lab && d.eligibility === 'ELIGIBLE' && d.ready === 'Y' && <Button variant="primary" onClick={() => setCollecting(true)}>Collect blood</Button>}
        </>}
        meta={<>
          <Meta label="Group"><span className="text-red-700">{d.blood_group ?? 'Not known yet'}</span></Meta>
          <Meta label="Sex">{d.sex === 'F' ? 'Female' : d.sex === 'M' ? 'Male' : 'Other'}</Meta>
          <Meta label="Born">{fmtDate(d.date_of_birth)}</Meta>
          <Meta label="NID"><span className="font-mono text-xs">{d.national_id}</span></Meta>
          {d.phone && <Meta label="Phone">{d.phone}</Meta>}
          <span className="mx-1 hidden w-px self-stretch bg-slate-200 sm:block" />
          <Meta label="Donations">{j.donations.length}</Meta>
          <Meta label="In stock"><span className="text-emerald-700">{count('good')}</span></Meta>
          <Meta label="Given"><span className="text-sky-700">{count('given')}</span></Meta>
          <Meta label="Withdrawn"><span className={count('bad') ? 'text-red-700' : ''}>{count('bad')}</span></Meta>
        </>} />

      <Section title="Donations" icon={Syringe} count={j.donations.length}>
        {j.donations.length === 0 && <div className="rounded-xl border border-slate-200 bg-white px-5 py-8 text-center text-sm text-slate-400">No donations yet.</div>}
        {j.donations.map((x, i) => (
          <div key={x.donation_id} className="space-y-3">
            <div className={`flex flex-wrap items-center justify-between gap-3 border-l-4 pl-3 ${x.status === 'FAILED' ? 'border-red-500' : x.status === 'PASSED' ? 'border-emerald-500' : 'border-sky-500'}`}>
              <span className="flex flex-wrap items-center gap-3">
                <span className="font-semibold">Donation {j.donations.length - i} · {fmtDate(x.collected_at)}</span>
                <span className="rounded-md bg-white px-1.5 py-0.5 font-mono text-xs text-slate-600 ring-1 ring-slate-200">{x.donation_code}</span>
                <StatusBadge status={x.status} />
              </span>
              <span className="text-xs text-slate-500">Collected by <b className="text-slate-700">{x.collected_by}</b></span>
            </div>
            <>
              <div className="grid gap-3 lg:grid-cols-2">
                <Panel title="Health check and tests" icon={HeartPulse} accent="emerald">
                  <dl className="grid grid-cols-3 gap-x-3 gap-y-1.5 text-sm">
                    {[['Volume', `${x.volume_ml} ml`], ['Hb', `${x.hemoglobin} g/dL`], ['Weight', `${x.weight_kg} kg`],
                      ['BP', `${x.bp_systolic}/${x.bp_diastolic}`], ['Pulse', `${x.pulse} /min`], ['Temp', `${x.temperature_c} °C`]].map(([k, v]) => (
                      <div key={k}><dt className="text-[11px] text-emerald-800/70">{k}</dt><dd className="font-semibold text-slate-800">{v}</dd></div>
                    ))}
                  </dl>
                  <div className="mt-3 border-t border-emerald-200/70 pt-3"><TestChips t={x.tests} /></div>
                  {x.testChanges.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {x.testChanges.map((c, k) => (
                        <li key={k} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                          <b>{c.test_name}</b> changed {c.old_result.toLowerCase()} → <b>{c.new_result.toLowerCase()}</b>
                          <span className="text-amber-700"> · {c.who} · {fmt(c.changed_at)}</span>
                          {c.reason && <span className="block text-xs italic">“{c.reason}”</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
                <Panel title="Bags: where the blood went" icon={Package} accent="red" className="[&>div:last-child]:p-0">
                  <BagFateList bags={x.bags} failed={x.status === 'FAILED'} />
                </Panel>
              </div>
              <HistoryPanel collapsible defaultOpen={i === 0} count={j.history.filter((h) => h.donation_id === x.donation_id).length}>
                <HistoryTable rows={j.history.filter((h) => h.donation_id === x.donation_id)} person="Patient" />
              </HistoryPanel>
            </>
          </div>
        ))}
      </Section>

      {collecting && <CollectBlood donor={d} open onClose={() => setCollecting(false)} />}
      {editing && <EditDonor donor={d} open onClose={() => setEditing(false)} />}
    </>
  );
}

/** Can this donor give blood today? One line under the name. */
function Eligibility({ d }: { d: Donor }) {
  const [Icon, cls, text] = d.eligibility !== 'ELIGIBLE'
    ? [ShieldAlert, 'text-red-700', 'Deferred: failed a test, cannot donate']
    : d.ready !== 'Y'
      ? [CalendarClock, 'text-slate-600', `Next donation ${d.next_donation}: too soon after the last one`]
      : [CheckCircle2, 'text-emerald-700', 'Can donate now: health check, then collect'];
  return <span className={`flex items-center gap-1.5 font-medium ${cls}`}><Icon className="size-4" />{text}</span>;
}
