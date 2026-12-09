/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/schema/01b_reference.sql
   Purpose : Lookup and rule tables. Rules are stored as DATA, so they can
             be changed (and the change audited) without changing code.
             Rows are inserted by seed/03_reference_data.sql.
   Run as  : BLOODBANK (called by database/install.sql)
   Creates : TEST_TYPES, COMPONENT_TYPES, BLOOD_COMPATIBILITY, STATUS_TRANSITIONS
   ====================================================================== */

PROMPT --- 01b: reference and rule tables

-- ---------------------------------------------------------------------
-- TEST_TYPES: screening tests done on every donation.
-- is_infectious = 'Y' means a POSITIVE result triggers the look-back
-- cascade. ABO_RH (blood grouping) records a value instead.
-- ---------------------------------------------------------------------
CREATE TABLE test_types (
    test_code       VARCHAR2(10)   NOT NULL,
    test_name       VARCHAR2(100)  NOT NULL,
    is_infectious   CHAR(1)        NOT NULL,
    is_required     CHAR(1)        DEFAULT 'Y' NOT NULL,
    CONSTRAINT pk_test_types      PRIMARY KEY (test_code),
    CONSTRAINT ck_test_infectious CHECK (is_infectious IN ('Y', 'N')),
    CONSTRAINT ck_test_required   CHECK (is_required IN ('Y', 'N'))
);

-- ---------------------------------------------------------------------
-- COMPONENT_TYPES: products made from a donation, with shelf life and
-- the temperature range they must be stored in.
-- ---------------------------------------------------------------------
CREATE TABLE component_types (
    type_code         VARCHAR2(10)   NOT NULL,
    type_name         VARCHAR2(100)  NOT NULL,
    shelf_life_days   NUMBER(4)      NOT NULL,
    storage_min_c     NUMBER(4,1)    NOT NULL,
    storage_max_c     NUMBER(4,1)    NOT NULL,
    default_volume_ml NUMBER(4)      NOT NULL,
    CONSTRAINT pk_component_types PRIMARY KEY (type_code),
    CONSTRAINT ck_ctype_shelf     CHECK (shelf_life_days > 0),
    CONSTRAINT ck_ctype_range     CHECK (storage_min_c < storage_max_c)
);

-- ---------------------------------------------------------------------
-- BLOOD_COMPATIBILITY: which donor blood group may be given to which
-- patient blood group, per component type. Used to pre-check every
-- crossmatch before the lab officer approves it.
-- ---------------------------------------------------------------------
CREATE TABLE blood_compatibility (
    type_code       VARCHAR2(10)   NOT NULL,
    donor_group     VARCHAR2(3)    NOT NULL,
    patient_group   VARCHAR2(3)    NOT NULL,
    CONSTRAINT pk_blood_compatibility PRIMARY KEY (type_code, donor_group, patient_group),
    CONSTRAINT fk_compat_type  FOREIGN KEY (type_code) REFERENCES component_types (type_code),
    CONSTRAINT ck_compat_donor   CHECK (donor_group   IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
    CONSTRAINT ck_compat_patient CHECK (patient_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-'))
);

-- ---------------------------------------------------------------------
-- STATUS_TRANSITIONS: the state machine for donations, blood bags
-- (components) and patient requests. A status change is allowed only
-- if a row exists here for (entity, from, to, role of the person acting).
-- SYSTEM = a change made automatically by a cascade.
-- ---------------------------------------------------------------------
CREATE TABLE status_transitions (
    entity_type     VARCHAR2(12)   NOT NULL,
    from_status     VARCHAR2(20)   NOT NULL,
    to_status       VARCHAR2(20)   NOT NULL,
    allowed_role    VARCHAR2(20)   NOT NULL,
    reason_required CHAR(1)        DEFAULT 'N' NOT NULL,
    description     VARCHAR2(200),
    CONSTRAINT pk_status_transitions PRIMARY KEY (entity_type, from_status, to_status, allowed_role),
    CONSTRAINT ck_trans_entity CHECK (entity_type IN ('DONATION', 'COMPONENT', 'REQUEST')),
    CONSTRAINT ck_trans_role   CHECK (allowed_role IN ('FRONT_DESK', 'LAB_OFFICER', 'ADMIN', 'SYSTEM')),
    CONSTRAINT ck_trans_reason CHECK (reason_required IN ('Y', 'N')),
    CONSTRAINT ck_trans_diff   CHECK (from_status <> to_status)
);
