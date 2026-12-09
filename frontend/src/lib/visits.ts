// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/visits.ts
// Turns a patient's requests and history into what the screens show:
//   visits : requests made together form one visit (a new visit starts when
//            every earlier request had already finished)
//   tracks : one progress track per bag: requested -> sample -> crossmatch
//            -> issued, each step with who did it and when
import type { HistoryRow } from '../components/HistoryTable';

export interface Req {
  request_id: number; component: string; units_needed: number; urgency: string; doctor_name: string;
  status: string; requested_at: string; closed_at: string | null;
}

export function groupVisits<T extends Req>(requests: T[]): T[][] {
  const asc = [...requests].sort((a, b) => a.requested_at.localeCompare(b.requested_at));
  const visits: T[][] = [];
  for (const r of asc) {
    const cur = visits[visits.length - 1];
    const allDone = cur?.every((x) => x.closed_at && x.closed_at < r.requested_at);
    if (!cur || allDone) visits.push([r]); else cur.push(r);
  }
  return visits.reverse();   // newest visit first
}

export interface StepInfo { at: string; by: string | null; note?: string }
export interface Track {
  n: number;
  requested?: StepInfo; sample?: StepInfo; crossmatch?: StepInfo & { donor: string | null; bag: string };
  failed: { at: string; by: string | null; donor: string | null; bag: string }[];
  issued?: StepInfo; cancelled?: StepInfo & { reason: string | null };
}

export function tracksOf(r: Req, rows: HistoryRow[]): Track[] {
  const mine = rows.filter((x) => x.request_id === r.request_id).sort((a, b) => a.at.localeCompare(b.at));
  const pulled = new Set(mine.filter((x) => x.decision === 'Recalled' || x.decision === 'On hold').map((x) => x.detail));
  // a crossmatch corrected later: only the latest result for that bag counts
  const latest = new Map<string | null, string>();
  for (const x of mine) if (/^(Passed|Failed|Corrected to)/.test(x.decision)) latest.set(x.detail, x.decision);
  const counts = (x: HistoryRow, pass: boolean) => latest.get(x.detail) === x.decision &&
    (pass ? /^(Passed|Corrected to passed)$/ : /^(Failed|Corrected to failed)$/).test(x.decision);
  const req = mine.find((x) => x.decision === 'Requested');
  const sample = mine.find((x) => x.decision === 'Sample collected');
  const cancel = mine.find((x) => x.decision === 'Cancelled');
  const tracks: Track[] = Array.from({ length: r.units_needed }, (_, i) => ({
    n: i + 1, failed: [],
    requested: req && { at: req.at, by: req.by_name },
    sample: sample && { at: sample.at, by: sample.by_name },
  }));
  let k = 0;   // the bag being crossmatched now
  for (const x of mine) {
    if ((x.decision === 'Failed' || counts(x, false)) && k < tracks.length) tracks[k].failed.push({ at: x.at, by: x.by_name, donor: x.person, bag: x.detail ?? '' });
    if (counts(x, true) && !pulled.has(x.detail) && k < tracks.length) {
      tracks[k].crossmatch = { at: x.at, by: x.by_name, donor: x.person, bag: x.detail ?? '' };
      k++;
    }
  }
  for (const t of tracks) {
    const iss = t.crossmatch && mine.find((x) => x.decision === 'Issued' && x.detail === t.crossmatch!.bag);
    if (iss) t.issued = { at: iss.at, by: iss.by_name };
    if (cancel && !t.issued) t.cancelled = { at: cancel.at, by: cancel.by_name, reason: cancel.reason };
  }
  return tracks;
}
