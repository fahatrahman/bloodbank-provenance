# ER diagram (generated from the database by scripts/generate_diagrams.sql)

Core tables hold the blood bank data; CHANGE_CONTEXT, AUDIT_* , CUSTODY_LOG,
ALERTS and LOGIN_AUDIT are the provenance tables (append-only).

```mermaid
erDiagram
    ALERTS {
        NUMBER alert_id PK
        NUMBER context_id FK
        VARCHAR2 severity
        VARCHAR2 target_role
        VARCHAR2 entity
        NUMBER entity_id
        VARCHAR2 message
        VARCHAR2 alert_status
        NUMBER acknowledged_by FK
        TIMESTAMP acknowledged_at
        VARCHAR2 ack_note
        TIMESTAMP created_at
    }
    AUDIT_LOG {
        NUMBER audit_id PK
        NUMBER context_id FK
        VARCHAR2 table_name
        VARCHAR2 row_pk
        VARCHAR2 operation
        CLOB old_data
        CLOB new_data
        TIMESTAMP changed_at
        VARCHAR2 prev_hash
        VARCHAR2 row_hash
    }
    BLOOD_BAGS {
        NUMBER bag_id PK
        VARCHAR2 barcode
        NUMBER donation_id FK
        VARCHAR2 component
        VARCHAR2 blood_group
        NUMBER volume_ml
        VARCHAR2 status
        NUMBER unit_id FK
        TIMESTAMP expires_at
    }
    BLOOD_REQUESTS {
        NUMBER request_id PK
        NUMBER patient_id FK
        VARCHAR2 component
        NUMBER units_needed
        VARCHAR2 urgency
        VARCHAR2 doctor_name
        VARCHAR2 status
        TIMESTAMP requested_at
    }
    CHANGE_CONTEXT {
        NUMBER context_id PK
        NUMBER parent_context_id FK
        NUMBER staff_id FK
        VARCHAR2 acting_role
        VARCHAR2 action_name
        VARCHAR2 reason
        CHAR is_automatic
        VARCHAR2 db_user
        VARCHAR2 client_host
        TIMESTAMP started_at
    }
    CROSSMATCHES {
        NUMBER crossmatch_id PK
        NUMBER request_id FK
        NUMBER bag_id FK
        VARCHAR2 result
        NUMBER done_by FK
        TIMESTAMP done_at
        NUMBER revision_no
        NUMBER supersedes_id FK
        VARCHAR2 correction_reason
    }
    DECISION_INPUTS {
        NUMBER input_id PK
        NUMBER context_id FK
        VARCHAR2 decision
        VARCHAR2 outcome
        NUMBER revision_no
        NUMBER donation_id FK
        NUMBER bag_id FK
        NUMBER request_id FK
        NUMBER crossmatch_id FK
        NUMBER transfusion_id FK
        CLOB inputs
        TIMESTAMP captured_at
    }
    DONATIONS {
        NUMBER donation_id PK
        VARCHAR2 donation_code
        NUMBER donor_id FK
        VARCHAR2 status
        NUMBER volume_ml
        NUMBER hemoglobin
        NUMBER weight_kg
        NUMBER bp_systolic
        NUMBER bp_diastolic
        NUMBER pulse
        NUMBER temperature_c
        CHAR questions_ok
        VARCHAR2 test_hiv
        VARCHAR2 test_hbv
        VARCHAR2 test_hcv
        VARCHAR2 test_syphilis
        VARCHAR2 test_malaria
        VARCHAR2 test_blood_group
        NUMBER collected_by FK
        TIMESTAMP collected_at
        NUMBER tested_by FK
    }
    DONORS {
        NUMBER donor_id PK
        VARCHAR2 national_id
        VARCHAR2 full_name
        DATE date_of_birth
        CHAR sex
        VARCHAR2 blood_group
        VARCHAR2 phone
        VARCHAR2 eligibility
        TIMESTAMP registered_at
        TIMESTAMP checked_in_at
    }
    PATIENTS {
        NUMBER patient_id PK
        VARCHAR2 hospital_no
        VARCHAR2 full_name
        DATE date_of_birth
        CHAR sex
        VARCHAR2 blood_group
        VARCHAR2 ward
        TIMESTAMP registered_at
    }
    STAFF {
        NUMBER staff_id PK
        VARCHAR2 username
        VARCHAR2 full_name
        VARCHAR2 staff_role
        VARCHAR2 password_hash
        CHAR is_active
        TIMESTAMP created_at
    }
    STATUS_HISTORY {
        NUMBER history_id PK
        NUMBER context_id FK
        VARCHAR2 entity
        NUMBER entity_id
        VARCHAR2 from_status
        VARCHAR2 to_status
        TIMESTAMP changed_at
    }
    STATUS_RULES {
        VARCHAR2 entity PK
        VARCHAR2 from_status PK
        VARCHAR2 to_status PK
        VARCHAR2 allowed_role PK
        CHAR reason_required
        VARCHAR2 meaning
    }
    STORAGE_UNITS {
        NUMBER unit_id PK
        VARCHAR2 unit_code
        VARCHAR2 unit_name
        NUMBER min_temp_c
        NUMBER max_temp_c
        NUMBER last_temp_c
        TIMESTAMP last_reading_at
    }
    TEST_RESULT_AUDIT {
        NUMBER test_audit_id PK
        NUMBER context_id FK
        NUMBER donation_id FK
        VARCHAR2 test_name
        VARCHAR2 old_result
        VARCHAR2 new_result
        TIMESTAMP changed_at
    }
    TRANSFUSIONS {
        NUMBER transfusion_id PK
        NUMBER request_id FK
        NUMBER bag_id FK
        TIMESTAMP given_at
        NUMBER recorded_by FK
    }
    CHARGE_RATES {
        VARCHAR2 item_code PK
        VARCHAR2 kind
        VARCHAR2 label
        VARCHAR2 component
        NUMBER amount
        NUMBER sort_no
    }
    PAYMENTS {
        NUMBER payment_id PK
        VARCHAR2 receipt_no
        NUMBER request_id FK
        NUMBER units
        NUMBER test_charge
        NUMBER process_charge
        NUMBER total_amount
        CLOB lines
        VARCHAR2 status
        NUMBER paid_by FK
        TIMESTAMP paid_at
        NUMBER settled_by FK
        TIMESTAMP settled_at
        VARCHAR2 settle_note
    }
    BLOOD_BAGS ||--o{ CROSSMATCHES : "bag_id"
    BLOOD_BAGS ||--o{ TRANSFUSIONS : "bag_id"
    BLOOD_REQUESTS ||--o{ CROSSMATCHES : "request_id"
    BLOOD_REQUESTS ||--o| PAYMENTS : "request_id"
    STAFF ||--o{ PAYMENTS : "paid_by"
    STAFF ||--o{ PAYMENTS : "settled_by"
    BLOOD_REQUESTS ||--o{ TRANSFUSIONS : "request_id"
    CHANGE_CONTEXT ||--o{ ALERTS : "context_id"
    CHANGE_CONTEXT ||--o{ AUDIT_LOG : "context_id"
    CHANGE_CONTEXT ||--o{ CHANGE_CONTEXT : "parent_context_id"
    CHANGE_CONTEXT ||--o{ STATUS_HISTORY : "context_id"
    CHANGE_CONTEXT ||--o{ TEST_RESULT_AUDIT : "context_id"
    CHANGE_CONTEXT ||--o{ DECISION_INPUTS : "context_id"
    CROSSMATCHES ||--o| CROSSMATCHES : "supersedes_id"
    CROSSMATCHES ||--o{ DECISION_INPUTS : "crossmatch_id"
    TRANSFUSIONS ||--o{ DECISION_INPUTS : "transfusion_id"
    DONATIONS ||--o{ DECISION_INPUTS : "donation_id"
    BLOOD_BAGS ||--o{ DECISION_INPUTS : "bag_id"
    BLOOD_REQUESTS ||--o{ DECISION_INPUTS : "request_id"
    DONATIONS ||--o{ BLOOD_BAGS : "donation_id"
    DONATIONS ||--o{ TEST_RESULT_AUDIT : "donation_id"
    DONORS ||--o{ DONATIONS : "donor_id"
    PATIENTS ||--o{ BLOOD_REQUESTS : "patient_id"
    STAFF ||--o{ ALERTS : "acknowledged_by"
    STAFF ||--o{ CHANGE_CONTEXT : "staff_id"
    STAFF ||--o{ CROSSMATCHES : "done_by"
    STAFF ||--o{ DONATIONS : "collected_by"
    STAFF ||--o{ DONATIONS : "tested_by"
    STAFF ||--o{ TRANSFUSIONS : "recorded_by"
    STORAGE_UNITS ||--o{ BLOOD_BAGS : "unit_id"
```
