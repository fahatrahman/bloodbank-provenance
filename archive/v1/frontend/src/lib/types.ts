// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/types.ts
// Shapes of the API's answers (column names come back in lower case).
export type Role = 'FRONT_DESK' | 'LAB_OFFICER' | 'ADMIN';
export type YN = 'Y' | 'N';

export interface User { staffId: number; username: string; fullName: string; role: Role; facilityId: number }

export interface Lookups {
  facilities: { facility_id: number; facility_name: string; facility_type: string }[];
  units: { unit_id: number; unit_code: string; unit_type: string; min_temp_c: number; max_temp_c: number; unit_status: string; facility_name: string }[];
  componentTypes: { type_code: string; type_name: string; shelf_life_days: number }[];
  testTypes: { test_code: string; test_name: string; is_infectious: YN }[];
}

export interface Alert {
  alert_id: number; alert_type: string; severity: string; target_role: Role; entity_type: string; entity_id: number;
  message: string; alert_status: string; created_at: string; context_id: number | null;
  acknowledged_by: string | null; acknowledged_at: string | null; ack_note: string | null; can_ack: YN;
}

export interface Dashboard {
  stock: { type_code: string; blood_group: string; bags: number }[];
  requests: { status: string; n: number }[];
  bagStatuses: { status: string; n: number }[];
  openAlerts: { n: number };
  today: { actions: number; cascades: number | null };
}

export interface Donor {
  donor_id: number; national_id: string; full_name: string; blood_group: string | null;
  eligibility_status: string; deferred_until: string | null; last_donation: string | null;
}
export interface Patient { patient_id: number; hospital_no: string; full_name: string; blood_group: string | null; ward: string | null; facility_name: string }

export interface RequestRow {
  request_id: number; patient_id: number; hospital_no: string; patient: string; patient_group: string | null;
  type_code: string; units_requested: number; urgency: string; status: string; requesting_doctor: string;
  requested_at: string; units_ready: number;
}
export interface RequestDetail {
  request: RequestRow & Record<string, unknown>;
  crossmatches: {
    crossmatch_id: number; component_id: number; barcode: string; blood_group: string; bag_status: string;
    system_check: string; lab_result: string; approval_status: string; approval_reason: string | null;
    performed_at: string; performed_by: string; approved_by: string | null;
  }[];
  transfusions: { transfusion_id: number; barcode: string; started_at: string; is_emergency: YN; emergency_reason: string | null; reactions: number }[];
  history: StatusHistory[];
}
export interface StatusHistory { changed_at: string; from_status: string | null; to_status: string; acting_role: string; who: string; reason: string | null; is_override: YN }

export interface Donation {
  donation_id: number; donation_code: string; status: string; created_at: string; collection_time: string | null;
  volume_ml: number | null; donor_id: number; donor: string; donor_group: string | null; pending_tests: number; bags: number;
}
export interface LabTest { test_code: string; test_name: string; is_infectious: YN; result: string; result_value: string | null; tested_at: string | null; tested_by: string | null }

export interface Bag {
  component_id: number; barcode: string; type_code: string; blood_group: string; volume_ml: number; status: string;
  unit_code: string | null; facility_name: string; expires_at: string; days_left: number;
}
export interface Candidate { component_id: number; barcode: string; blood_group: string; volume_ml: number; expires_at: string; unit_code: string | null; rule_check: string }

export interface Unit {
  unit_id: number; unit_code: string; unit_type: string; min_temp_c: number; max_temp_c: number; unit_status: string;
  facility_name: string; bags_in_stock: number; last_temp: number | null; last_reading: string | null;
}
export interface Reading { reading_id: number; reading_time: string; temperature_c: number; reading_source: string; recorded_by: string | null; out_of_range: YN }

export interface BagEvent {
  at: string; event: string; detail: string; role: string; who: string; reason: string | null;
  context_id: number | null; action_name: string; is_cascade: YN; is_override: YN;
}
export interface BagTrace {
  bag: { component_id: number; barcode: string; type_code: string; blood_group: string; volume_ml: number; status: string; prepared_at: string; expires_at: string; unit_code: string | null; facility_name: string };
  events: BagEvent[];
}
export interface ContextStep { step: number; context_id: number; started_at: string; action_name: string; acting_role: string; who: string; reason: string | null; is_cascade: YN }
export interface ContextNode {
  depth: number; context_id: number; parent_context_id: number | null; started_at: string; action_name: string;
  acting_role: string; who: string; reason: string | null; rows_changed: number; tables: string | null;
}

export interface AuditRow {
  audit_id: number; changed_at: string; table_name: string; row_pk: string; operation: string; context_id: number;
  parent_context_id: number | null; action_name: string; acting_role: string; who: string; reason: string | null;
  is_cascade: YN; old_data: string | null; new_data: string | null;
}
export interface StaffRow {
  staff_id: number; full_name: string; username: string; staff_role: Role; is_active: YN; facility_name: string;
  has_password: YN; last_login: string | null;
}

/** a donation in the lab's Tests section, with its results */
export interface TestCase {
  donation_id: number; donation_code: string; status: string; collection_time: string | null; donor_id: number; donor: string;
  donor_group: string | null; eligibility_status: string; bags: number; last_tested: string | null; corrections: number;
  tests: LabTest[];
}
/** one line of a donation's lab report history (AUDIT_LAB_RESULTS) */
export interface LabChange {
  lab_audit_id: number; changed_at: string; test_code: string; old_result: string | null; new_result: string;
  old_value: string | null; new_value: string | null; who: string; reason: string | null; action_name: string; context_id: number;
}
export type Counts = Record<string, number>;
/** one action in the audit trail (one CHANGE_CONTEXT that a person or the system started) */
export interface ActionRow {
  context_id: number; started_at: string; action_name: string; acting_role: string; who: string; reason: string | null;
  rows_changed: number; follow_ups: number; tables: string | null; first_row: string | null;
}
export interface ActionDetail {
  steps: { depth: number; context_id: number; parent_context_id: number | null; started_at: string; action_name: string;
    acting_role: string; who: string; reason: string | null; is_cascade: YN; db_user: string; client_identifier: string | null }[];
  changes: { audit_id: number; context_id: number; changed_at: string; table_name: string; row_pk: string; operation: string;
    old_data: string | null; new_data: string | null }[];
  cause: { step: number; context_id: number; action_name: string; acting_role: string; who: string; reason: string | null }[];
}
