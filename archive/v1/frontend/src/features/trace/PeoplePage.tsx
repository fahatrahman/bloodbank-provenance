// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/trace/PeoplePage.tsx
// Look-back: a donor turns out to be infected - every bag ever made from
// their blood, through splits and pools, and where each one is now.
// Trace-back: a patient reacts - every donor whose blood they received.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { OneRecord, Stock } from './TimeTravelPage';
import { fmt, useApi } from '../../lib/api';
import type { Donor, Patient } from '../../lib/types';
import { StatusBadge } from '../../components/StatusBadge';
import { Card, Empty, Field, PageHeader, QueryView, Table, Tabs } from '../../components/ui';

interface Look { donation_code: string; depth: number; made_from: string | null; barcode: string; type_code: string; status: string; now_with: string }
interface Trace { transfused_bag: string; transfused_at: string; is_emergency: string; source_bag: string; steps_back: number; donation_code: string; collected_at: string; donor: string; donor_group: string; donor_status_now: string }

function Lookback() {
  const donors = useApi<Donor[]>('/donors');
  const [id, setId] = useState('');
  const q = useApi<Look[]>(id ? `/trace/donor/${id}/lookback` : null);
  return (
    <Card title={<Field label="Donor"><select className="input w-96" value={id} onChange={(e) => setId(e.target.value)}>
      <option value="">Choose a donor…</option>
      {donors.data?.map((d) => <option key={d.donor_id} value={d.donor_id}>{d.full_name} · {d.national_id} · {d.eligibility_status.toLowerCase().replace('_', ' ')}</option>)}
    </select></Field>} padded={false}>
      {!id ? <Empty>Choose a donor to see every bag made from their blood.</Empty> : <QueryView q={q}>{(rows) => (
        <Table head={['Donation', 'Bag', 'Made from', 'Type', 'Status now', 'Where it is now']} empty={rows.length === 0}>
          {rows.map((r) => (
            <tr key={r.barcode} className={r.status === 'TRANSFUSED' ? 'bg-red-50/50' : ''}>
              <td className="td mono">{r.donation_code}</td>
              <td className="td" style={{ paddingLeft: `${0.75 + (r.depth - 1) * 1.25}rem` }}>
                {r.depth > 1 && <span className="text-slate-400">└ </span>}
                <Link className="mono font-medium text-red-700 hover:underline" to={`/trace/bag/${r.barcode}`}>{r.barcode}</Link>
              </td>
              <td className="td mono text-slate-500">{r.made_from ?? '-'}</td>
              <td className="td">{r.type_code}</td>
              <td className="td"><StatusBadge status={r.status} /></td>
              <td className={`td ${r.status === 'TRANSFUSED' ? 'font-semibold text-red-800' : ''}`}>{r.now_with}</td>
            </tr>
          ))}
        </Table>
      )}</QueryView>}
    </Card>
  );
}

function Traceback() {
  const patients = useApi<Patient[]>('/patients');
  const [id, setId] = useState('');
  const q = useApi<Trace[]>(id ? `/trace/patient/${id}/traceback` : null);
  return (
    <Card title={<Field label="Patient"><select className="input w-96" value={id} onChange={(e) => setId(e.target.value)}>
      <option value="">Choose a patient…</option>
      {patients.data?.map((p) => <option key={p.patient_id} value={p.patient_id}>{p.full_name} · {p.hospital_no}</option>)}
    </select></Field>} padded={false}>
      {!id ? <Empty>Choose a patient to see every donor whose blood they received.</Empty> : <QueryView q={q}>{(rows) => (
        <Table head={['Bag given', 'When', 'Came from', 'Donation', 'Donor', 'Donor now']} empty={rows.length === 0}>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="td"><Link className="mono font-medium text-red-700 hover:underline" to={`/trace/bag/${r.transfused_bag}`}>{r.transfused_bag}</Link>
                {r.is_emergency === 'Y' && <span className="ml-2"><StatusBadge status="EMERGENCY" /></span>}</td>
              <td className="td whitespace-nowrap">{fmt(r.transfused_at)}</td>
              <td className="td mono">{r.source_bag}{r.steps_back > 1 && <span className="text-xs text-slate-500"> ({r.steps_back} steps back)</span>}</td>
              <td className="td mono">{r.donation_code} <span className="block text-xs text-slate-500">{fmt(r.collected_at)}</span></td>
              <td className="td font-medium">{r.donor} <span className="text-xs text-slate-500">{r.donor_group}</span></td>
              <td className="td"><StatusBadge status={r.donor_status_now} /></td>
            </tr>
          ))}
        </Table>
      )}</QueryView>}
    </Card>
  );
}

type Tab = 'donor' | 'patient' | 'past' | 'record';
const TABS: { value: Tab; label: string; question: string; explain: string }[] = [
  { value: 'donor', label: 'From a donor', question: 'A donor turned out to be infected. Which patients got their blood?',
    explain: 'Lists every bag ever made from the donor’s blood, including bags made by splitting or pooling, and where each one is now. Rows in red were given to a patient.' },
  { value: 'patient', label: 'From a patient', question: 'A patient had a reaction. Whose blood did they receive?',
    explain: 'Lists every bag the patient received and follows each one back to the donors it came from.' },
  { value: 'past', label: 'Stock at a past time', question: 'What did the stock look like at a moment in the past?',
    explain: 'Rebuilds every bag’s state and fridge at the chosen moment from the change history, next to its state today.' },
  { value: 'record', label: 'A record over time', question: 'What did one record look like before it was changed?',
    explain: 'Shows a record as it was at a chosen moment and every change made to it since, with who and why.' },
];

export function PeoplePage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.value === params.get('tab'))?.value ?? 'donor') as Tab;
  const t = TABS.find((x) => x.value === tab)!;
  return (
    <>
      <PageHeader title="Tracing" subtitle="Answers to the questions an investigation asks. Everything here only reads the records." can={[]} />
      <div className="mb-4"><Tabs value={tab} onChange={(v) => setParams({ tab: v }, { replace: true })} options={TABS} /></div>
      <div className="mb-4 rounded-lg border-l-4 border-red-600 bg-white px-4 py-3 shadow-xs">
        <p className="font-medium text-slate-900">{t.question}</p>
        <p className="mt-0.5 text-sm text-slate-600">{t.explain}</p>
      </div>
      {tab === 'donor' && <Lookback />}
      {tab === 'patient' && <Traceback />}
      {tab === 'past' && <Stock />}
      {tab === 'record' && <OneRecord />}
    </>
  );
}
