// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/QuarantineDialog.tsx
// The lab takes a bag out of use (or recalls it from a ward). If the
// problem is with the donor's blood (test related), every other bag from
// the same donor is quarantined too, in the same recorded action; the
// admin then decides about each one.
import { useState } from 'react';
import { api, useAction } from '../lib/api';
import { ReasonDialog } from './ReasonDialog';

export function QuarantineDialog({ bag, onClose }: { bag: { component_id: number; barcode: string; status: string }; onClose: () => void }) {
  const [wholeDonor, setWholeDonor] = useState(false);
  const issued = bag.status === 'ISSUED';
  const run = useAction((reason: string) => api.post(`/lab/components/${bag.component_id}/quarantine`, { reason, wholeDonor }),
    wholeDonor ? 'Done. This bag and the donor’s other bags now wait for the admin.' : 'Done. The admin decides whether the bag is discarded or released.');
  const option = (value: boolean, title: string, text: string) => (
    <label className={`flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 ${wholeDonor === value ? 'border-red-300 bg-red-50/50' : 'border-slate-200'}`}>
      <input type="radio" className="mt-1 accent-red-700" checked={wholeDonor === value} onChange={() => setWholeDonor(value)} />
      <span><span className="block text-sm font-medium text-slate-900">{title}</span><span className="block text-xs text-slate-500">{text}</span></span>
    </label>
  );
  return (
    <ReasonDialog open title={issued ? `Recall ${bag.barcode}` : `Quarantine ${bag.barcode}`}
      tone={issued ? 'danger' : 'warning'} confirmLabel={issued ? 'Recall' : 'Quarantine'} busy={run.isPending} onClose={onClose}
      description={issued
        ? 'The bag is already on the ward. It is marked recalled and the front desk is alerted to stop it.'
        : bag.status === 'RESERVED'
          ? 'The bag is taken off its request (the request goes back to crossmatching) and waits for the admin.'
          : 'The bag leaves stock and waits for the admin to discard or release it.'}
      onConfirm={(reason) => run.mutateAsync(reason).then(onClose)}>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs font-medium text-slate-600">What is the problem?</legend>
        {option(false, 'Only this bag', 'For example a leak, a clot or a damaged label.')}
        {option(true, 'The donor’s blood (test related)', 'Every other bag from the same donor, from any donation, is quarantined too (bags on a ward are recalled). The admin is alerted.')}
      </fieldset>
    </ReasonDialog>
  );
}
