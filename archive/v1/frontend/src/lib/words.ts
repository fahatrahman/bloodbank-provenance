// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/words.ts
// Plain-language wording for the screens: what each state means, and a
// readable name for each recorded action (CHANGE_CONTEXT.action_name).

export const STATUS_HELP: Record<string, string> = {
  // bags
  QUARANTINED: 'In quarantine. Not usable until the tests are clear or the admin decides.',
  AVAILABLE: 'In stock and safe to give to a matching patient.',
  RESERVED: 'Set aside for one patient after a successful crossmatch.',
  ISSUED: 'Sent out of the lab to the patient’s ward.',
  TRANSFUSED: 'Given to the patient.',
  RECALLED: 'Was sent to a ward but must not be used. Waiting to come back.',
  DISCARDED: 'Destroyed. Can never be used.',
  EXPIRED: 'Past its use-by date. Can never be used.',
  PROCESSED: 'Used up to make other bags (split or pooled).',
  // donations
  REGISTERED: 'Donor has arrived. Blood not taken yet.',
  COLLECTED: 'Blood taken. Waiting to be separated into bags.',
  SEPARATED: 'Separated into bags. Waiting for test results.',
  CLEARED: 'Every test was negative. Its bags were released to stock.',
  REJECTED: 'A test was positive. Its bags were withdrawn.',
  // requests
  REQUESTED: 'Doctor asked for blood. Patient sample not taken yet.',
  SAMPLE_COLLECTED: 'Patient sample is with the lab.',
  CROSSMATCHING: 'The lab is testing bags against the patient.',
  APPROVED: 'Matching bags are reserved. Waiting to be sent out.',
  NO_MATCH: 'No matching blood in stock right now.',
  DELIVERED: 'Bags are on the ward.',
  COMPLETED: 'Finished: every bag was given.',
  CANCELLED: 'Cancelled.',
  // donors
  ELIGIBLE: 'Can donate.',
  TEMP_DEFERRED: 'Cannot donate until the date shown.',
  PERM_DEFERRED: 'Can never donate again.',
};

const ACTIONS: Record<string, string> = {
  SEPARATE_COMPONENTS: 'Bag made from the donation',
  TEST_CLEARANCE: 'Cleared: every test negative',
  INHERIT_CLEARANCE: 'Cleared together with its source bag',
  MOVE_COMPONENT: 'Moved to another fridge',
  QUARANTINE_COMPONENT: 'Quarantined by the lab',
  UNATTRIBUTED_DIRECT_SQL: 'Changed with plain SQL, outside the app',
  RELEASE_COMPONENT: 'Released back to stock by the admin',
  DISCARD_COMPONENT: 'Discarded by the admin',
  APPROVE_CROSSMATCH: 'Crossmatch approved',
  CROSSMATCH_APPROVED: 'Reserved for the patient',
  REJECT_CROSSMATCH: 'Crossmatch rejected',
  PERFORM_CROSSMATCH: 'Tested against a patient',
  ISSUE_COMPONENTS: 'Sent to the ward',
  CONFIRM_DELIVERY: 'Arrived on the ward',
  RECORD_TRANSFUSION: 'Given to the patient',
  TRANSFUSION_RECORDED: 'Given to the patient',
  BAG_WITHDRAWN: 'Withdrawn',
  TEMP_EXCURSION: 'Fridge went out of safe temperature',
  RECORD_TEMPERATURE: 'Fridge temperature recorded',
  SENSOR_READING: 'Fridge sensor reading',
  LOOKBACK: 'Donor found infected (look-back)',
  REACTION_TRACEBACK: 'Patient reaction traced back',
  REPORT_REACTION: 'Patient reaction reported',
  EMERGENCY_RELEASE: 'Emergency release, no crossmatch yet',
  EMERGENCY_FOLLOWUP: 'Emergency crossmatch follow-up',
  RECORD_LATE_CROSSMATCH: 'Crossmatch done after the emergency',
  RELEASE_RESERVATIONS: 'Reservation released',
  POOL_COMPONENTS: 'Pooled with other bags',
  SPLIT_COMPONENT: 'Split into smaller bags',
  EXPIRE_COMPONENTS: 'Expired',
  RECORD_TEST_RESULT: 'Test result entered',
  RECORD_TEST_REPORT: 'Lab test report entered',
  DONOR_HOLD: 'Donor’s other bags quarantined',
  RECORD_COLLECTION: 'Blood collected',
  REGISTER_DONATION: 'Donation started',
  REGISTER_DONOR: 'Donor registered',
  REGISTER_PATIENT: 'Patient registered',
  CREATE_REQUEST: 'Blood requested',
  MARK_SAMPLE_COLLECTED: 'Patient sample taken',
  MARK_NO_MATCH: 'No matching blood',
  CANCEL_REQUEST: 'Request cancelled',
  ACKNOWLEDGE_ALERT: 'Alert acknowledged',
  ADMIN_CORRECT_RECORD: 'Record corrected by the admin',
  ADMIN_DELETE_RECORD: 'Record deleted by the admin',
  CHANGE_STATUS: 'State changed',
  ADMIN_OVERRIDE: 'State forced by the admin',
  CREATE_STAFF: 'Staff account created',
  SET_PASSWORD: 'Password changed',
  SET_STAFF_ACTIVE: 'Account enabled or disabled',
  SEED_MASTER_DATA: 'Initial data loaded',
};

export function actionText(name: string | null | undefined): string {
  if (!name) return 'Change';
  return ACTIONS[name] ?? name.charAt(0) + name.slice(1).replace(/_/g, ' ').toLowerCase();
}

export const TABLE_TEXT: Record<string, string> = {
  DONORS: 'Donor', DONATIONS: 'Donation', LAB_TESTS: 'Test result', BLOOD_COMPONENTS: 'Bag',
  COMPONENT_LINEAGE: 'Bag family link', PATIENTS: 'Patient', TRANSFUSION_REQUESTS: 'Blood request',
  CROSSMATCHES: 'Crossmatch', TRANSFUSIONS: 'Transfusion', ADVERSE_REACTIONS: 'Patient reaction', STAFF: 'Staff account',
  STORAGE_UNITS: 'Fridge', FACILITIES: 'Facility', STATUS_TRANSITIONS: 'State rule', BLOOD_COMPATIBILITY: 'Compatibility rule',
  TEST_TYPES: 'Test type', COMPONENT_TYPES: 'Component type',
};

export const pretty = (s: string | null | undefined) =>
  s ? s.charAt(0) + s.slice(1).replace(/_/g, ' ').toLowerCase() : '-';

export const ROLE_TEXT: Record<string, string> = { FRONT_DESK: 'front desk', LAB_OFFICER: 'lab officer', ADMIN: 'admin', SYSTEM: 'automatic' };
