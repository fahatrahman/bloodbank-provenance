// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/bags/BagsPage.tsx
// Blood bags by where they are, and the fridges they are kept in.
import { Package } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, fmt, useAction, useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { Bag, Unit } from '../../lib/types';
import { COMPONENT } from '../../lib/words';
import { Button, Card, Field, Modal, PageHeader, QueryView, Table, Tabs } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';

const VIEWS = {
  stock: { label: 'In stock', status: 'IN_STOCK,RESERVED' },
  held: { label: 'Quarantined / recalled', status: 'QUARANTINED,RECALLED' },
  testing: { label: 'Waiting for tests', status: 'IN_TESTING' },
  gone: { label: 'Used or gone', status: 'ISSUED,TRANSFUSED,DISCARDED,EXPIRED' },
} as const;
type View = keyof typeof VIEWS;

export function BagsPage() {
  const navigate = useNavigate();
  const [view, setView] = useState<View>('stock');
  const bags = useApi<Bag[]>(`/bags?status=${VIEWS[view].status}`);
  return (
    <>
      <PageHeader icon={Package} title="Blood bags" />
      <Fridges />
      <Card padded={false} className="mt-5"
        title={<Tabs value={view} onChange={setView} options={(Object.keys(VIEWS) as View[]).map((v) => ({ value: v, label: VIEWS[v].label }))} />}>
        <QueryView q={bags}>{(list) => (
          <Table head={['Bag', 'Kind', 'Group', 'Status', view === 'gone' ? 'Patient' : 'Fridge', view === 'held' ? 'Why' : 'Use by', 'Donor']} empty={list.length === 0}>
            {list.map((b) => (
              <tr key={b.bag_id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/bags/${b.bag_id}`)}>
                <td className="td mono">{b.barcode}</td>
                <td className="td">{COMPONENT[b.component]}</td>
                <td className="td font-medium">{b.blood_group ?? '?'}</td>
                <td className="td"><StatusBadge status={b.status} /></td>
                <td className="td">{view === 'gone' ? (b.patient_name ?? '-') : (b.unit_code ?? '-')}</td>
                <td className="td">
                  {view === 'held'
                    ? <span className="text-slate-600 italic">{b.last_reason ?? '-'}</span>
                    : <span className={Number(b.days_left) < 3 ? 'font-medium text-red-700' : ''}>{fmt(b.expires_at).slice(0, 11)}</span>}
                </td>
                <td className="td text-slate-600">{b.donor_name}</td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
      </Card>
    </>
  );
}

function Fridges() {
  const { lab } = useRoles();
  const units = useApi<Unit[]>('/units', 30_000);
  const [reading, setReading] = useState<Unit | null>(null);
  return (
    <>
      <QueryView q={units}>{(list) => (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {list.map((u) => {
            const bad = u.last_temp_c != null && (u.last_temp_c < u.min_temp_c || u.last_temp_c > u.max_temp_c);
            return (
              <div key={u.unit_id} className={`rounded-xl border bg-white px-4 py-3 shadow-xs ${bad ? 'border-red-300 ring-1 ring-red-200' : 'border-slate-200'}`}>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{u.unit_code}</span>
                  <span className={`text-lg font-semibold tabular-nums ${bad ? 'text-red-700' : 'text-slate-800'}`}>{u.last_temp_c ?? '-'} °C</span>
                </div>
                <div className="text-xs text-slate-500">{u.unit_name} · safe {u.min_temp_c} to {u.max_temp_c} °C · {u.bags} bag(s)</div>
                {lab && <button onClick={() => setReading(u)} className="mt-1 text-xs font-medium text-red-700 hover:underline">Record temperature</button>}
              </div>
            );
          })}
        </div>
      )}</QueryView>
      {reading && <TemperatureDialog unit={reading} onClose={() => setReading(null)} />}
    </>
  );
}

function TemperatureDialog({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const [temp, setTemp] = useState('');
  const save = useAction(() => api.post(`/lab/units/${unit.unit_id}/temperature`, { temp }), 'Temperature recorded');
  return (
    <Modal open title={`${unit.unit_code} temperature`} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await save.mutateAsync(); onClose(); }}>
        <Field label="Reading (°C)" hint={`Safe range ${unit.min_temp_c} to ${unit.max_temp_c} °C. Outside it, every bag inside is quarantined.`}>
          <input type="number" step="0.1" className="input" value={temp} onChange={(e) => setTemp(e.target.value)} required />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
