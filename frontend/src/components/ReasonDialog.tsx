// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/ReasonDialog.tsx
// Every decision that needs a reason goes through here. With `choices` the
// person picks a ready-made reason from a drop-down ("Other" lets them type
// one); an optional note can be added. The reason is stored with the change
// (CHANGE_CONTEXT) and shown in the history.
import { useState, type ReactNode } from 'react';
import { Button, Field, Modal } from './ui';

const OTHER = '__other__';

export function ReasonDialog({ open, title, description, confirmLabel = 'Confirm', tone = 'primary', optional, choices, onClose, onConfirm, busy, children }: {
  open: boolean; title: string; description?: ReactNode; confirmLabel?: string; tone?: 'primary' | 'danger' | 'warning';
  optional?: boolean; choices?: string[]; busy?: boolean; onClose: () => void; onConfirm: (reason: string) => unknown; children?: ReactNode;
}) {
  const [choice, setChoice] = useState('');
  const [text, setText] = useState('');
  const hasChoices = !!choices?.length;
  const typing = !hasChoices || choice === OTHER;
  const reason = typing ? text.trim() : (text.trim() ? `${choice} - ${text.trim()}` : choice);
  const ok = optional || (typing ? text.trim().length >= 3 : choice !== '');
  const close = () => { setChoice(''); setText(''); onClose(); };

  return (
    <Modal open={open} title={title} onClose={close}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        if (!ok) return;
        try {
          await onConfirm(reason);
          setChoice(''); setText('');
        } catch {
          // the error is already shown as a message; keep the dialog open
        }
      }}>
        {description && <div className="text-sm text-slate-600">{description}</div>}
        {children}
        {hasChoices && (
          <Field label="Reason">
            <select className="input" value={choice} onChange={(e) => setChoice(e.target.value)} required={!optional}>
              <option value="">Choose a reason…</option>
              {choices!.map((c) => <option key={c} value={c}>{c}</option>)}
              <option value={OTHER}>Other (type it)</option>
            </select>
          </Field>
        )}
        {(typing || choice) && (
          <Field label={typing ? (optional ? 'Note (optional)' : 'Reason') : 'Extra note (optional)'}>
            <textarea className="input min-h-16" value={text} onChange={(e) => setText(e.target.value)} maxLength={280}
              autoFocus={typing} placeholder={typing ? 'Why?' : ''} />
          </Field>
        )}
        <p className="text-xs text-slate-400">Saved in the audit trail with your name and the time.</p>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={close}>Cancel</Button>
          <Button type="submit" variant={tone === 'danger' ? 'primary' : tone} busy={busy} disabled={!ok}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
