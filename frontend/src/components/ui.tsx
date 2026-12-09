// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/ui.tsx
// Small building blocks shared by every page.
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ChevronDown, ChevronLeft, History, type LucideIcon } from 'lucide-react';
import { AnimatedNumber } from '@/components/motion/animated-number';
import { AnimatedBackground } from '@/components/motion/animated-background';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'warning';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-gradient-to-b from-red-600 to-red-700 text-white hover:from-red-700 hover:to-red-800 shadow-sm shadow-red-900/20',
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
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors
        focus-visible:ring-2 focus-visible:ring-red-500/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50
        ${size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm'} ${VARIANT[variant]} ${className}`}
    >
      {busy && <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

/** Back link above a page title */
export function Back({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900">
      <ChevronLeft className="size-4" />{children}
    </Link>
  );
}

/** Page title on its own white band: icon, title, facts as pills, actions */
export function PageHeader({ title, subtitle, actions, icon: Icon, meta, can, eyebrow }:
  { eyebrow?: string; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: LucideIcon; meta?: ReactNode; can?: string[] }) {
  return (
    <div className="mb-5 rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-sm sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          {Icon && (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 ring-1 ring-red-100">
              <Icon className="size-5" />
            </span>
          )}
          <div className="min-w-0">
            {eyebrow && <div className="text-xs font-semibold tracking-wider text-red-600 uppercase">{eyebrow}</div>}
            <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
            {subtitle && <div className="mt-1 text-sm text-slate-500">{subtitle}</div>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {meta && <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">{meta}</div>}
      {can && can.length === 0 && <div className="mt-3 text-xs font-medium text-slate-400">View only</div>}
    </div>
  );
}

/** One fact in a page header: label + value */
export function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 text-sm ring-1 ring-slate-200/70">
      <span className="text-xs text-slate-500">{label}</span>
      <span className="font-medium text-slate-800">{children}</span>
    </span>
  );
}

const ACCENT = {
  red: 'bg-red-600 text-white shadow-red-900/30',
  sky: 'bg-sky-600 text-white shadow-sky-900/30',
  emerald: 'bg-emerald-600 text-white shadow-emerald-900/30',
  amber: 'bg-amber-500 text-white shadow-amber-900/30',
  violet: 'bg-violet-600 text-white shadow-violet-900/30',
  slate: 'bg-slate-700 text-white shadow-slate-900/30',
} as const;
export type Accent = keyof typeof ACCENT;

/** A block of the page: a titled heading, then its boxes. It is not a box
 *  itself, so a page is never more than one box deep. */
export function Section({ title, icon: Icon, count, actions, children, className = '', accent = 'red' }:
  { title: string; icon?: LucideIcon; count?: number; actions?: ReactNode; children: ReactNode; className?: string; accent?: Accent }) {
  return (
    <section className={cn('mb-8', className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2.5 text-base font-semibold">
          {Icon && <span className={cn('flex size-7 items-center justify-center rounded-lg shadow-sm', ACCENT[accent])}><Icon className="size-4" /></span>}
          {title}
          {count !== undefined && <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums">{count}</span>}
        </h2>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

const PANEL_TINT: Record<Accent, [string, string, string]> = {
  red: ['border-red-200/80 bg-white', 'border-red-200/70 bg-red-100/60', 'bg-red-50/40'],
  sky: ['border-sky-200/80 bg-white', 'border-sky-200/70 bg-sky-100/60', 'bg-sky-50/40'],
  emerald: ['border-emerald-200/80 bg-white', 'border-emerald-200/70 bg-emerald-100/60', 'bg-emerald-50/40'],
  amber: ['border-amber-200/80 bg-white', 'border-amber-200/70 bg-amber-100/60', 'bg-amber-50/40'],
  violet: ['border-violet-200/80 bg-white', 'border-violet-200/70 bg-violet-100/60', 'bg-violet-50/40'],
  slate: ['border-slate-200 bg-white', 'border-slate-200 bg-slate-100/70', 'bg-slate-50/40'],
};

/** The history box: always red (the theme colour), so it never looks like the other boxes.
 *  collapsible: the header opens and closes it (older visits / donations start closed). */
export function HistoryPanel({ title = 'History', count, children, className = '', collapsible = false, defaultOpen = true }:
  { title?: string; count?: number; children: ReactNode; className?: string; collapsible?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const shown = !collapsible || open;
  const Head = collapsible ? 'button' : 'div';
  return (
    <div className={cn('overflow-hidden rounded-xl border border-red-300/70 bg-red-50/50 shadow-sm shadow-red-900/5', className)}>
      <Head {...(collapsible ? { type: 'button' as const, onClick: () => setOpen(!open), 'aria-expanded': open } : {})}
        className="flex w-full items-center gap-2 bg-gradient-to-r from-red-700 via-red-600 to-rose-500 px-3.5 py-2 text-left text-white">
        <span className="flex size-5 items-center justify-center rounded-md bg-white/20 ring-1 ring-white/30"><History className="size-3" /></span>
        <h3 className="text-xs font-semibold tracking-wide text-white uppercase">{title}</h3>
        {count !== undefined && <span className="rounded-full bg-white/20 px-1.5 text-[11px] font-semibold tabular-nums">{count}</span>}
        <span className="ml-auto text-[11px] text-red-100">kept by the database, never edited</span>
        {collapsible && <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />}
      </Head>
      {shown && <div className="overflow-x-auto">{children}</div>}
    </div>
  );
}

/** A titled box inside a card (health check, bags, tests ...) */
export function Panel({ title, icon: Icon, accent = 'slate', children, className = '', actions }:
  { title: string; icon?: LucideIcon; accent?: Accent; children: ReactNode; className?: string; actions?: ReactNode }) {
  // light, see-through tint of the accent over the whole box, so each box reads as its own thing
  const [box, head, body] = PANEL_TINT[accent];
  return (
    <div className={cn('overflow-hidden rounded-xl border shadow-sm', box, className)}>
      <div className={cn('flex items-center justify-between gap-2 border-b px-3.5 py-2', head)}>
        <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 uppercase">
          {Icon && <span className={cn('flex size-5 items-center justify-center rounded-md', ACCENT[accent])}><Icon className="size-3" /></span>}
          {title}
        </h3>
        {actions}
      </div>
      <div className={cn('overflow-x-auto p-3.5', body)}>{children}</div>
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className = '', padded = true, icon: Icon }:
  { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean; icon?: LucideIcon }) {
  return (
    <section className={cn('overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-slate-100 to-slate-50 px-5 py-3">
          <div className="flex items-center gap-2.5">
            {Icon && <span className="flex size-7 items-center justify-center rounded-lg bg-white text-slate-600 ring-1 ring-slate-200"><Icon className="size-4" /></span>}
            <div>
              {title && <h2 className="text-sm font-semibold">{title}</h2>}
              {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'overflow-x-auto p-4 sm:p-5' : 'overflow-x-auto'}>{children}</div>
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
        <thead className="bg-slate-50">
          <tr>{head.map((h, i) => <th key={i} className="th">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
      {empty && <Empty>Nothing here.</Empty>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-10 text-center text-sm text-slate-400">{children}</p>;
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
      className={`m-auto w-[calc(100%-1.5rem)] ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-2xl border border-slate-200 p-0 shadow-2xl backdrop:bg-slate-900/40`}>
      {open && (
        <div>
          <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
            <h2 className="text-base font-semibold">{title}</h2>
            <button onClick={onClose} className="rounded p-1 text-xl leading-none text-slate-400 hover:text-slate-700" aria-label="Close">×</button>
          </header>
          <div className="p-4 sm:p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

const STAT_TONE = {
  slate: ['text-slate-900', 'bg-slate-100 text-slate-600'],
  red: ['text-red-700', 'bg-red-50 text-red-600'],
  amber: ['text-amber-700', 'bg-amber-50 text-amber-600'],
  emerald: ['text-emerald-700', 'bg-emerald-50 text-emerald-600'],
  sky: ['text-sky-700', 'bg-sky-50 text-sky-600'],
} as const;

/** Number tile; numbers count up (Motion Primitives AnimatedNumber) */
export function Stat({ label, value, tone = 'slate', hint, icon: Icon, active, onClick }:
  { label: string; value: number | ReactNode; tone?: keyof typeof STAT_TONE; hint?: string; icon?: LucideIcon; active?: boolean; onClick?: () => void }) {
  const [text, chip] = STAT_TONE[tone];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick}
      className={cn('flex items-center gap-4 rounded-2xl border bg-white px-5 py-4 text-left shadow-sm transition',
        onClick && 'hover:-translate-y-0.5 hover:shadow-md', active ? 'border-red-300 ring-2 ring-red-500/30' : 'border-slate-200')}>
      {Icon && <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', chip)}><Icon className="size-5" /></span>}
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-500">{label}</div>
        <div className={cn('text-2xl leading-tight font-semibold tabular-nums', text)}>
          {typeof value === 'number' ? <AnimatedNumber value={value} springOptions={{ bounce: 0, duration: 900 }} /> : value}
        </div>
        {hint && <div className="text-xs text-slate-400">{hint}</div>}
      </div>
    </Tag>
  );
}

/** Segmented tabs; the white pill slides between them (Motion Primitives AnimatedBackground) */
export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5" role="tablist">
      <AnimatedBackground defaultValue={value} className="rounded-md bg-white shadow-sm"
        transition={{ type: 'spring', bounce: 0.15, duration: 0.35 }} onValueChange={(v) => v && onChange(v as T)}>
        {options.map((o) => (
          <button key={o.value} data-id={o.value} role="tab" aria-selected={value === o.value}
            className={cn('px-3 py-1.5 text-sm font-medium transition-colors', value === o.value ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800')}>
            {o.label}
          </button>
        ))}
      </AnimatedBackground>
    </div>
  );
}

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
