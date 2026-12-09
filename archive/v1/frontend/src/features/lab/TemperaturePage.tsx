// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/lab/TemperaturePage.tsx
// Fridges and freezers. A reading outside the safe range quarantines every
// bag that was inside at that moment (worked out from the custody log, so a
// late logger reading still finds bags that have since moved on).
import { useState } from 'react';
import { api, fmt, toIso, toLocalInput, useAction, useApi } from '../../lib/api';
import type { Reading, Unit } from '../../lib/types';
import { StatusBadge } from '../../components/StatusBadge';
import { Button, Card, Field, PageHeader, QueryView, Table } from '../../components/ui';

export function TemperaturePage() {
  const units = useApi<Unit[]>('/lab/units', 30_000);
  const [unitId, setUnitId] = useState<number | null>(null);
  const [temp, setTemp] = useState('');
  const [at, setAt] = useState('');
  const readings = useApi<Reading[]>(unitId ? `/lab/units/${unitId}/readings` : null);
  const unit = units.data?.find((u) => u.unit_id === unitId);
  const save = useAction(() => api.post('/lab/temperature', { unitId, temperature: Number(temp), readingTime: at ? toIso(at) : undefined }),
    'Reading saved. Out of range readings quarantine the bags that were inside.');
  const out = (u: Unit) => u.last_temp !== null && (u.last_temp < u.min_temp_c || u.last_temp > u.max_temp_c);
  return (
    <>
      <PageHeader title="Fridges" subtitle="A reading outside the safe range quarantines every bag that was inside at that moment, automatically."
        can={['record a temperature now', 'record a late logger reading with its real time']} />
      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3" padded={false} title="Storage units">
          <QueryView q={units}>{(rows) => (
            <Table head={['Unit', 'Type', 'Safe range', 'Last reading', 'Bags', 'State']}>
              {rows.map((u) => (
                <tr key={u.unit_id} onClick={() => setUnitId(u.unit_id)}
                  className={`cursor-pointer ${unitId === u.unit_id ? 'bg-red-50/60' : 'hover:bg-slate-50'}`}>
                  <td className="td mono font-medium">{u.unit_code}</td>
                  <td className="td text-xs">{u.unit_type.replace('_', ' ').toLowerCase()}<br /><span className="text-slate-500">{u.facility_name}</span></td>
                  <td className="td whitespace-nowrap">{u.min_temp_c} to {u.max_temp_c} °C</td>
                  <td className={`td whitespace-nowrap ${out(u) ? 'font-semibold text-red-700' : ''}`}>
                    {u.last_temp === null ? '-' : `${u.last_temp} °C`}<span className="block text-xs font-normal text-slate-500">{fmt(u.last_reading)}</span>
                  </td>
                  <td className="td">{u.bags_in_stock}</td>
                  <td className="td"><StatusBadge status={u.unit_status} /></td>
                </tr>
              ))}
            </Table>
          )}</QueryView>
        </Card>
        <div className="space-y-6 xl:col-span-2">
          <Card title={unit ? `Record a reading for ${unit.unit_code}` : 'Record a reading'}>
            {!unit ? <p className="text-sm text-slate-500">Choose a unit on the left.</p> : (
              <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: () => { setTemp(''); setAt(''); } }); }}>
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Temperature (°C)" hint={`Safe: ${unit.min_temp_c} to ${unit.max_temp_c} °C`}>
                    <input className="input" type="number" step="0.1" value={temp} onChange={(e) => setTemp(e.target.value)} required />
                  </Field>
                  <Field label="Time of the reading" hint="Empty = now">
                    <input className="input" type="datetime-local" value={at} max={toLocalInput(new Date())} onChange={(e) => setAt(e.target.value)} />
                  </Field>
                </div>
                <div className="flex justify-end"><Button type="submit" variant="primary" busy={save.isPending}>Save reading</Button></div>
              </form>
            )}
          </Card>
          {unit && (
            <Card title="Recent readings" padded={false}>
              <QueryView q={readings}>{(rows) => (
                <Table head={['Time', '°C', 'Source']} empty={rows.length === 0}>
                  {rows.map((r) => (
                    <tr key={r.reading_id}>
                      <td className="td whitespace-nowrap">{fmt(r.reading_time)}</td>
                      <td className={`td ${r.out_of_range === 'Y' ? 'font-semibold text-red-700' : ''}`}>{r.temperature_c}</td>
                      <td className="td text-xs text-slate-500">{r.reading_source.toLowerCase()}{r.recorded_by && `, ${r.recorded_by}`}</td>
                    </tr>
                  ))}
                </Table>
              )}</QueryView>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
