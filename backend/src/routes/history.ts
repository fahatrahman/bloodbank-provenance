// Blood Bank Provenance System - CSE464 Term Project
// backend/src/routes/history.ts
// The simple history tables shown on the patient, request and donor pages:
// one row per decision - Time | Decision | Donor / Patient | By. Built from
// the provenance the database keeps (STATUS_HISTORY + CHANGE_CONTEXT via
// V_STATUS_TRAIL, CROSSMATCHES, TRANSFUSIONS, PAYMENTS). Nothing here is ever erased:
// a changed decision is a new row.
import { query } from '../db/oracle.js';

export interface HistoryRow {
  at: string; decision: string; detail: string | null; person: string | null; person_id: number | null;
  by_name: string | null; reason: string | null; request_id: number | null; donation_id?: number | null;
}

const S = 'CAST(NULL AS VARCHAR2(400))';
const N = 'CAST(NULL AS NUMBER)';

/** A patient's requests: requested, paid, sample, every crossmatch (with the donor), issued, refunded */
export function patientHistory(filter: 'patient' | 'request', key: number) {
  const where = filter === 'patient' ? 'r.patient_id = :k' : 'r.request_id = :k';
  return query<HistoryRow>(
    `SELECT * FROM (
       SELECT h.changed_at AS at,
              DECODE(h.to_status, 'REQUESTED', 'Requested', 'SAMPLE_COLLECTED', 'Sample collected',
                     'COMPLETED', 'Completed', 'Cancelled') AS decision,
              r.units_needed || ' ' || DECODE(r.component, 'RBC', 'RCC', 'PLASMA', 'FFP', 'PLT') AS detail,
              ${S} AS person, ${N} AS person_id, h.who AS by_name,
              CASE WHEN h.to_status = 'CANCELLED' THEN h.reason END AS reason, r.request_id
       FROM v_status_trail h JOIN blood_requests r ON h.entity = 'REQUEST' AND h.entity_id = r.request_id
       WHERE h.to_status IN ('REQUESTED', 'SAMPLE_COLLECTED', 'COMPLETED', 'CANCELLED') AND ${where}
       UNION ALL
       SELECT x.done_at,
              CASE WHEN x.revision_no > 1 THEN 'Corrected to ' || DECODE(x.result, 'COMPATIBLE', 'passed', 'failed')
                   ELSE DECODE(x.result, 'COMPATIBLE', 'Passed', 'Failed') END, b.barcode,
              d.full_name, d.donor_id, s.full_name, NVL(x.correction_reason, ${S}), r.request_id
       FROM crossmatches x
       JOIN blood_requests r ON r.request_id = x.request_id
       JOIN blood_bags b ON b.bag_id = x.bag_id JOIN donations dn ON dn.donation_id = b.donation_id
       JOIN donors d ON d.donor_id = dn.donor_id JOIN staff s ON s.staff_id = x.done_by
       WHERE ${where}
       UNION ALL
       SELECT t.given_at, 'Issued', b.barcode, d.full_name, d.donor_id, s.full_name, ${S}, r.request_id
       FROM transfusions t
       JOIN blood_requests r ON r.request_id = t.request_id
       JOIN blood_bags b ON b.bag_id = t.bag_id JOIN donations dn ON dn.donation_id = b.donation_id
       JOIN donors d ON d.donor_id = dn.donor_id JOIN staff s ON s.staff_id = t.recorded_by
       WHERE ${where}
       UNION ALL   -- the payment taken at the desk, and what happened to it on cancelling
       SELECT y.paid_at, 'Paid', 'Tk ' || TO_CHAR(y.total_amount, 'FM999,990') || ' · ' || y.receipt_no,
              ${S}, ${N}, s.full_name, ${S}, r.request_id
       FROM payments y JOIN blood_requests r ON r.request_id = y.request_id JOIN staff s ON s.staff_id = y.paid_by
       WHERE ${where}
       UNION ALL
       SELECT y.settled_at, DECODE(y.status, 'REFUNDED', 'Refunded', 'Not refunded'),
              'Tk ' || TO_CHAR(y.total_amount, 'FM999,990') || ' · ' || y.receipt_no,
              ${S}, ${N}, s.full_name,
              CASE WHEN y.status = 'NOT_REFUNDED' THEN 'Cancelled after the crossmatch was done' END, r.request_id
       FROM payments y JOIN blood_requests r ON r.request_id = y.request_id JOIN staff s ON s.staff_id = y.settled_by
       WHERE y.status <> 'PAID' AND ${where}
       UNION ALL   -- a passed bag pulled back before it was given
       SELECT h.changed_at, DECODE(h.to_status, 'RECALLED', 'Recalled', 'On hold'), b.barcode,
              d.full_name, d.donor_id, h.who, h.reason, r.request_id
       FROM v_crossmatch_now x
       JOIN blood_requests r ON r.request_id = x.request_id
       JOIN blood_bags b ON b.bag_id = x.bag_id JOIN donations dn ON dn.donation_id = b.donation_id
       JOIN donors d ON d.donor_id = dn.donor_id
       JOIN v_status_trail h ON h.entity = 'BAG' AND h.entity_id = x.bag_id AND h.changed_at > x.done_at
       WHERE x.result = 'COMPATIBLE' AND h.to_status IN ('QUARANTINED', 'RECALLED') AND ${where}
     ) ORDER BY at`, { k: key });
}

/** A donor's blood: donated, passed / failed, issued to whom, later holds */
export function donorHistory(donorId: number) {
  return query<HistoryRow>(
    `SELECT * FROM (
       SELECT dn.collected_at AS at, 'Donated' AS decision,
              dn.donation_code || ' · ' || dn.volume_ml || ' ml · Hb ' || dn.hemoglobin AS detail,
              ${S} AS person, ${N} AS person_id, s.full_name AS by_name, ${S} AS reason, ${N} AS request_id,
              dn.donation_id
       FROM donations dn JOIN staff s ON s.staff_id = dn.collected_by
       WHERE dn.donor_id = :d
       UNION ALL
       SELECT h.changed_at,
              CASE WHEN h.to_status = 'PASSED' THEN 'Passed, stored'
                   WHEN h.from_status = 'PASSED' THEN 'Failed later'
                   ELSE 'Failed, discarded' END,
              CASE WHEN h.to_status = 'PASSED' THEN
                (SELECT LISTAGG(b.barcode || NVL2(u.unit_code, ' in ' || u.unit_code, ''), ', ')
                        WITHIN GROUP (ORDER BY b.bag_id)
                 FROM blood_bags b LEFT JOIN storage_units u ON u.unit_id = b.unit_id WHERE b.donation_id = dn.donation_id)
                ELSE dn.donation_code END,
              ${S}, ${N}, h.who, CASE WHEN h.from_status = 'PASSED' THEN h.reason END, ${N}, dn.donation_id
       FROM v_status_trail h JOIN donations dn ON h.entity = 'DONATION' AND h.entity_id = dn.donation_id
       WHERE dn.donor_id = :d AND h.to_status IN ('PASSED', 'FAILED')
       UNION ALL
       SELECT t.given_at, 'Issued', b.barcode, p.full_name, p.patient_id, s.full_name, ${S}, t.request_id, dn.donation_id
       FROM transfusions t
       JOIN blood_bags b ON b.bag_id = t.bag_id JOIN donations dn ON dn.donation_id = b.donation_id
       JOIN blood_requests r ON r.request_id = t.request_id JOIN patients p ON p.patient_id = r.patient_id
       JOIN staff s ON s.staff_id = t.recorded_by
       WHERE dn.donor_id = :d
       UNION ALL   -- a stored bag that was held, recalled, released, thrown away or expired later
       SELECT h.changed_at,
              CASE WHEN h.to_status = 'QUARANTINED' AND h.from_status = 'RECALLED' THEN 'Returned'
                   WHEN h.to_status = 'QUARANTINED' THEN 'On hold'
                   WHEN h.to_status = 'RECALLED' THEN 'Recalled'
                   WHEN h.to_status = 'IN_STOCK' THEN 'Released'
                   WHEN h.to_status = 'DISCARDED' THEN 'Discarded'
                   ELSE 'Expired' END,
              b.barcode, ${S}, ${N}, h.who, h.reason, ${N}, dn.donation_id
       FROM v_status_trail h JOIN blood_bags b ON h.entity = 'BAG' AND h.entity_id = b.bag_id
       JOIN donations dn ON dn.donation_id = b.donation_id
       WHERE dn.donor_id = :d
         AND (h.to_status IN ('QUARANTINED', 'RECALLED', 'EXPIRED')
              OR (h.to_status = 'IN_STOCK' AND h.from_status = 'QUARANTINED')
              OR (h.to_status = 'DISCARDED' AND h.from_status <> 'IN_TESTING'))
     ) ORDER BY at`, { d: donorId });
}
