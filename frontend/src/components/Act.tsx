// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/Act.tsx
// One button = one PKG_BANK procedure. With `ask`, it first opens a dialog
// for the reason, which is stored with the change and shown in the history.
import { useState, type ReactNode } from 'react';
import { useAction } from '../lib/api';
import { Button } from './ui';
import { ReasonDialog } from './ReasonDialog';

export function Act({ label, run, ask, variant = 'secondary', size = 'sm', done = 'Saved', disabled }: {
  label: string;
  run: (reason: string) => Promise<unknown>;
  ask?: { title: string; text?: ReactNode; confirm?: string; optional?: boolean; tone?: 'primary' | 'danger' | 'warning'; choices?: string[] };
  variant?: 'primary' | 'secondary' | 'danger' | 'warning' | 'ghost';
  size?: 'sm' | 'md';
  done?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const action = useAction<string>((r) => run(r), done);
  if (!ask) {
    return <Button size={size} variant={variant} busy={action.isPending} disabled={disabled} onClick={() => action.mutate('')}>{label}</Button>;
  }
  return (
    <>
      <Button size={size} variant={variant} disabled={disabled} onClick={() => setOpen(true)}>{label}</Button>
      <ReasonDialog open={open} title={ask.title} description={ask.text} confirmLabel={ask.confirm ?? label}
        tone={ask.tone ?? (variant === 'danger' ? 'danger' : 'primary')} optional={ask.optional} choices={ask.choices} busy={action.isPending}
        onClose={() => setOpen(false)}
        onConfirm={async (r) => { await action.mutateAsync(r); setOpen(false); }} />
    </>
  );
}
