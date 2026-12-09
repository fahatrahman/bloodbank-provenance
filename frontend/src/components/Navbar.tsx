// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/Navbar.tsx
// Side menu: each role sees only its own sections (the API and the database
// enforce the same split, this only keeps the screen tidy). The number next
// to a section is how much work is waiting there.
import { NavLink } from 'react-router';
import { Bell, Droplet, X, FlaskConical, HeartHandshake, LogOut, Package, ScrollText, UserRound, Users, ClipboardList, type LucideIcon } from 'lucide-react';
import { AnimatedBackground } from '@/components/motion/animated-background';
import { ROLE_LABEL, useAuth } from '../lib/auth';
import { useApi } from '../lib/api';
import type { Counts, Role } from '../lib/types';

interface Item { to: string; label: string; hint: string; count?: string; icon: LucideIcon }
const ALERTS: Item = { to: '/alerts', label: 'Alerts', hint: 'Problems that need you to act', count: 'alerts', icon: Bell };
const DONORS: Item = { to: '/donors', label: 'Donors', hint: 'Each donor, their donations and where the blood went', icon: HeartHandshake };
const PATIENTS: Item = { to: '/patients', label: 'Patients', hint: 'Patients and the blood they asked for and received', icon: UserRound };
const MENU: Record<Role, { title: string; items: Item[] }[]> = {
  FRONT_DESK: [
    { title: 'Front desk', items: [
      { to: '/requests', label: "Patient's requests", hint: 'Request blood for a patient', icon: ClipboardList },
      PATIENTS, DONORS, ALERTS,
    ] },
  ],
  LAB_OFFICER: [
    { title: 'Lab', items: [
      { to: '/tests', label: "Donor's blood", hint: 'Screen each donation: passed or failed', count: 'to_test', icon: FlaskConical },
      { to: '/requests', label: "Patient's requests", hint: 'Sample, crossmatch, issue', count: 'samples', icon: ClipboardList },
      { to: '/bags', label: 'Blood bags', hint: 'Stock, quarantine and fridges', icon: Package },
      DONORS, ALERTS,
    ] },
  ],
  ADMIN: [
    { title: 'Admin', items: [
      { ...ALERTS, hint: 'Alerts, and quarantined or recalled bags to release or discard', count: 'alerts+decisions' },
      { to: '/audit', label: 'Audit trail', hint: 'Every change: who, why, before and after', icon: ScrollText },
      { to: '/staff', label: 'Staff', hint: 'Accounts', icon: Users },
    ] },
    { title: 'Front desk', items: [
      { to: '/requests', label: "Patient's requests", hint: 'Sample, crossmatch, issue', count: 'samples', icon: ClipboardList },
      PATIENTS, DONORS,
    ] },
    { title: 'Lab', items: [
      { to: '/tests', label: "Donor's blood", hint: 'Screen each donation', count: 'to_test', icon: FlaskConical },
      { to: '/bags', label: 'Blood bags', hint: 'Stock, quarantine and fridges', icon: Package },
    ] },
  ],
};

/** `open`/`onClose`: on phones and tablets the menu slides in over the page */
export function Navbar({ open = false, onClose }: { open?: boolean; onClose?: () => void }) {
  const { user, signOut } = useAuth();
  const counts = useApi<Counts>(user ? '/counts' : null, 20_000);
  if (!user) return null;
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${isActive ? 'bg-red-600/90 font-medium text-white shadow-sm shadow-red-950/40' : 'text-slate-300 hover:text-white'}`;
  return (
    <>
    {open && <div onClick={onClose} className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[1px] lg:hidden" aria-hidden="true" />}
    <aside className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] shrink-0 flex-col bg-slate-950 text-slate-300 shadow-2xl transition-transform duration-200
      lg:static lg:w-64 lg:translate-x-0 lg:shadow-none ${open ? 'translate-x-0' : '-translate-x-full'}`}>
      <div className="flex items-center gap-3 border-b border-white/5 px-5 py-5">
        <span className="flex size-9 items-center justify-center rounded-xl bg-red-600 shadow-lg shadow-red-900/50"><Droplet className="size-5 fill-white text-white" /></span>
        <div className="leading-tight">
          <div className="text-sm font-semibold text-white">Blood Bank</div>
          <div className="text-[11px] text-slate-400">Provenance System</div>
        </div>
        <button onClick={onClose} aria-label="Close the menu" className="ml-auto rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"><X className="size-5" /></button>
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {MENU[user.role].map((g) => (
          <div key={g.title}>
            <div className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{g.title}</div>
            <div className="flex flex-col gap-0.5">
              <AnimatedBackground enableHover className="rounded-lg bg-white/[0.06]" transition={{ type: 'spring', bounce: 0, duration: 0.25 }}>
                {g.items.map((i) => {
                  const n = i.count ? i.count.split('+').reduce((t, k) => t + Number(counts.data?.[k] ?? 0), 0) : 0;
                  return (
                    <div key={i.to} data-id={i.to} className="w-full">
                      <NavLink to={i.to} className={link} title={i.hint}>
                        <i.icon className="size-4 shrink-0" />
                        <span className="flex-1">{i.label}</span>
                        {n > 0 && <span className={`rounded-full px-2 py-0.5 text-[11px] leading-none font-semibold text-white ${i.count?.startsWith('alerts') ? 'bg-red-500' : 'bg-white/15'}`}>{n}</span>}
                      </NavLink>
                    </div>
                  );
                })}
              </AnimatedBackground>
            </div>
          </div>
        ))}
      </nav>
      <div className="m-3 flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-3 ring-1 ring-white/5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold text-white">
          {user.fullName.replace(/^Dr\. /, '').split(' ').map((w) => w[0]).slice(0, 2).join('')}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-medium text-white">{user.fullName}</div>
          <div className="truncate text-xs text-slate-400">{ROLE_LABEL[user.role]}</div>
        </div>
        <button onClick={() => signOut()} title="Sign out" className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"><LogOut className="size-4" /></button>
      </div>
    </aside>
    </>
  );
}
