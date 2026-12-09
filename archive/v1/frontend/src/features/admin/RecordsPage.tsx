// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/admin/RecordsPage.tsx
// Admin corrections: change one field of a record, delete a record, or force
// a state the rules do not allow. Each needs a reason, and each keeps the
// old values in the audit trail (a deleted row can still be read back).
import { useState } from 'react';
import { api, fmt, useAction, useApi } from '../../lib/api';
import { Diff } from './AuditLogPage';
import { ReasonDialog } from '../../components/ReasonDialog';
import { Button, Card, Field, PageHeader, QueryView } from '../../components/ui';

const TABLES = ['DONORS', 'PATIENTS', 'DONATIONS', 'BLOOD_COMPONENTS', 'TRANSFUSION_REQUESTS', 'STAFF', 'STORAGE_UNITS', 'FACILITIES'];
interface History { audit_id: number; changed_at: string; operation: string; action_name: string; acting_role: string; who: string; reason: string | null; old_data: string | null; new_data: string | null }

function Corrector() {
  const [table, setTable] = useState('DONORS');
  const [rowInput, setRowInput] = useState('');
  const [row, setRow] = useState('');
  const [column, setColumn] = useState('');
  const [value, setValue] = useState('');
  const [dialog, setDialog] = useState<'correct' | 'delete' | null>(null);
  const columns = useApi<{ column_name: string; data_type: string }[]>(`/admin/records/columns?table=${table}`);
  const hist = useApi<{ history: History[] }>(row ? `/trace/record?table=${table}&row=${encodeURIComponent(row)}` : null);
  const h = hist.data?.history ?? [];
  const last = h[h.length - 1];
  const current: Record<string, unknown> | null = last && last.operation !== 'DELETE' && last.new_data ? JSON.parse(last.new_data) : null;
  const editable = (columns.data ?? []).slice(1);
  const correct = useAction((reason: string) => api.post('/admin/records/correct', { table, rowId: Number(row), column, value, reason }), 'Record corrected');
  const remove = useAction((reason: string) => api.post('/admin/records/delete', { table, rowId: Number(row), reason }), 'Record deleted (its last values stay in the audit trail)');

  return (
    <Card title="Correct or delete a record" subtitle="States, barcodes, passwords and eligibility cannot be typed in here: they have their own actions.">
      <form className="mb-5 grid grid-cols-2 items-end gap-4 lg:grid-cols-4" onSubmit={(e) => { e.preventDefault(); setRow(rowInput.trim()); setColumn(''); }}>
        <Field label="Table">
          <select className="input" value={table} onChange={(e) => { setTable(e.target.value); setRow(''); setColumn(''); }}>{TABLES.map((t) => <option key={t}>{t}</option>)}</select>
        </Field>
        <Field label="Record id"><input className="input" value={rowInput} onChange={(e) => setRowInput(e.target.value)} required inputMode="numeric" /></Field>
        <Button type="submit" variant="primary">Open</Button>
      </form>
      {row && <QueryView q={hist}>{() => h.length === 0
        ? <p className="text-sm text-slate-500">No record {table} #{row} in the audit trail.</p>
        : (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold">{current ? 'Current values' : 'This record was deleted. Its last values:'}</h3>
              <div className="rounded-lg border border-slate-200"><Diff oldData={null} newData={current ? last.new_data : last.old_data} /></div>
            </div>
            <div className="space-y-4">
              {current && (
                <form className="space-y-4 rounded-lg border border-slate-200 p-4" onSubmit={(e) => { e.preventDefault(); if (column) setDialog('correct'); }}>
                  <h3 className="text-sm font-semibold">Change one field</h3>
                  <Field label="Field">
                    <select className="input" value={column} required onChange={(e) => {
                      setColumn(e.target.value);
                      const v = current[e.target.value];
                      setValue(v === null || v === undefined ? '' : String(v));
                    }}>
                      <option value="">Choose…</option>
                      {editable.map((c) => <option key={c.column_name} value={c.column_name}>{c.column_name.toLowerCase()} ({c.data_type.toLowerCase()})</option>)}
                    </select>
                  </Field>
                  <Field label="New value" hint="Dates as YYYY-MM-DD. Empty = no value."><input className="input" value={value} onChange={(e) => setValue(e.target.value)} disabled={!column} /></Field>
                  <div className="flex justify-between">
                    <Button type="button" variant="danger" onClick={() => setDialog('delete')}>Delete record</Button>
                    <Button type="submit" variant="primary" disabled={!column}>Save correction</Button>
                  </div>
                </form>
              )}
              <div>
                <h3 className="mb-2 text-sm font-semibold">History of this record</h3>
                <ol className="space-y-2 text-sm">
                  {h.map((x) => (
                    <li key={x.audit_id} className="rounded-md border border-slate-200 px-3 py-2">
                      <span className="font-medium">{x.operation.toLowerCase()}</span> · {x.action_name?.replace(/_/g, ' ').toLowerCase()} · {x.who}
                      <span className="block text-xs text-slate-500">{fmt(x.changed_at, true)}{x.reason && <> · “{x.reason}”</>}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        )}</QueryView>}
      <ReasonDialog open={dialog === 'correct'} title={`Correct ${table} #${row}`} confirmLabel="Save correction" busy={correct.isPending}
        description={<>Set <b>{column.toLowerCase()}</b> to <b>{value || '(empty)'}</b>. The old value stays in the audit trail.</>}
        onClose={() => setDialog(null)} onConfirm={(reason) => correct.mutateAsync(reason).then(() => setDialog(null))} />
      <ReasonDialog open={dialog === 'delete'} title={`Delete ${table} #${row}`} tone="danger" confirmLabel="Delete" busy={remove.isPending}
        description="The row is removed from the table. Rows that other records still point to cannot be deleted."
        onClose={() => setDialog(null)} onConfirm={(reason) => remove.mutateAsync(reason).then(() => setDialog(null))} />
    </Card>
  );
}

function Override() {
  const [f, setF] = useState({ entity: 'COMPONENT', entityId: '', status: '' });
  const [open, setOpen] = useState(false);
  const save = useAction((reason: string) => api.post('/admin/status-override', { ...f, entityId: Number(f.entityId), reason }), 'State changed (flagged as an override)');
  const states: Record<string, string[]> = {
    COMPONENT: ['QUARANTINED', 'AVAILABLE', 'RESERVED', 'ISSUED', 'TRANSFUSED', 'RECALLED', 'DISCARDED', 'EXPIRED', 'PROCESSED'],
    DONATION: ['REGISTERED', 'COLLECTED', 'SEPARATED', 'CLEARED', 'REJECTED', 'DISCARDED'],
    REQUEST: ['REQUESTED', 'SAMPLE_COLLECTED', 'CROSSMATCHING', 'APPROVED', 'NO_MATCH', 'ISSUED', 'DELIVERED', 'COMPLETED', 'CANCELLED'],
  };
  return (
    <Card title="Force a state" subtitle="For mistakes the normal rules cannot undo. It is marked as an override everywhere it is shown.">
      <form className="grid grid-cols-2 items-end gap-4 lg:grid-cols-4" onSubmit={(e) => { e.preventDefault(); setOpen(true); }}>
        <Field label="What">
          <select className="input" value={f.entity} onChange={(e) => setF({ ...f, entity: e.target.value, status: '' })}>
            <option value="COMPONENT">Bag</option><option value="DONATION">Donation</option><option value="REQUEST">Request</option>
          </select>
        </Field>
        <Field label="Id"><input className="input" value={f.entityId} onChange={(e) => setF({ ...f, entityId: e.target.value })} required inputMode="numeric" /></Field>
        <Field label="New state">
          <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} required>
            <option value="">Choose…</option>{states[f.entity].map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Button type="submit" variant="warning">Force state</Button>
      </form>
      <ReasonDialog open={open} title="Force a state" tone="warning" confirmLabel="Force" busy={save.isPending}
        description={<>{f.entity.toLowerCase()} #{f.entityId} becomes <b>{f.status}</b>. Cascades still run (for example a discarded bag's request is re-opened).</>}
        onClose={() => setOpen(false)} onConfirm={(reason) => save.mutateAsync(reason).then(() => setOpen(false))} />
    </Card>
  );
}

export function RecordsPage() {
  return (
    <>
      <PageHeader title="Fix a record" subtitle="For mistakes. Every fix needs a reason and keeps the old values in the change history."
        can={['change one field of a record', 'delete a record', 'force a state the normal rules do not allow']} />
      <div className="space-y-6"><Corrector /><Override /></div>
    </>
  );
}
