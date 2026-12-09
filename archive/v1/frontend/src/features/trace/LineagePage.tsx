// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/features/trace/LineagePage.tsx
// Where a bag came from and what was made from it, as a graph:
// donor -> donation -> bags, with SPLIT and POOLED steps between bags
// (pkg_trace.lineage_tree, a recursive query over COMPONENT_LINEAGE).
import { useMemo } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { StatusBadge } from '../../components/StatusBadge';

interface LNode { lvl: number; role_in_tree: string; made_by: string | null; barcode: string; type_code: string; blood_group: string; volume_ml: number; status: string; donation_code: string | null; donor: string | null }
interface LEdge { from_bag: string; to_bag: string; relation: string }

function BagLabel({ n, focus }: { n: LNode; focus: boolean }) {
  return (
    <div className="text-left">
      <div className={`mono text-[13px] font-semibold ${focus ? 'text-red-700' : 'text-slate-900'}`}>{n.barcode}</div>
      <div className="mt-0.5 text-[11px] text-slate-500">{n.type_code} · {n.blood_group} · {n.volume_ml} ml</div>
      <div className="mt-1.5"><StatusBadge status={n.status} /></div>
    </div>
  );
}

function layout(nodes: LNode[], edges: LEdge[], barcode: string) {
  const fed = new Set(edges.map((e) => e.to_bag));
  const roots = nodes.filter((n) => n.donation_code && !fed.has(n.barcode));
  const minLvl = Math.min(0, ...nodes.map((n) => n.lvl));
  const col = (lvl: number) => (lvl - minLvl + 1) * 270;
  const perCol = new Map<number, number>();
  const place = (c: number) => { const i = perCol.get(c) ?? 0; perCol.set(c, i + 1); return i * 120; };
  const rf: Node[] = [];
  const donations = Array.from(new Map(roots.map((r) => [r.donation_code!, r])).values());
  donations.forEach((r) => rf.push({
    id: `don-${r.donation_code}`, position: { x: 0, y: place(0) },
    data: { label: <div className="text-left"><div className="text-[11px] text-slate-500">Donor</div><div className="text-[13px] font-semibold">{r.donor}</div><div className="mono mt-1 text-[11px] text-slate-600">donation {r.donation_code}</div></div> },
    style: { width: 200, borderRadius: 10, border: '1px solid #fecaca', background: '#fef2f2', padding: 10 },
    sourcePosition: 'right' as Node['sourcePosition'], targetPosition: 'left' as Node['targetPosition'],
  }));
  for (const n of [...nodes].sort((a, b) => a.lvl - b.lvl)) {
    const c = col(n.lvl);
    rf.push({
      id: n.barcode, position: { x: c, y: place(c) }, data: { label: <BagLabel n={n} focus={n.barcode === barcode} /> },
      style: { width: 210, borderRadius: 10, padding: 10, border: n.barcode === barcode ? '2px solid #b91c1c' : '1px solid #cbd5e1', background: '#fff' },
      sourcePosition: 'right' as Node['sourcePosition'], targetPosition: 'left' as Node['targetPosition'],
    });
  }
  const arrow = { type: MarkerType.ArrowClosed, color: '#94a3b8' };
  const re: Edge[] = [
    ...roots.map((r) => ({ id: `d-${r.barcode}`, source: `don-${r.donation_code}`, target: r.barcode, label: 'separated', markerEnd: arrow, style: { stroke: '#94a3b8' } })),
    ...edges.map((e) => ({ id: `${e.from_bag}-${e.to_bag}`, source: e.from_bag, target: e.to_bag, label: e.relation.toLowerCase(), markerEnd: arrow, animated: e.relation === 'POOLED', style: { stroke: '#64748b' } })),
  ];
  return { rf, re };
}

export function Graph({ nodes, edges, barcode }: { nodes: LNode[]; edges: LEdge[]; barcode: string }) {
  const navigate = useNavigate();
  const { rf, re } = useMemo(() => layout(nodes, edges, barcode), [nodes, edges, barcode]);
  return (
    <div className="h-[560px]">
      <ReactFlow nodes={rf} edges={re} fitView fitViewOptions={{ padding: 0.2 }} nodesConnectable={false} proOptions={{ hideAttribution: true }}
        onNodeDoubleClick={(_, n) => !n.id.startsWith('don-') && navigate(`/trace/bag/${n.id}`)}>
        <Background gap={20} color="#e2e8f0" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

// The graph now lives on the bag page ("Family tree" tab); old links still work.
export function LineagePage() {
  const { barcode } = useParams();
  return <Navigate to={barcode ? `/trace/bag/${barcode}?view=tree` : '/trace/bag'} replace />;
}
