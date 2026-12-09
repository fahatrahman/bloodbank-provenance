// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/types.ts
// Shapes of the API's answers (column names come back in lower case).
export type Role = 'FRONT_DESK' | 'LAB_OFFICER' | 'ADMIN';
export type YN = 'Y' | 'N';
export type Result = 'NEGATIVE' | 'POSITIVE' | null;

export interface User { staffId: number; username: string; fullName: string; role: Role }

export interface Counts {
  alerts: number; need_sample: number; samples: number; to_give: number; to_test: number; decisions: number;
  [k: string]: number;
}

/** One state change with who / role / why (V_STATUS_TRAIL) */
export interface Step {
  entity_id: number; from_status: string | null; to_status: string; changed_at: string; who: string;
  acting_role: string; action_name: string; reason: string | null; is_automatic: YN; context_id: number;
}

export interface Tests { hiv: Result; hbv: Result; hcv: Result; syphilis: Result; malaria: Result; blood_group: string | null }

export interface Bag {
  bag_id: number; barcode: string; component: string; blood_group: string | null; status: string;
  unit_code: string | null; expires_at: string; days_left?: number;
  donation_id?: number; donation_code?: string; donor_id?: number; donor_name?: string;
  patient_id: number | null; patient_name: string | null; hospital_no?: string | null; given_at: string | null;
  request_id?: number | null; last_reason?: string | null;
}

export interface Donor {
  donor_id: number; national_id: string; full_name: string; date_of_birth?: string; sex?: string;
  blood_group: string | null; phone: string | null; eligibility: string; registered_at?: string;
  donations?: number; last_donation?: string | null; last_status?: string | null; next_donation?: string | null; ready?: 'Y' | 'N'; checked_in?: 'Y' | 'N';
}

export interface Donation extends Tests {
  donation_id: number; donation_code: string; status: string; volume_ml: number; hemoglobin: number; collected_at: string;
  collected_by?: string; tested_by?: string | null; donor_id?: number; donor_name?: string; donor_group?: string | null;
  bags?: string; corrections?: number;
}

export interface DonationJourney extends Omit<Donation, 'bags'> {
  weight_kg: number; bp_systolic: number; bp_diastolic: number; pulse: number; temperature_c: number;
  tests: Tests;
  bags: Bag[];
  steps: Step[];
  testChanges: { test_name: string; old_result: string; new_result: string; changed_at: string; who: string; reason: string | null }[];
}

export interface Patient {
  patient_id: number; hospital_no: string; full_name: string; date_of_birth?: string; sex?: string;
  blood_group: string | null; ward: string | null; requests?: number; last_status?: string | null; open_requests?: number;
}

export interface BloodRequest {
  request_id: number; component: string; units_needed: number; urgency: string; doctor_name: string; status: string;
  requested_at: string; patient_id: number; hospital_no: string; patient_name: string; patient_group: string | null;
  ward: string | null; kept: number; sent: number; given: number;
}

export interface Crossmatch {
  crossmatch_id: number; result: string; done_at: string; done_by: string; bag_id: number; barcode: string;
  blood_group: string; bag_status: string; donation_code: string; donor_id: number; donor_name: string;
  transfusion_id: number | null; given_at: string | null; revision_no: number; correction_reason: string | null;
}

/** DECISION_INPUTS: what a decision was made on, frozen at that moment */
export interface Decision {
  input_id: number; decision: 'CROSSMATCH' | 'SCREENING' | 'ISSUE'; outcome: string; revision_no: number;
  captured_at: string; crossmatch_id: number | null; bag_id: number | null; request_id: number | null;
  action_name: string; reason: string | null; who: string;
  /** the records it links, so the Where tab can link each one */
  donation_id: number | null; donor_id: number | null; patient_id: number | null;
  /** automatic decision: the person's action it came from */
  is_automatic: YN; cause_action: string | null;
  inputs: Record<string, string | number | null | Record<string, string | number | null>>;
  /** what the decision changed: its own state changes and its automatic follow-ups */
  effects: Effect[];
}

export interface Effect {
  entity: 'DONATION' | 'BAG' | 'REQUEST'; entity_id: number; label: string; from_status: string | null; to_status: string;
  action_name: string; is_automatic: YN; changed_at: string;
}

export interface Alert {
  alert_id: number; severity: string; target_role: Role; entity: string | null; entity_id: number | null;
  entity_label: string | null; donor_id: number | null; message: string; alert_status: string; created_at: string;
  acknowledged_by: string | null; acknowledged_at: string | null; ack_note: string | null; can_ack: YN;
}

export interface Unit {
  unit_id: number; unit_code: string; unit_name: string; min_temp_c: number; max_temp_c: number;
  last_temp_c: number | null; last_reading_at: string | null; bags: number;
}

/** PAYMENTS: what the desk took for a request (tests + processing, per bag) */
export interface Payment {
  payment_id: number; receipt_no: string; request_id: number; units: number;
  test_charge: number; process_charge: number; total_amount: number;
  lines: { tests: { item: string; amount: number }[]; processing: { item: string; amount: number } };
  status: 'PAID' | 'REFUNDED' | 'NOT_REFUNDED'; paid_at: string; paid_by: string;
  settled_at: string | null; settled_by: string | null; settle_note: string | null;
  component: string; patient_name: string; hospital_no: string; ward: string | null;
}

/** The price of a request before it is made (GET /requests/quote) */
export interface Quote {
  tests: { item_code: string; label: string; amount: number }[];
  processing: { item_code: string; label: string; amount: number };
  testCharge: number; perBag: number; units: number; total: number; available: number; enough: boolean;
}
