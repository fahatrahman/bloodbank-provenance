// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/admin/LoginsPage.tsx
// Every sign-in, sign-out and failed attempt (LOGIN_AUDIT, append-only).
import { fmt, useApi } from '../../lib/api';
import { Navigate } from 'react-router';
import { Card, QueryView, Table } from '../../components/ui';

interface Login { login_audit_id: number; event_at: string; username_attempted: string; event_type: string; client_ip: string | null; full_name: string | null }

export function LoginsTable() {
  const q = useApi<Login[]>('/admin/logins');
  return (
    <>
      <Card padded={false} title="Sign-ins" subtitle="Failed attempts are kept too, with the name that was tried.">
        <QueryView q={q}>{(rows) => (
          <Table head={['When', 'Event', 'Username', 'Staff', 'Address']} empty={rows.length === 0}>
            {rows.map((r) => (
              <tr key={r.login_audit_id}>
                <td className="td mono whitespace-nowrap">{fmt(r.event_at, true)}</td>
                <td className="td"><span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${r.event_type === 'FAILED_LOGIN' ? 'bg-red-100 text-red-800' : r.event_type === 'LOGIN' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>{r.event_type.replace('_', ' ').toLowerCase()}</span></td>
                <td className="td mono">{r.username_attempted}</td>
                <td className="td">{r.full_name ?? <span className="text-slate-400">unknown user</span>}</td>
                <td className="td mono text-slate-500">{r.client_ip ?? '-'}</td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
      </Card>
    </>
  );
}

// Now a tab of the Staff page; old links still work.
export function LoginsPage() {
  return <Navigate to="/admin/staff?tab=log" replace />;
}
