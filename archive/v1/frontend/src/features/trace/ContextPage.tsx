// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/trace/ContextPage.tsx
// One action and everything it set off: the change context and its children
// (CONNECT BY on parent_context_id), with how many rows each step changed.
import { Link, useParams } from 'react-router';
import { fmt, useApi } from '../../lib/api';
import type { ContextNode, ContextStep } from '../../lib/types';
import { Card, PageHeader, QueryView } from '../../components/ui';

export function ContextPage() {
  const { id } = useParams();
  const chain = useApi<ContextStep[]>(`/trace/context/${id}/chain`);
  const root = chain.data?.[chain.data.length - 1];
  const tree = useApi<ContextNode[]>(root ? `/trace/context/${root.context_id}/tree` : null);
  return (
    <>
      <PageHeader title="What one action caused" subtitle="The first line is what a person did. Indented lines happened automatically because of the line above." can={[]} />
      {root && root.context_id !== Number(id) && (
        <p className="mb-4 text-sm text-slate-600">#{id} was itself caused by <Link className="text-red-700 hover:underline" to={`/trace/context/${root.context_id}`}>#{root.context_id}</Link>; the whole chain is shown.</p>
      )}
      <Card padded={false}>
        <QueryView q={tree}>{(rows) => (
          <ul className="divide-y divide-slate-100">
            {rows.map((c) => (
              <li key={c.context_id} className={`px-5 py-3 ${c.context_id === Number(id) ? 'bg-amber-50' : ''}`} style={{ paddingLeft: `${1.25 + (c.depth - 1) * 2}rem` }}>
                <div className="flex flex-wrap items-baseline gap-2 text-sm">
                  {c.depth > 1 && <span className="text-slate-400">↳</span>}
                  <span className="mono text-xs text-slate-500">#{c.context_id}</span>
                  <span className="font-medium">{c.action_name.replace(/_/g, ' ').toLowerCase()}</span>
                  <span className="text-slate-500">by {c.who} ({c.acting_role.replace('_', ' ').toLowerCase()})</span>
                  <span className="text-xs text-slate-400">{fmt(c.started_at, true)}</span>
                </div>
                {c.reason && <p className="mt-0.5 text-sm text-slate-600">“{c.reason}”</p>}
                <p className="mt-0.5 text-xs text-slate-500">{c.rows_changed} row{c.rows_changed === 1 ? '' : 's'} changed{c.tables && ` in ${c.tables.toLowerCase()}`}</p>
              </li>
            ))}
          </ul>
        )}</QueryView>
      </Card>
    </>
  );
}
