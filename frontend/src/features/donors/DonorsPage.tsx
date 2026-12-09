// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/donors/DonorsPage.tsx
// Every donor, split into tabs by where they stand. Click one to see their whole journey.
import { HeartHandshake } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { fmtDate, useApi } from '../../lib/api';
import { useRoles } from '../../lib/roles';
import type { Donor } from '../../lib/types';
import { cn } from '../../lib/utils';
import { Button, Card, PageHeader, QueryView, Table, Tabs } from '../../components/ui';
import { RegisterDonor } from './DonorForms';

type View = 'all' | 'ready' | 'review' | 'completed' | 'waiting' | 'deferred';

const deferred = (d: Donor) => d.eligibility !== 'ELIGIBLE';
const testing = (d: Donor) => !!d.last_donation && d.last_status !== 'PASSED' && d.last_status !== 'FAILED';
/** Where the donor stands now; one answer per donor */
export function standing(d: Donor): Exclude<View, 'all'> {
  if (deferred(d)) return 'deferred';
  if (d.checked_in === 'Y' || testing(d)) return 'review';
  if (d.ready === 'Y') return 'ready';
  return d.last_status === 'PASSED' ? 'completed' : 'waiting';
}

const VIEWS: Record<View, { label: string; dot: string; row: string; pick: (d: Donor) => boolean }> = {
  all: { label: 'All', dot: 'bg-slate-400', row: '', pick: () => true },
  ready: { label: 'Can donate', dot: 'bg-emerald-500', row: 'bg-emerald-50/40', pick: (d) => standing(d) === 'ready' },
  review: { label: 'Pending review', dot: 'bg-sky-500', row: 'bg-sky-50/50', pick: (d) => standing(d) === 'review' },
  completed: { label: 'Donation completed', dot: 'bg-violet-500', row: 'bg-violet-50/40', pick: (d) => standing(d) === 'completed' },
  waiting: { label: 'Waiting', dot: 'bg-amber-500', row: 'bg-amber-50/40', pick: (d) => standing(d) === 'waiting' },
  deferred: { label: 'Deferred', dot: 'bg-red-500', row: 'bg-red-50/50', pick: (d) => standing(d) === 'deferred' },
};

export function DonorsPage() {
  const { desk } = useRoles();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [view, setView] = useState<View>('all');
  const [adding, setAdding] = useState(false);
  const donors = useApi<Donor[]>(`/donors${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  const all = donors.data ?? [];
  return (
    <>
      <PageHeader icon={HeartHandshake} title="Donors" actions={desk && <Button variant="primary" onClick={() => setAdding(true)}>Register donor</Button>} />
      <Card padded={false} actions={<input className="input w-64" placeholder="Search name or national ID" value={q} onChange={(e) => setQ(e.target.value)} />}
        title={<Tabs value={view} onChange={setView} options={(Object.keys(VIEWS) as View[]).map((v) => ({
          value: v,
          label: <span className="flex items-center gap-1.5">{v !== 'all' && <span className={cn('size-1.5 rounded-full', VIEWS[v].dot)} />}{VIEWS[v].label}
            <span className="rounded-full bg-slate-100 px-1.5 text-[11px] text-slate-600 tabular-nums">{all.filter(VIEWS[v].pick).length}</span></span>,
        }))} />}>
        <QueryView q={donors}>{(rows) => {
          const shown = rows.filter(VIEWS[view].pick);
          return (
            <Table head={['Name', 'National ID', 'Group', 'Donations', 'Last donation', 'Stands', 'Next donation']} empty={shown.length === 0}>
              {shown.map((d) => {
                const s = VIEWS[standing(d)];
                return (
                  <tr key={d.donor_id} className={cn('cursor-pointer hover:bg-slate-100/70', s.row)} onClick={() => navigate(`/donors/${d.donor_id}`)}>
                    <td className="td font-medium text-slate-900">{d.full_name}</td>
                    <td className="td mono">{d.national_id}</td>
                    <td className="td">{d.blood_group ?? <span className="text-slate-400">Not known</span>}</td>
                    <td className="td tabular-nums">{d.donations}</td>
                    <td className="td">{d.last_donation ? <span className="flex items-center gap-2">{fmtDate(d.last_donation)} <span className="text-xs text-slate-500">{d.last_status === 'PASSED' ? 'passed' : d.last_status === 'FAILED' ? 'failed' : 'testing'}</span></span> : '-'}</td>
                    <td className="td"><span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200"><span className={cn('size-1.5 rounded-full', s.dot)} />{s.label}</span></td>
                    <td className="td"><NextDonation d={d} /></td>
                  </tr>
                );
              })}
            </Table>
          );
        }}</QueryView>
      </Card>
      <RegisterDonor open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

/** When the donor may give blood again (WHO / national rules: a gap after each donation) */
export function NextDonation({ d }: { d: Donor }) {
  if (d.eligibility !== 'ELIGIBLE') return <span className="text-sm font-medium text-red-700">Deferred</span>;
  if (d.ready === 'Y') return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">Now</span>;
  return <span className="text-sm text-slate-600">From {d.next_donation}</span>;
}
