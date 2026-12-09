// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/ReasonDialog.tsx
// Every decision that the rules mark "reason required" goes through here:
// the reason is stored with the change (CHANGE_CONTEXT) and shown in the trail.
import { useState, type ReactNode } from 'react';
import { Button, Field, Modal } from './ui';

export function ReasonDialog({ open, title, description, confirmLabel = 'Confirm', tone = 'primary', optional, onClose, onConfirm, busy, children }: {
  open: boolean; title: string; description?: ReactNode; confirmLabel?: string; tone?: 'primary' | 'danger' | 'warning';
  optional?: boolean; busy?: boolean; onClose: () => void; onConfirm: (reason: string) => unknown; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  const ok = optional || reason.trim().length >= 3;
  const close = () => { setReason(''); onClose(); };
  return (
    <Modal open={open} title={title} onClose={close}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        if (!ok) return;
        try {
          await onConfirm(reason.trim());
          setReason('');
        } catch {
          // the error is already shown as a message; keep the dialog open
        }
      }}>
        {description && <div className="text-sm text-slate-600">{description}</div>}
        {children}
        <Field label={optional ? 'Note (optional)' : 'Reason (required, kept in the audit trail)'}>
          <textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus maxLength={400}
            placeholder={optional ? '' : 'Why? For example: "Hemolysis seen on visual check"'} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={close}>Cancel</Button>
          <Button type="submit" variant={tone === 'danger' ? 'primary' : tone} busy={busy} disabled={!ok}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
