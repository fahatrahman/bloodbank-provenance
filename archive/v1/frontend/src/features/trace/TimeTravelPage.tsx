// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/trace/TimeTravelPage.tsx
// Time travel, rebuilt from the audit trail (not Flashback):
//   - the whole stock as it stood at a past moment, next to today
//   - one record as it was at a past moment, and its full history
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { fmt, toIso, toLocalInput, useApi } from '../../lib/api';
import { StatusBadge } from '../../components/StatusBadge';
import { Button, Card, Empty, Field, QueryView, Table } from '../../components/ui';
import { Diff } from '../admin/AuditLogPage';

interface AsOf { barcode: string; type_code: string; blood_group: string; status_then: string; unit_then: string | null; status_now: string }
interface RecordHistory { history: { audit_id: number; changed_at: string; operation: string; action_name: string; who: string; reason: string | null; old_data: string | null; new_data: string | null }[]; snapshot?: Record<string, unknown> | null }

const hourAgo = () => toLocalInput(new Date(Date.now() - 10 * 60_000));

export function Stock() {
  const [at, setAt] = useState(hourAgo());
  const [applied, setApplied] = useState<string | null>(null);
  const q = useApi<AsOf[]>(applied ? `/trace/inventory-as-of?at=${encodeURIComponent(applied)}` : null);
  return (
    <Card padded={false} title={
      <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); setApplied(toIso(at)); }}>
        <Field label="Stock as it was at"><input className="input" type="datetime-local" step={1} value={at} onChange={(e) => setAt(e.target.value)} required /></Field>
        <Button type="submit" variant="primary">Show</Button>
      </form>}>
      {!applied ? <Empty>Pick a moment. Bags whose state has changed since are listed first.</Empty> : <QueryView q={q}>{(rows) => (
        <>
          <p className="px-5 py-3 text-sm text-slate-600">{rows.length} bags existed at {fmt(applied, true)}; <b>{rows.filter((r) => r.status_then !== r.status_now).length}</b> have changed state since.</p>
          <Table head={['Bag', 'Type', 'Group', 'Then', 'Fridge then', 'Now']} empty={rows.length === 0}>
            {rows.map((r) => (
              <tr key={r.barcode} className={r.status_then !== r.status_now ? 'bg-amber-50/50' : ''}>
                <td className="td"><Link className="mono font-medium text-red-700 hover:underline" to={`/trace/bag/${r.barcode}`}>{r.barcode}</Link></td>
                <td className="td">{r.type_code}</td>
                <td className="td">{r.blood_group}</td>
                <td className="td"><StatusBadge status={r.status_then} /></td>
                <td className="td">{r.unit_then ?? '-'}</td>
                <td className="td">{r.status_then !== r.status_now ? <StatusBadge status={r.status_now} /> : <span className="text-slate-400">same</span>}</td>
              </tr>
            ))}
          </Table>
        </>
      )}</QueryView>}
    </Card>
  );
}

const TABLES = ['DONORS', 'PATIENTS', 'DONATIONS', 'LAB_TESTS', 'BLOOD_COMPONENTS', 'TRANSFUSION_REQUESTS', 'CROSSMATCHES', 'TRANSFUSIONS', 'STAFF', 'STORAGE_UNITS'];

export function OneRecord() {
  // opened from the audit trail: ?table=...&row=... shows that record now
  const [params] = useSearchParams();
  const linked = params.get('table') && params.get('row')
    ? { table: params.get('table')!, row: params.get('row')!, at: toLocalInput(new Date(Date.now() + 60_000)) } : null;
  const [f, setF] = useState(linked ?? { table: 'DONORS', row: '', at: hourAgo() });
  const [applied, setApplied] = useState<typeof f | null>(linked);
  const q = useApi<RecordHistory>(applied ? `/trace/record?table=${applied.table}&row=${encodeURIComponent(applied.row)}&at=${encodeURIComponent(toIso(applied.at))}` : null);
  return (
    <Card padded={false} title={
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setApplied(f); }}>
        <Field label="Table"><select className="input" value={f.table} onChange={(e) => setF({ ...f, table: e.target.value })}>{(TABLES.includes(f.table) ? TABLES : [f.table, ...TABLES]).map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Record id"><input className="input w-28" value={f.row} onChange={(e) => setF({ ...f, row: e.target.value })} required /></Field>
        <Field label="As it was at"><input className="input" type="datetime-local" step={1} value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} required /></Field>
        <Button type="submit" variant="primary">Show</Button>
      </form>}>
      {!applied ? <Empty>Try DONORS #7 (phone corrected by the admin) or DONORS #13 (deleted).</Empty> : <QueryView q={q}>{(d) => (
        <div className="grid gap-6 p-5 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold">{applied.table} #{applied.row} at {fmt(toIso(applied.at), true)}</h3>
            {d.snapshot ? <div className="rounded-lg border border-slate-200"><Diff oldData={null} newData={JSON.stringify(d.snapshot)} /></div>
              : <p className="text-sm text-slate-500">The record did not exist at that moment (not created yet, or already deleted).</p>}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Every change</h3>
            <ol className="space-y-3">
              {d.history.map((h) => (
                <li key={h.audit_id} className="rounded-lg border border-slate-200">
                  <div className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">
                    <b>{h.operation}</b> · {fmt(h.changed_at, true)} · {h.action_name?.replace(/_/g, ' ').toLowerCase()} · {h.who}{h.reason && <> · “{h.reason}”</>}
                  </div>
                  {h.operation === 'UPDATE' && <Diff oldData={h.old_data} newData={h.new_data} />}
                </li>
              ))}
            </ol>
            {d.history.length === 0 && <p className="text-sm text-slate-500">No changes recorded for this record.</p>}
          </div>
        </div>
      )}</QueryView>}
    </Card>
  );
}

// Now a tab of the Tracing page; old links still work.
export function TimeTravelPage() {
  return <Navigate to="/trace/people?tab=past" replace />;
}
