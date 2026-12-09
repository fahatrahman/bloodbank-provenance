// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/Receipt.tsx
// The receipt the front desk hands over when blood is requested. The blood
// is free: the patient pays per bag for the 6 screening tests and for
// processing the component. Amounts come from the price list frozen in the
// payment (PAYMENTS.LINES), so a later price change never alters a receipt.
import { Droplet, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { fmt } from '../lib/api';
import { cn } from '../lib/utils';
import { COMPONENT, tk } from '../lib/words';
import type { Payment } from '../lib/types';
import { Button } from './ui';

const STATUS = {
  PAID: ['Paid', 'bg-emerald-600 text-white'],
  REFUNDED: ['Refunded', 'bg-sky-600 text-white'],
  NOT_REFUNDED: ['Cancelled · not refunded', 'bg-slate-600 text-white'],
} as const;

export function PaymentBadge({ p }: { p: Payment }) {
  const [word, cls] = STATUS[p.status];
  return <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', cls)}>{word}</span>;
}

export function Receipt({ p, actions }: { p: Payment; actions?: ReactNode }) {
  const row = 'flex justify-between gap-4 py-1';
  return (
    <div className="receipt-print overflow-hidden rounded-xl border border-slate-200 bg-white text-sm">
      <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-red-700 to-red-600 px-5 py-3 text-white">
        <span className="flex items-center gap-2 font-semibold"><Droplet className="size-4 fill-white" />Blood Bank · Receipt</span>
        <span className="font-mono text-xs">{p.receipt_no}</span>
      </div>
      <div className="space-y-4 px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="font-semibold text-slate-900">{p.patient_name}</div>
            <div className="text-xs text-slate-500">{p.hospital_no}{p.ward ? ` · ${p.ward}` : ''} · Request #{p.request_id}</div>
          </div>
          <PaymentBadge p={p} />
        </div>

        <div>
          <div className="mb-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">Per bag of {COMPONENT[p.component]?.toLowerCase()}</div>
          <div className="divide-y divide-dashed divide-slate-200">
            {p.lines.tests.map((t) => <div key={t.item} className={row}><span className="text-slate-600">{t.item}</span><span className="tabular-nums">{tk(t.amount)}</span></div>)}
            <div className={row}><span className="text-slate-600">{p.lines.processing.item}</span><span className="tabular-nums">{tk(p.lines.processing.amount)}</span></div>
            <div className={cn(row, 'font-medium')}><span>Per bag (tests {tk(p.test_charge)} + processing {tk(p.process_charge)})</span><span className="tabular-nums">{tk(Number(p.test_charge) + Number(p.process_charge))}</span></div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg bg-slate-900 px-4 py-2.5 text-white">
          <span>{p.units} bag{p.units > 1 ? 's' : ''} × {tk(Number(p.test_charge) + Number(p.process_charge))}</span>
          <span className="text-lg font-semibold tabular-nums">{tk(p.total_amount)}</span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
          <div>Paid {fmt(p.paid_at)}<div className="text-slate-700">to {p.paid_by}</div></div>
          {p.settled_at && <div>{p.status === 'REFUNDED' ? 'Refunded' : 'Cancelled'} {fmt(p.settled_at)}<div className="text-slate-700">by {p.settled_by}{p.settle_note ? `: “${p.settle_note}”` : ''}</div></div>}
        </div>
        <p className="text-[11px] text-slate-400">The blood is free. You pay for the screening tests and processing only, per bag asked for; extra crossmatch tries are free.
          Cancelled before the crossmatch is done: refunded. After: not refunded.</p>
      </div>
      <div className="no-print flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
        <Button onClick={() => window.print()}><Printer className="size-4" />Print</Button>
        {actions}
      </div>
    </div>
  );
}
