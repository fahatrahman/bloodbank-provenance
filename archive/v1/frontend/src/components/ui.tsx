// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/ui.tsx
// Small building blocks shared by every page.
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'warning';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-red-700 text-white hover:bg-red-800 shadow-xs',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 shadow-xs',
  danger: 'bg-white text-red-700 border border-red-300 hover:bg-red-50 shadow-xs',
  warning: 'bg-amber-500 text-white hover:bg-amber-600 shadow-xs',
  ghost: 'text-slate-600 hover:bg-slate-100',
};

export function Button({ variant = 'secondary', size = 'md', busy, className = '', children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors
        focus-visible:ring-2 focus-visible:ring-red-500/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50
        ${size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm'} ${VARIANT[variant]} ${className}`}
    >
      {busy && <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

/**
 * Page title. `can` lists what the signed-in role can do on this page
 * (an empty list means the page is only for looking).
 */
export function PageHeader({ title, subtitle, actions, can }: { title: string; subtitle?: ReactNode; actions?: ReactNode; can?: string[] }) {
  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 max-w-3xl text-sm text-slate-500">{subtitle}</p>}
        </div>
        {actions && <div className="flex gap-2">{actions}</div>}
      </div>
      {can && (
        <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm">
          {can.length === 0
            ? <><span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">View only</span><span className="text-slate-500">Nothing here can be changed from this page.</span></>
            : <><span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">You can</span>
              {can.map((c, i) => <span key={c} className="text-slate-700">{c}{i < can.length - 1 && <span className="ml-2 text-slate-300">·</span>}</span>)}</>}
        </div>
      )}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className = '', padded = true }:
  { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white shadow-xs ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

export function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-100">
        <thead className="bg-slate-50/70">
          <tr>{head.map((h, i) => <th key={i} className="th">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
      {empty && <Empty>Nothing here.</Empty>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-slate-400">{children}</p>;
}

export function Loading() {
  return (
    <div className="flex items-center gap-2 px-5 py-8 text-sm text-slate-400">
      <span className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-transparent" /> Loading…
    </div>
  );
}

export function ErrorBox({ error }: { error: Error }) {
  return <div role="alert" className="m-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error.message}</div>;
}

/** Shows loading / error, then renders the data */
export function QueryView<T>({ q, children }: { q: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (q.data === undefined) return null;
  return <>{children(q.data)}</>;
}

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // start in the first field, not on the close button
      d.querySelector<HTMLElement>('textarea, input:not([type=checkbox]), select')?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose}
      className={`m-auto w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-xl border border-slate-200 p-0 shadow-2xl backdrop:bg-slate-900/40`}>
      {open && (
        <div>
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="text-base font-semibold">{title}</h2>
            <button onClick={onClose} className="rounded p-1 text-xl leading-none text-slate-400 hover:text-slate-700" aria-label="Close">×</button>
          </header>
          <div className="p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function Stat({ label, value, tone = 'slate', hint }: { label: string; value: ReactNode; tone?: 'slate' | 'red' | 'amber' | 'emerald'; hint?: string }) {
  const tones = { slate: 'text-slate-900', red: 'text-red-700', amber: 'text-amber-600', emerald: 'text-emerald-700' };
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tones[tone]}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-400">{hint}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1.5 text-sm font-medium ${value === o.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
