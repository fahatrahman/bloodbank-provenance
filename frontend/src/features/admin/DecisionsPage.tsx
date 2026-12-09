// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/admin/DecisionsPage.tsx
// Bags only the admin can decide about: quarantined or recalled.
// Shown as the "Bags to decide" tab of the Alerts page.
// Release (back to stock) or discard, always with a reason.
import { Link, useNavigate } from 'react-router';
import { api, useApi } from '../../lib/api';
import type { Bag } from '../../lib/types';
import { COMPONENT } from '../../lib/words';
import { QueryView, Table } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { Act } from '../../components/Act';
import { discardReasons, RELEASE_REASONS } from '../../lib/reasons';

export function BagDecisions() {
  const navigate = useNavigate();
  const bags = useApi<Bag[]>('/bags?status=QUARANTINED,RECALLED', 20_000);
  return (
    <>
        <QueryView q={bags}>{(list) => (
          <Table head={['Bag', 'Status', 'Why', '']} empty={list.length === 0}>
            {list.map((b) => (
              <tr key={b.bag_id}>
                <td className="td">
                  <button className="mono text-red-700 hover:underline" onClick={() => navigate(`/bags/${b.bag_id}`)}>{b.barcode}</button>
                  <div className="text-xs text-slate-500">{COMPONENT[b.component]} {b.blood_group} · <Link to={`/donors/${b.donor_id}`} className="hover:underline">{b.donor_name}</Link></div>
                </td>
                <td className="td"><StatusBadge status={b.status} /></td>
                <td className="td max-w-md text-slate-600 italic"><span className="line-clamp-2" title={b.last_reason ?? ''}>{b.last_reason ?? '-'}</span></td>
                <td className="td">
                  <div className="flex justify-end gap-1.5">
                    {b.status === 'QUARANTINED' && (
                      <Act label="Release" done={`${b.barcode} released to stock`}
                        ask={{ title: `Release ${b.barcode} to stock?`, text: 'It becomes usable again.', choices: RELEASE_REASONS }}
                        run={(reason) => api.post(`/admin/bags/${b.bag_id}/release`, { reason })} />
                    )}
                    <Act label="Discard" variant="danger" done={`${b.barcode} discarded`}
                      ask={{ title: `Discard ${b.barcode}?`, text: 'This cannot be undone.', choices: discardReasons(b.component) }}
                      run={(reason) => api.post(`/admin/bags/${b.bag_id}/discard`, { reason })} />
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}</QueryView>
    </>
  );
}
