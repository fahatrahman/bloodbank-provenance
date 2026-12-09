// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/words.ts
// Plain-language wording: what each state means, the names of the tests
// and actions, and one short line for where a bag ended up.
import type { Bag } from './types';
import { fmtDate } from './api';

export const STATUS_HELP: Record<string, string> = {
  // donations
  COLLECTED: 'Blood taken. Tests not started yet.',
  TESTING: 'Screening tests in progress.',
  PASSED: 'Every test negative: the bags went into stock.',
  FAILED: 'A test was positive (or the lab failed it later): its bags were withdrawn.',
  // bags
  IN_TESTING: 'Waiting for the donation\'s test results.',
  IN_STOCK: 'In the fridge, safe to use.',
  RESERVED: 'Kept for one patient after a compatible crossmatch.',
  ISSUED: 'Sent to the patient\'s ward.',
  TRANSFUSED: 'Given to the patient.',
  QUARANTINED: 'Held in the lab. Not usable until the admin decides.',
  RECALLED: 'Was sent to a ward but must not be used. Waiting to come back.',
  DISCARDED: 'Destroyed.',
  EXPIRED: 'Past its use-by date.',
  // requests
  REQUESTED: 'Doctor asked for blood. Patient sample not taken yet.',
  SAMPLE_COLLECTED: 'Patient sample sent to the lab.',
  CROSSMATCHING: 'The lab is testing bags against the patient\'s sample.',
  CROSSMATCH_DONE: 'Enough compatible bags kept. Ready to send.',
  NO_MATCH: 'No compatible blood in stock right now.',
  COMPLETED: 'Every bag was given.',
  CANCELLED: 'Cancelled.',
  // donors
  ELIGIBLE: 'Can donate.',
  DEFERRED: 'May not donate (a failed donation).',
};

export const TEST_NAMES: { key: 'hiv' | 'hbv' | 'hcv' | 'syphilis' | 'malaria'; label: string }[] = [
  { key: 'hiv', label: 'HIV' },
  { key: 'hbv', label: 'Hep B' },
  { key: 'hcv', label: 'Hep C' },
  { key: 'syphilis', label: 'Syphilis' },
  { key: 'malaria', label: 'Malaria' },
];

export const COMPONENT: Record<string, string> = { RBC: 'Red cells', PLASMA: 'Plasma', PLATELETS: 'Platelets' };

const ACTIONS: Record<string, string> = {
  REGISTER_DONOR: 'Donor registered', CHECK_IN_DONOR: 'Sent to lab', UPDATE_DONOR: 'Donor details changed',
  REGISTER_PATIENT: 'Patient registered', UPDATE_PATIENT: 'Patient details changed',
  REQUEST_BLOOD: 'Blood requested', MARK_SAMPLE_COLLECTED: 'Sample collected', CANCEL_REQUEST: 'Request cancelled',
  RECORD_TRANSFUSION: 'Blood given',
  COLLECT_BLOOD: 'Blood collected', START_TESTING: 'Testing started', RECORD_TESTS: 'Test results entered',
  FAIL_DONATION: 'Donation marked failed', START_CROSSMATCH: 'Crossmatch started', CROSSMATCH_BAG: 'Bag crossmatched',
  FINISH_CROSSMATCH: 'Crossmatch complete', CROSSMATCH_COMPLETE: 'Crossmatch complete', GIVE_BLOOD: 'Issued', GIVE_BAG: 'Bag issued', MARK_NO_MATCH: 'No match', ISSUE_BLOOD: 'Blood sent to ward',
  QUARANTINE_BAG: 'Bag quarantined', RETURN_BAG: 'Recalled bag returned', MOVE_BAG: 'Bag moved',
  RECORD_TEMPERATURE: 'Temperature recorded', RELEASE_BAG: 'Bag released', DISCARD_BAG: 'Bag discarded',
  CREATE_STAFF: 'Account created', SET_PASSWORD: 'Password set', ENABLE_STAFF: 'Account enabled',
  DISABLE_STAFF: 'Account disabled', ACKNOWLEDGE_ALERT: 'Alert acknowledged',
  SIGN_IN: 'Signed in', SIGN_IN_FAILED: 'Failed sign-in', EXPIRE_BAGS: 'Expiry check',
  // automatic follow-ups
  SCREENING_DECISION: 'Result decided by the tests', BAGS_TO_STOCK: 'Bags moved to stock',
  DONATION_FAILED: 'Bags withdrawn (donation failed)', REQUEST_REOPENED: 'Request reopened',
  BAG_RESERVED: 'Bag kept for patient', BAG_GIVEN: 'Bag marked given',
  FRIDGE_FAULT: 'Fridge out of range', RESERVATION_RELEASED: 'Kept bags released',
};
export const actionLabel = (a: string) => ACTIONS[a] ?? a.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export const statusWord = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** Where the bag is now, in a few words */
export function bagFate(b: Bag): { text: string; tone: 'good' | 'bad' | 'wait' | 'given' } {
  switch (b.status) {
    case 'IN_TESTING': return { text: 'Waiting for tests', tone: 'wait' };
    case 'IN_STOCK': return { text: `In stock · ${b.unit_code ?? ''}`, tone: 'good' };
    case 'RESERVED': return { text: 'Kept for a patient', tone: 'good' };
    case 'ISSUED': return { text: 'Sent to patient', tone: 'good' };
    case 'TRANSFUSED': return { text: `Given to ${b.patient_name ?? 'a patient'} · ${fmtDate(b.given_at)}`, tone: 'given' };
    case 'QUARANTINED': return { text: 'On hold', tone: 'bad' };
    case 'RECALLED': return { text: 'Recalled', tone: 'bad' };
    case 'DISCARDED': return { text: 'Discarded', tone: 'bad' };
    case 'EXPIRED': return { text: 'Expired', tone: 'bad' };
    default: return { text: statusWord(b.status), tone: 'wait' };
  }
}

/** The next thing to do on a request, and who does it */
export function nextStep(status: string, kept = 0, needed = 0): { who: 'Front desk' | 'Lab' | ''; text: string } {
  switch (status) {
    case 'REQUESTED': return { who: 'Lab', text: 'Collect sample' };
    case 'SAMPLE_COLLECTED':
    case 'CROSSMATCHING': return { who: 'Lab', text: `Crossmatch ${kept}/${needed}` };
    case 'NO_MATCH': return { who: 'Lab', text: 'Waiting' };
    case 'CROSSMATCH_DONE':
    case 'ISSUED': return { who: 'Lab', text: 'Issue' };
    case 'COMPLETED': return { who: '', text: 'Issued' };
    default: return { who: '', text: 'Cancelled' };
  }
}

/** A status change written as what happened, for the history timelines */
export const STEP_WORDS: Record<string, string> = {
  COLLECTED: 'Blood taken', TESTING: 'Testing', PASSED: 'Passed: to stock', FAILED: 'Failed: discarded',
  IN_TESTING: 'Bagged', IN_STOCK: 'In stock', RESERVED: 'Crossmatch passed', ISSUED: 'Sent to patient',
  TRANSFUSED: 'Given', QUARANTINED: 'On hold', RECALLED: 'Recalled', DISCARDED: 'Discarded', EXPIRED: 'Expired',
  REQUESTED: 'Requested', SAMPLE_COLLECTED: 'Sample collected', CROSSMATCHING: 'Crossmatching',
  CROSSMATCH_DONE: 'Crossmatch done', NO_MATCH: 'No match', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
};

/** Taka, as on a receipt: Tk 1,055 */
export const tk = (n: number | string) => `Tk ${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** A cancelled request gets its money back only before the crossmatch is done */
export const REFUNDABLE = ['REQUESTED', 'SAMPLE_COLLECTED', 'CROSSMATCHING', 'NO_MATCH'];
