/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/seed/03_reference_data.sql
   Purpose : Reference data the system needs before it can run:
             test types, component types, blood compatibility rules and
             the state machine (STATUS_TRANSITIONS).
   Run as  : BLOODBANK (called by database/install.sql)
   Note    : Runs BEFORE the audit triggers exist, so these rows are the
             baseline. Any later change to them IS audited.
   ====================================================================== */

PROMPT --- 03: reference data

-- ---------------------------------------------------------------------
-- Screening tests (infectious = a POSITIVE result starts the look-back)
-- ---------------------------------------------------------------------
INSERT INTO test_types (test_code, test_name, is_infectious) VALUES ('HIV',      'HIV-1/2 antibody and antigen',       'Y');
INSERT INTO test_types (test_code, test_name, is_infectious) VALUES ('HBV',      'Hepatitis B surface antigen',        'Y');
INSERT INTO test_types (test_code, test_name, is_infectious) VALUES ('HCV',      'Hepatitis C antibody',               'Y');
INSERT INTO test_types (test_code, test_name, is_infectious) VALUES ('SYPHILIS', 'Syphilis (Treponema pallidum)',      'Y');
INSERT INTO test_types (test_code, test_name, is_infectious) VALUES ('MALARIA',  'Malaria parasite',                   'Y');
INSERT INTO test_types (test_code, test_name, is_infectious) VALUES ('ABO_RH',   'ABO and Rh(D) blood grouping',       'N');

-- ---------------------------------------------------------------------
-- Component types: shelf life and storage temperature
-- ---------------------------------------------------------------------
INSERT INTO component_types VALUES ('RBC',       'Red cell concentrate (RCC)',     42,   2,    6, 280);
INSERT INTO component_types VALUES ('PLASMA',    'Fresh frozen plasma (FFP)',     365, -40,  -18, 250);
INSERT INTO component_types VALUES ('PLATELETS', 'Platelet concentrate',            5,  20,   24,  50);
INSERT INTO component_types VALUES ('CRYO',      'Cryoprecipitate',               365, -40,  -18,  20);

-- ---------------------------------------------------------------------
-- Blood compatibility rules (donor group -> patient group)
--   Red cells and platelets : the patient must not have antibodies against
--                             the donor's red cells (O- = universal donor).
--   Plasma and cryo         : the reverse rule (AB = universal plasma donor);
--                             Rh does not matter.
-- ---------------------------------------------------------------------
DECLARE
    TYPE t_groups IS TABLE OF VARCHAR2(3);
    v_groups t_groups := t_groups('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+');

    FUNCTION abo(p_group VARCHAR2) RETURN VARCHAR2 IS
    BEGIN
        RETURN RTRIM(p_group, '+-');
    END;

    FUNCTION rh(p_group VARCHAR2) RETURN VARCHAR2 IS
    BEGIN
        RETURN SUBSTR(p_group, -1);
    END;

    -- Can red cells of group d be given to patient group p?
    FUNCTION red_cell_ok(d VARCHAR2, p VARCHAR2) RETURN BOOLEAN IS
        abo_ok BOOLEAN;
    BEGIN
        abo_ok := abo(d) = 'O' OR abo(d) = abo(p) OR abo(p) = 'AB';
        RETURN abo_ok AND (rh(d) = '-' OR rh(p) = '+');
    END;

    -- Can plasma of group d be given to patient group p?
    FUNCTION plasma_ok(d VARCHAR2, p VARCHAR2) RETURN BOOLEAN IS
    BEGIN
        RETURN abo(d) = 'AB' OR abo(d) = abo(p) OR abo(p) = 'O';
    END;
BEGIN
    FOR i IN 1 .. v_groups.COUNT LOOP
        FOR j IN 1 .. v_groups.COUNT LOOP
            IF red_cell_ok(v_groups(i), v_groups(j)) THEN
                INSERT INTO blood_compatibility VALUES ('RBC',       v_groups(i), v_groups(j));
                INSERT INTO blood_compatibility VALUES ('PLATELETS', v_groups(i), v_groups(j));
            END IF;
            IF plasma_ok(v_groups(i), v_groups(j)) THEN
                INSERT INTO blood_compatibility VALUES ('PLASMA', v_groups(i), v_groups(j));
                INSERT INTO blood_compatibility VALUES ('CRYO',   v_groups(i), v_groups(j));
            END IF;
        END LOOP;
    END LOOP;
END;
/

-- ---------------------------------------------------------------------
-- STATUS_TRANSITIONS: the state machine.
-- SYSTEM rows are moves made automatically by cascades.
-- ADMIN may additionally force any move with a reason (flagged as override).
-- Rule: a LAB_OFFICER may never discard anything; they can only put a
-- bag back into QUARANTINE (or recall an issued one). Destroying a
-- donation or bag, and releasing a bag from quarantine, is the ADMIN's
-- decision. Automatic SYSTEM discards remain for a confirmed positive test.
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE tmp_add_transition (
    p_entity VARCHAR2, p_from VARCHAR2, p_to VARCHAR2, p_role VARCHAR2,
    p_reason CHAR, p_desc VARCHAR2) IS
BEGIN
    INSERT INTO status_transitions (entity_type, from_status, to_status, allowed_role, reason_required, description)
    VALUES (p_entity, p_from, p_to, p_role, p_reason, p_desc);
END;
/

BEGIN
    -- DONATION: REGISTERED -> COLLECTED -> SEPARATED -> CLEARED / REJECTED
    tmp_add_transition('DONATION', 'REGISTERED', 'COLLECTED',  'LAB_OFFICER', 'N', 'Blood collected from the donor');
    tmp_add_transition('DONATION', 'REGISTERED', 'DISCARDED',  'ADMIN',       'Y', 'Donor failed screening before collection');
    tmp_add_transition('DONATION', 'COLLECTED',  'SEPARATED',  'LAB_OFFICER', 'N', 'Separated into components');
    tmp_add_transition('DONATION', 'COLLECTED',  'DISCARDED',  'ADMIN',       'Y', 'Collection problem (volume, clot, damage)');
    tmp_add_transition('DONATION', 'COLLECTED',  'REJECTED',   'SYSTEM',      'N', 'Positive infection test before separation');
    tmp_add_transition('DONATION', 'SEPARATED',  'CLEARED',    'SYSTEM',      'N', 'All screening tests negative');
    tmp_add_transition('DONATION', 'SEPARATED',  'REJECTED',   'SYSTEM',      'N', 'Positive infection test');
    tmp_add_transition('DONATION', 'CLEARED',    'REJECTED',   'SYSTEM',      'N', 'Late positive result / look-back');

    -- COMPONENT (blood bag)
    tmp_add_transition('COMPONENT', 'QUARANTINED', 'AVAILABLE',  'SYSTEM',      'N', 'Donation cleared by tests');
    tmp_add_transition('COMPONENT', 'QUARANTINED', 'DISCARDED',  'SYSTEM',      'N', 'Positive test / safety cascade');
    tmp_add_transition('COMPONENT', 'QUARANTINED', 'DISCARDED',  'ADMIN',       'Y', 'Admin decided to destroy the bag');
    tmp_add_transition('COMPONENT', 'QUARANTINED', 'AVAILABLE',  'ADMIN',       'Y', 'Admin released the bag after review');
    tmp_add_transition('COMPONENT', 'QUARANTINED', 'EXPIRED',    'SYSTEM',      'N', 'Passed expiry date');
    tmp_add_transition('COMPONENT', 'AVAILABLE',   'RESERVED',   'SYSTEM',      'N', 'Crossmatch approved for a patient');
    tmp_add_transition('COMPONENT', 'AVAILABLE',   'QUARANTINED','SYSTEM',      'N', 'Safety cascade: look-back, fridge excursion or reaction trace-back');
    tmp_add_transition('COMPONENT', 'AVAILABLE',   'PROCESSED',  'LAB_OFFICER', 'N', 'Used to make a pooled or split bag');
    tmp_add_transition('COMPONENT', 'AVAILABLE',   'ISSUED',     'LAB_OFFICER', 'Y', 'Emergency release without crossmatch');
    tmp_add_transition('COMPONENT', 'AVAILABLE',   'DISCARDED',  'SYSTEM',      'N', 'Positive test / temperature excursion');
    tmp_add_transition('COMPONENT', 'AVAILABLE',   'DISCARDED',  'ADMIN',       'Y', 'Admin decided to destroy the bag');
    tmp_add_transition('COMPONENT', 'AVAILABLE',   'QUARANTINED','LAB_OFFICER', 'Y', 'Lab withdrew its clearance (re-inspection)');
    tmp_add_transition('COMPONENT', 'AVAILABLE',   'EXPIRED',    'SYSTEM',      'N', 'Passed expiry date');
    tmp_add_transition('COMPONENT', 'RESERVED',    'AVAILABLE',  'LAB_OFFICER', 'Y', 'Reservation released');
    tmp_add_transition('COMPONENT', 'RESERVED',    'AVAILABLE',  'SYSTEM',      'N', 'Request cancelled');
    tmp_add_transition('COMPONENT', 'RESERVED',    'ISSUED',     'LAB_OFFICER', 'N', 'Issued for transfusion');
    tmp_add_transition('COMPONENT', 'RESERVED',    'QUARANTINED','SYSTEM',      'N', 'Safety cascade: look-back, fridge excursion or reaction trace-back');
    tmp_add_transition('COMPONENT', 'RESERVED',    'QUARANTINED','LAB_OFFICER', 'Y', 'Lab withdrew its clearance (re-inspection)');
    tmp_add_transition('COMPONENT', 'RESERVED',    'DISCARDED',  'SYSTEM',      'N', 'Positive test / temperature excursion');
    tmp_add_transition('COMPONENT', 'RESERVED',    'EXPIRED',    'SYSTEM',      'N', 'Passed expiry date');
    tmp_add_transition('COMPONENT', 'ISSUED',      'TRANSFUSED', 'SYSTEM',      'N', 'Transfusion recorded');
    tmp_add_transition('COMPONENT', 'ISSUED',      'RECALLED',   'SYSTEM',      'N', 'Recalled by safety cascade');
    tmp_add_transition('COMPONENT', 'ISSUED',      'RECALLED',   'LAB_OFFICER', 'Y', 'Recalled by the lab');
    tmp_add_transition('COMPONENT', 'RECALLED',    'QUARANTINED','LAB_OFFICER', 'N', 'Recalled bag returned to the lab');
    tmp_add_transition('COMPONENT', 'RECALLED',    'DISCARDED',  'ADMIN',       'Y', 'Recalled bag destroyed');

    -- REQUEST (patient's blood request)
    tmp_add_transition('REQUEST', 'REQUESTED',        'SAMPLE_COLLECTED', 'FRONT_DESK',  'N', 'Patient blood sample taken');
    tmp_add_transition('REQUEST', 'SAMPLE_COLLECTED', 'CROSSMATCHING',    'LAB_OFFICER', 'N', 'Lab started compatibility testing');
    tmp_add_transition('REQUEST', 'CROSSMATCHING',    'APPROVED',         'SYSTEM',      'N', 'Enough compatible bags approved');
    tmp_add_transition('REQUEST', 'CROSSMATCHING',    'NO_MATCH',         'LAB_OFFICER', 'Y', 'No compatible blood in stock');
    tmp_add_transition('REQUEST', 'NO_MATCH',         'CROSSMATCHING',    'LAB_OFFICER', 'N', 'New stock arrived, retrying');
    tmp_add_transition('REQUEST', 'APPROVED',         'CROSSMATCHING',    'SYSTEM',      'N', 'A reserved bag was withdrawn');
    tmp_add_transition('REQUEST', 'APPROVED',         'ISSUED',           'LAB_OFFICER', 'N', 'Bags issued');
    tmp_add_transition('REQUEST', 'REQUESTED',        'ISSUED',           'LAB_OFFICER', 'Y', 'Emergency release without crossmatch');
    tmp_add_transition('REQUEST', 'SAMPLE_COLLECTED', 'ISSUED',           'LAB_OFFICER', 'Y', 'Emergency release without crossmatch');
    tmp_add_transition('REQUEST', 'NO_MATCH',         'ISSUED',           'LAB_OFFICER', 'Y', 'Emergency release: no matched blood, patient cannot wait');
    tmp_add_transition('REQUEST', 'ISSUED',           'DELIVERED',        'FRONT_DESK',  'N', 'Bags handed to the patient''s side');
    tmp_add_transition('REQUEST', 'DELIVERED',        'COMPLETED',        'SYSTEM',      'N', 'All units transfused');
    tmp_add_transition('REQUEST', 'DELIVERED',        'COMPLETED',        'FRONT_DESK',  'N', 'Front desk closed the request');
    tmp_add_transition('REQUEST', 'REQUESTED',        'CANCELLED',        'FRONT_DESK',  'Y', 'Cancelled');
    tmp_add_transition('REQUEST', 'SAMPLE_COLLECTED', 'CANCELLED',        'FRONT_DESK',  'Y', 'Cancelled');
    tmp_add_transition('REQUEST', 'CROSSMATCHING',    'CANCELLED',        'FRONT_DESK',  'Y', 'Cancelled');
    tmp_add_transition('REQUEST', 'NO_MATCH',         'CANCELLED',        'FRONT_DESK',  'Y', 'Cancelled');
    tmp_add_transition('REQUEST', 'APPROVED',         'CANCELLED',        'FRONT_DESK',  'Y', 'Cancelled');
END;
/

DROP PROCEDURE tmp_add_transition;

COMMIT;
