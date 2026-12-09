// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/Navbar.tsx
// Side menu: each role sees only its own sections (the API and the database
// enforce the same split, this only keeps the screen tidy). The number next
// to a section is how much work is waiting there.
import { NavLink } from 'react-router';
import { ROLE_LABEL, useAuth } from '../lib/auth';
import { useApi } from '../lib/api';
import type { Counts, Role } from '../lib/types';

interface Item { to: string; label: string; hint: string; count?: string; end?: boolean }
const LOOKUP: Item[] = [
  { to: '/trace/bag', label: 'Find a bag', hint: 'Where a bag is, what happened to it and why' },
  { to: '/trace/people', label: 'Tracing', hint: 'Donor to patients, patient to donors, the past' },
];
const ALERTS: Item = { to: '/alerts', label: 'Alerts', hint: 'Problems found later that need someone to act', count: 'alerts' };
const MENU: Record<Role, { title: string; items: Item[] }[]> = {
  FRONT_DESK: [
    { title: 'Your work', items: [
      { to: '/desk/donors', label: 'Donors', hint: 'Register donors and start donations' },
      { to: '/desk/patients', label: 'Patients', hint: 'Register patients and ask for blood' },
      { to: '/desk/requests', label: 'Blood requests', hint: 'Follow requests: sample, delivery, transfusion', count: 'requests' },
      ALERTS,
    ] },
  ],
  LAB_OFFICER: [
    { title: 'Your work', items: [
      { to: '/lab/collections', label: 'Collections', hint: 'Take the blood, then separate it into bags', count: 'collections' },
      { to: '/lab/tests', label: 'Tests', hint: 'Enter the screening report of each donation', count: 'tests' },
      { to: '/lab/requests', label: 'Patient requests', hint: 'Crossmatch and send blood', count: 'requests' },
      { to: '/lab/stock', label: 'Blood stock', hint: 'Bags and fridges' },
      ALERTS,
    ] },
    { title: 'Look up', items: LOOKUP },
  ],
  ADMIN: [
    { title: 'Your work', items: [
      { to: '/admin', label: 'Decisions', hint: 'Quarantined bags waiting for you', count: 'decisions', end: true },
      { to: '/admin/records', label: 'Fix a record', hint: 'Correct or delete a record, force a state' },
      { to: '/admin/staff', label: 'Staff', hint: 'Accounts and sign-ins' },
      ALERTS,
    ] },
    { title: 'Look up', items: [{ to: '/admin/audit', label: 'Audit trail', hint: 'Every change ever made, by anyone: before and after' }, ...LOOKUP] },
  ],
};

export function Navbar() {
  const { user, signOut } = useAuth();
  const counts = useApi<Counts>(user ? '/counts' : null, 20_000);
  if (!user) return null;
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center justify-between rounded-md px-3 py-1.5 text-sm ${isActive ? 'bg-white/10 font-medium text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white'}`;
  return (
    <aside className="flex w-60 shrink-0 flex-col bg-slate-900 text-slate-300">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <svg viewBox="0 0 24 24" className="size-7 text-red-500" aria-hidden="true"><path fill="currentColor" d="M12 2c3.5 4.6 7 8.6 7 12.5A7 7 0 0 1 5 14.5C5 10.6 8.5 6.6 12 2z" /></svg>
        <div className="leading-tight">
          <div className="text-sm font-semibold text-white">Blood Bank</div>
          <div className="text-[11px] text-slate-400">Provenance System</div>
        </div>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3">
        {MENU[user.role].map((g) => (
          <div key={g.title}>
            <div className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{g.title}</div>
            <div className="space-y-0.5">
              {g.items.map((i) => {
                const n = i.count ? counts.data?.[i.count] ?? 0 : 0;
                return (
                  <NavLink key={i.to} to={i.to} end={i.end} className={link} title={i.hint}>
                    {i.label}
                    {n > 0 && <span className={`rounded-full px-2 text-xs font-semibold text-white ${i.count === 'alerts' ? 'bg-red-600' : 'bg-slate-600'}`}>{n}</span>}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 px-5 py-4">
        <div className="text-sm font-medium text-white">{user.fullName}</div>
        <div className="text-xs text-slate-400">{ROLE_LABEL[user.role]} · {user.username}</div>
        <button onClick={() => signOut()} className="mt-3 text-xs font-medium text-slate-300 hover:text-white">Sign out</button>
      </div>
    </aside>
  );
}
