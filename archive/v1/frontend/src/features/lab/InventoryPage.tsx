// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/lab/InventoryPage.tsx
// Bags in stock. The lab can move a bag, pool platelets, split a bag, and
// take back its own clearance: quarantine a bag (or recall an issued one).
// Only the admin can discard a bag or release it from quarantine.
import { useState } from 'react';
import { Link } from 'react-router';
import { api, fmt, useAction, useApi } from '../../lib/api';
import type { Bag, Lookups } from '../../lib/types';
import { StatusBadge } from '../../components/StatusBadge';
import { pretty } from '../../lib/words';
import { ReasonDialog } from '../../components/ReasonDialog';
import { QuarantineDialog } from '../../components/QuarantineDialog';
import { ChangesSection } from '../../components/ChangeList';
import { Button, Card, Empty, Field, Modal, PageHeader, QueryView } from '../../components/ui';

type Dialog = { kind: 'quarantine' | 'move' | 'split'; bag: Bag } | { kind: 'pool' } | null;

export function InventoryPage() {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [unitId, setUnitId] = useState('');
  const [parts, setParts] = useState('2');
  const [open, setOpen] = useState<number | null>(null);
  const params = new URLSearchParams({ ...(status && { status }), ...(type && { type }) }).toString();
  const q = useApi<Bag[]>(`/lab/inventory${params ? `?${params}` : ''}`);
  const lookups = useApi<Lookups>('/lookups');
  const platelets = useApi<Bag[]>(dialog?.kind === 'pool' ? '/lab/inventory?status=AVAILABLE&type=PLATELETS' : null).data ?? [];
  const close = () => setDialog(null);

  const move = useAction((b: { id: number; unitId: number; reason: string }) =>
    api.post(`/lab/components/${b.id}/move`, { unitId: b.unitId, reason: b.reason || undefined }), 'Bag moved (custody log updated)');
  const split = useAction((b: { id: number; parts: number }) => api.post(`/lab/components/${b.id}/split`, { parts: b.parts }), 'Bag split');
  const pool = useAction(() => api.post<{ componentId: number }>('/lab/components/pool', { barcodes: picked }), 'Pooled bag created');

  return (
    <>
      <PageHeader title="Blood stock" subtitle="Click a bag to see where it is, when it expires and what you can do with it."
        actions={<Button onClick={() => { setPicked([]); setDialog({ kind: 'pool' }); }}>Pool platelets</Button>} />
      <Card padded={false} title={
        <div className="flex flex-wrap gap-2">
          <select className="input w-40" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="State">
            <option value="">Every state</option>
            {['QUARANTINED', 'AVAILABLE', 'RESERVED', 'ISSUED', 'RECALLED'].map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
          </select>
          <select className="input w-36" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
            <option value="">Every type</option>
            {['RBC', 'PLASMA', 'PLATELETS', 'CRYO'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>}>
        <QueryView q={q}>{(rows) => rows.length === 0 ? <Empty>No bags.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((b) => {
              const isOpen = open === b.component_id;
              return (
                <li key={b.component_id} className={isOpen ? 'bg-slate-50/70' : ''}>
                  <button onClick={() => setOpen(isOpen ? null : b.component_id)} aria-expanded={isOpen}
                    className="grid w-full grid-cols-[1rem_minmax(0,1fr)_7rem_auto] items-center gap-3 px-5 py-2.5 text-left hover:bg-slate-50">
                    <span className={`text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`}>›</span>
                    <span className="mono truncate font-medium">{b.barcode}</span>
                    <span className="text-sm text-slate-600">{b.type_code} <b className="text-slate-900">{b.blood_group}</b></span>
                    <StatusBadge status={b.status} />
                  </button>
                  {isOpen && (
                    <div className="space-y-3 border-t border-slate-100 px-5 py-3 pl-12 text-sm">
                      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1">
                        <dt className="text-slate-500">Where</dt><dd>{b.unit_code ? `Fridge ${b.unit_code}, ${b.facility_name}` : b.facility_name}</dd>
                        <dt className="text-slate-500">Expires</dt><dd className={b.days_left < 3 ? 'font-medium text-red-700' : ''}>{fmt(b.expires_at)} ({Math.max(0, Math.floor(b.days_left))} days left)</dd>
                        <dt className="text-slate-500">Volume</dt><dd>{b.volume_ml} ml</dd>
                      </dl>
                      <div className="flex flex-wrap items-center gap-2">
                        {['QUARANTINED', 'AVAILABLE', 'RESERVED'].includes(b.status) && <Button size="sm" onClick={() => { setUnitId(''); setDialog({ kind: 'move', bag: b }); }}>Move to another fridge</Button>}
                        {b.status === 'AVAILABLE' && <Button size="sm" onClick={() => setDialog({ kind: 'split', bag: b })}>Split</Button>}
                        {['AVAILABLE', 'RESERVED'].includes(b.status) && <Button size="sm" variant="warning" onClick={() => setDialog({ kind: 'quarantine', bag: b })}>Quarantine</Button>}
                        {b.status === 'ISSUED' && <Button size="sm" variant="danger" onClick={() => setDialog({ kind: 'quarantine', bag: b })}>Recall from the ward</Button>}
                        {['QUARANTINED', 'RECALLED'].includes(b.status) && <span className="text-xs text-slate-500">Waiting for the admin to release or discard it.</span>}
                        <Link className="ml-auto text-xs font-medium text-red-700 hover:underline" to={`/trace/bag/${b.barcode}`}>Full history →</Link>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}</QueryView>
      </Card>
      <ChangesSection title="Changes to bags" hint="Every state change and every move between fridges, newest first. Click to open."
        kinds={[{ kind: 'bags', label: 'State changes' }, { kind: 'moves', label: 'Moves' }]} />

      {dialog && dialog.kind === 'quarantine' && <QuarantineDialog bag={dialog.bag} onClose={close} />}
      {dialog && dialog.kind === 'move' && (
        <ReasonDialog open optional title={`Move ${dialog.bag.barcode}`} confirmLabel="Move" busy={move.isPending} onClose={close}
          onConfirm={(reason) => unitId && move.mutateAsync({ id: dialog.bag.component_id, unitId: Number(unitId), reason }).then(close)}>
          <Field label="To storage unit">
            <select className="input" value={unitId} onChange={(e) => setUnitId(e.target.value)} required>
              <option value="">Choose…</option>
              {lookups.data?.units.filter((u) => u.unit_code !== dialog.bag.unit_code).map((u) => (
                <option key={u.unit_id} value={u.unit_id}>{u.unit_code} · {u.unit_type.toLowerCase().replace('_', ' ')} ({u.min_temp_c} to {u.max_temp_c} °C) · {u.facility_name}</option>
              ))}
            </select>
          </Field>
        </ReasonDialog>
      )}
      <Modal open={dialog?.kind === 'split'} title={dialog?.kind === 'split' ? `Split ${dialog.bag.barcode}` : ''} onClose={close}>
        {dialog?.kind === 'split' && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); split.mutateAsync({ id: dialog.bag.component_id, parts: Number(parts) }).then(close).catch(() => {}); }}>
            <p className="text-sm text-slate-600">For small patients: the bag becomes PROCESSED and {parts} child bags of {Math.floor(dialog.bag.volume_ml / Number(parts))} ml are made, each traceable to this one.</p>
            <Field label="Parts"><select className="input" value={parts} onChange={(e) => setParts(e.target.value)}>{[2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></Field>
            <div className="flex justify-end"><Button type="submit" variant="primary" busy={split.isPending}>Split</Button></div>
          </form>
        )}
      </Modal>
      <Modal open={dialog?.kind === 'pool'} title="Pool platelets" onClose={close}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Tick 2 to 6 platelet bags of the same group, in the same facility. They become one adult dose that can be traced back to every donor.</p>
          <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {platelets.length === 0 ? <Empty>No platelet bags in stock.</Empty> : platelets.map((b) => (
              <label key={b.barcode} className="flex items-center gap-3 px-3 py-2 text-sm">
                <input type="checkbox" className="accent-red-700" checked={picked.includes(b.barcode)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, b.barcode] : picked.filter((x) => x !== b.barcode))} />
                <span className="mono flex-1">{b.barcode}</span><b>{b.blood_group}</b><span className="text-xs text-slate-500">{b.unit_code}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-end"><Button variant="primary" busy={pool.isPending} disabled={picked.length < 2}
            onClick={() => pool.mutateAsync().then(() => { setPicked([]); close(); }).catch(() => {})}>Create pooled bag ({picked.length})</Button></div>
        </div>
      </Modal>
    </>
  );
}
