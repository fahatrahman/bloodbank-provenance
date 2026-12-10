/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/09_staff_role_actions.sql
   Purpose : The doors into PKG_BANK, one per kind of staff. Each role
             account may run ONLY its own package (12_views_roles_permissions), so Oracle
             itself refuses a front-desk session that tries a lab action
             (PLS-00201 / ORA-01031) - before PKG_BANK's own role check,
             which stays as a second lock.
               PKG_DESK   front desk actions   -> ROLE_FRONT_DESK (BB_DESK)
               PKG_LAB    lab actions          -> ROLE_LAB        (BB_LAB)
               PKG_ADMIN  admin actions        -> ROLE_ADMIN      (BB_ADMIN)
               PKG_COMMON read-only rules and the sign-in log, for every
                          account (also BB_APP, which signs staff in)
             Each procedure only passes its arguments on to PKG_BANK
             (definer's rights: it runs as BLOODBANK).
   Run as  : BLOODBANK (called by database/install.sql)
   ====================================================================== */

PROMPT --- 09: role packages (PKG_DESK, PKG_LAB, PKG_ADMIN, PKG_COMMON)

-- ---------------------------------------------------------------------
-- PKG_DESK: front desk actions
-- ---------------------------------------------------------------------
CREATE OR REPLACE PACKAGE pkg_desk AS
    PROCEDURE register_donor (
        p_staff_id NUMBER,
        p_national_id VARCHAR2,
        p_full_name VARCHAR2,
        p_dob DATE,
        p_sex VARCHAR2,
        p_blood_group VARCHAR2,
        p_phone VARCHAR2,
        o_donor_id OUT NUMBER);
    PROCEDURE update_donor (
        p_staff_id NUMBER,
        p_donor_id NUMBER,
        p_full_name VARCHAR2,
        p_blood_group VARCHAR2,
        p_phone VARCHAR2,
        p_reason VARCHAR2);
    PROCEDURE check_in_donor (
        p_staff_id NUMBER,
        p_donor_id NUMBER);
    PROCEDURE register_patient (
        p_staff_id NUMBER,
        p_hospital_no VARCHAR2,
        p_full_name VARCHAR2,
        p_dob DATE,
        p_sex VARCHAR2,
        p_blood_group VARCHAR2,
        p_ward VARCHAR2,
        o_patient_id OUT NUMBER);
    PROCEDURE update_patient (
        p_staff_id NUMBER,
        p_patient_id NUMBER,
        p_full_name VARCHAR2,
        p_blood_group VARCHAR2,
        p_ward VARCHAR2,
        p_reason VARCHAR2);
    PROCEDURE request_blood (
        p_staff_id NUMBER,
        p_patient_id NUMBER,
        p_component VARCHAR2,
        p_units NUMBER,
        p_urgency VARCHAR2,
        p_doctor VARCHAR2,
        o_request_id OUT NUMBER,
        p_blood_group VARCHAR2 DEFAULT NULL);
    PROCEDURE cancel_request (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_reason VARCHAR2);
    PROCEDURE record_transfusion (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_bag_id NUMBER,
        o_transfusion_id OUT NUMBER);
    PROCEDURE acknowledge_alert (
        p_staff_id NUMBER,
        p_alert_id NUMBER,
        p_note VARCHAR2);
END pkg_desk;
/
SHOW ERRORS PACKAGE pkg_desk

CREATE OR REPLACE PACKAGE BODY pkg_desk AS
    PROCEDURE register_donor (
        p_staff_id NUMBER,
        p_national_id VARCHAR2,
        p_full_name VARCHAR2,
        p_dob DATE,
        p_sex VARCHAR2,
        p_blood_group VARCHAR2,
        p_phone VARCHAR2,
        o_donor_id OUT NUMBER) IS
    BEGIN
        pkg_bank.register_donor(p_staff_id => p_staff_id, p_national_id => p_national_id, p_full_name => p_full_name, p_dob => p_dob, p_sex => p_sex, p_blood_group => p_blood_group, p_phone => p_phone, o_donor_id => o_donor_id);
    END;

    PROCEDURE update_donor (
        p_staff_id NUMBER,
        p_donor_id NUMBER,
        p_full_name VARCHAR2,
        p_blood_group VARCHAR2,
        p_phone VARCHAR2,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.update_donor(p_staff_id => p_staff_id, p_donor_id => p_donor_id, p_full_name => p_full_name, p_blood_group => p_blood_group, p_phone => p_phone, p_reason => p_reason);
    END;

    PROCEDURE check_in_donor (
        p_staff_id NUMBER,
        p_donor_id NUMBER) IS
    BEGIN
        pkg_bank.check_in_donor(p_staff_id => p_staff_id, p_donor_id => p_donor_id);
    END;

    PROCEDURE register_patient (
        p_staff_id NUMBER,
        p_hospital_no VARCHAR2,
        p_full_name VARCHAR2,
        p_dob DATE,
        p_sex VARCHAR2,
        p_blood_group VARCHAR2,
        p_ward VARCHAR2,
        o_patient_id OUT NUMBER) IS
    BEGIN
        pkg_bank.register_patient(p_staff_id => p_staff_id, p_hospital_no => p_hospital_no, p_full_name => p_full_name, p_dob => p_dob, p_sex => p_sex, p_blood_group => p_blood_group, p_ward => p_ward, o_patient_id => o_patient_id);
    END;

    PROCEDURE update_patient (
        p_staff_id NUMBER,
        p_patient_id NUMBER,
        p_full_name VARCHAR2,
        p_blood_group VARCHAR2,
        p_ward VARCHAR2,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.update_patient(p_staff_id => p_staff_id, p_patient_id => p_patient_id, p_full_name => p_full_name, p_blood_group => p_blood_group, p_ward => p_ward, p_reason => p_reason);
    END;

    PROCEDURE request_blood (
        p_staff_id NUMBER,
        p_patient_id NUMBER,
        p_component VARCHAR2,
        p_units NUMBER,
        p_urgency VARCHAR2,
        p_doctor VARCHAR2,
        o_request_id OUT NUMBER,
        p_blood_group VARCHAR2 DEFAULT NULL) IS
    BEGIN
        pkg_bank.request_blood(p_staff_id => p_staff_id, p_patient_id => p_patient_id, p_component => p_component, p_units => p_units, p_urgency => p_urgency, p_doctor => p_doctor, o_request_id => o_request_id, p_blood_group => p_blood_group);
    END;

    PROCEDURE cancel_request (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.cancel_request(p_staff_id => p_staff_id, p_request_id => p_request_id, p_reason => p_reason);
    END;

    PROCEDURE record_transfusion (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_bag_id NUMBER,
        o_transfusion_id OUT NUMBER) IS
    BEGIN
        pkg_bank.record_transfusion(p_staff_id => p_staff_id, p_request_id => p_request_id, p_bag_id => p_bag_id, o_transfusion_id => o_transfusion_id);
    END;

    PROCEDURE acknowledge_alert (
        p_staff_id NUMBER,
        p_alert_id NUMBER,
        p_note VARCHAR2) IS
    BEGIN
        pkg_bank.acknowledge_alert(p_staff_id => p_staff_id, p_alert_id => p_alert_id, p_note => p_note);
    END;
END pkg_desk;
/
SHOW ERRORS PACKAGE BODY pkg_desk

-- ---------------------------------------------------------------------
-- PKG_LAB: lab actions
-- ---------------------------------------------------------------------
CREATE OR REPLACE PACKAGE pkg_lab AS
    PROCEDURE collect_blood (
        p_staff_id NUMBER,
        p_donor_id NUMBER,
        p_volume_ml NUMBER,
        p_hemoglobin NUMBER,
        p_weight_kg NUMBER,
        p_bp_systolic NUMBER,
        p_bp_diastolic NUMBER,
        p_pulse NUMBER,
        p_temperature NUMBER,
        p_questions_ok VARCHAR2,
        p_components VARCHAR2,
        o_donation_id OUT NUMBER,
        p_blood_group VARCHAR2 DEFAULT NULL);
    PROCEDURE start_testing (
        p_staff_id NUMBER,
        p_donation_id NUMBER);
    PROCEDURE record_tests (
        p_staff_id NUMBER,
        p_donation_id NUMBER,
        p_hiv VARCHAR2,
        p_hbv VARCHAR2,
        p_hcv VARCHAR2,
        p_syphilis VARCHAR2,
        p_malaria VARCHAR2,
        p_blood_group VARCHAR2,
        p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE fail_donation (
        p_staff_id NUMBER,
        p_donation_id NUMBER,
        p_reason VARCHAR2);
    PROCEDURE start_crossmatch (
        p_staff_id NUMBER,
        p_request_id NUMBER);
    PROCEDURE crossmatch_bag (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_bag_id NUMBER,
        p_result VARCHAR2);
    PROCEDURE finish_crossmatch (
        p_staff_id NUMBER,
        p_request_id NUMBER);
    PROCEDURE correct_crossmatch (
        p_staff_id NUMBER,
        p_crossmatch_id NUMBER,
        p_result VARCHAR2,
        p_reason VARCHAR2);
    PROCEDURE mark_no_match (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_reason VARCHAR2);
    PROCEDURE issue_blood (
        p_staff_id NUMBER,
        p_request_id NUMBER);
    PROCEDURE mark_sample_collected (
        p_staff_id NUMBER,
        p_request_id NUMBER);
    PROCEDURE give_blood (
        p_staff_id NUMBER,
        p_request_id NUMBER);
    PROCEDURE give_bag (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_bag_id NUMBER);
    PROCEDURE quarantine_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER,
        p_reason VARCHAR2);
    PROCEDURE return_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER);
    PROCEDURE move_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER,
        p_unit_id NUMBER,
        p_reason VARCHAR2 DEFAULT NULL);
    PROCEDURE record_temperature (
        p_staff_id NUMBER,
        p_unit_id NUMBER,
        p_temp NUMBER);
    PROCEDURE acknowledge_alert (
        p_staff_id NUMBER,
        p_alert_id NUMBER,
        p_note VARCHAR2);
END pkg_lab;
/
SHOW ERRORS PACKAGE pkg_lab

CREATE OR REPLACE PACKAGE BODY pkg_lab AS
    PROCEDURE collect_blood (
        p_staff_id NUMBER,
        p_donor_id NUMBER,
        p_volume_ml NUMBER,
        p_hemoglobin NUMBER,
        p_weight_kg NUMBER,
        p_bp_systolic NUMBER,
        p_bp_diastolic NUMBER,
        p_pulse NUMBER,
        p_temperature NUMBER,
        p_questions_ok VARCHAR2,
        p_components VARCHAR2,
        o_donation_id OUT NUMBER,
        p_blood_group VARCHAR2 DEFAULT NULL) IS
    BEGIN
        pkg_bank.collect_blood(p_staff_id => p_staff_id, p_donor_id => p_donor_id, p_volume_ml => p_volume_ml, p_hemoglobin => p_hemoglobin, p_weight_kg => p_weight_kg, p_bp_systolic => p_bp_systolic, p_bp_diastolic => p_bp_diastolic, p_pulse => p_pulse, p_temperature => p_temperature, p_questions_ok => p_questions_ok, p_components => p_components, o_donation_id => o_donation_id, p_blood_group => p_blood_group);
    END;

    PROCEDURE start_testing (
        p_staff_id NUMBER,
        p_donation_id NUMBER) IS
    BEGIN
        pkg_bank.start_testing(p_staff_id => p_staff_id, p_donation_id => p_donation_id);
    END;

    PROCEDURE record_tests (
        p_staff_id NUMBER,
        p_donation_id NUMBER,
        p_hiv VARCHAR2,
        p_hbv VARCHAR2,
        p_hcv VARCHAR2,
        p_syphilis VARCHAR2,
        p_malaria VARCHAR2,
        p_blood_group VARCHAR2,
        p_reason VARCHAR2 DEFAULT NULL) IS
    BEGIN
        pkg_bank.record_tests(p_staff_id => p_staff_id, p_donation_id => p_donation_id, p_hiv => p_hiv, p_hbv => p_hbv, p_hcv => p_hcv, p_syphilis => p_syphilis, p_malaria => p_malaria, p_blood_group => p_blood_group, p_reason => p_reason);
    END;

    PROCEDURE fail_donation (
        p_staff_id NUMBER,
        p_donation_id NUMBER,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.fail_donation(p_staff_id => p_staff_id, p_donation_id => p_donation_id, p_reason => p_reason);
    END;

    PROCEDURE start_crossmatch (
        p_staff_id NUMBER,
        p_request_id NUMBER) IS
    BEGIN
        pkg_bank.start_crossmatch(p_staff_id => p_staff_id, p_request_id => p_request_id);
    END;

    PROCEDURE crossmatch_bag (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_bag_id NUMBER,
        p_result VARCHAR2) IS
    BEGIN
        pkg_bank.crossmatch_bag(p_staff_id => p_staff_id, p_request_id => p_request_id, p_bag_id => p_bag_id, p_result => p_result);
    END;

    PROCEDURE finish_crossmatch (
        p_staff_id NUMBER,
        p_request_id NUMBER) IS
    BEGIN
        pkg_bank.finish_crossmatch(p_staff_id => p_staff_id, p_request_id => p_request_id);
    END;

    PROCEDURE correct_crossmatch (
        p_staff_id NUMBER,
        p_crossmatch_id NUMBER,
        p_result VARCHAR2,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.correct_crossmatch(p_staff_id => p_staff_id, p_crossmatch_id => p_crossmatch_id, p_result => p_result, p_reason => p_reason);
    END;

    PROCEDURE mark_no_match (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.mark_no_match(p_staff_id => p_staff_id, p_request_id => p_request_id, p_reason => p_reason);
    END;

    PROCEDURE issue_blood (
        p_staff_id NUMBER,
        p_request_id NUMBER) IS
    BEGIN
        pkg_bank.issue_blood(p_staff_id => p_staff_id, p_request_id => p_request_id);
    END;

    PROCEDURE mark_sample_collected (
        p_staff_id NUMBER,
        p_request_id NUMBER) IS
    BEGIN
        pkg_bank.mark_sample_collected(p_staff_id => p_staff_id, p_request_id => p_request_id);
    END;

    PROCEDURE give_blood (
        p_staff_id NUMBER,
        p_request_id NUMBER) IS
    BEGIN
        pkg_bank.give_blood(p_staff_id => p_staff_id, p_request_id => p_request_id);
    END;

    PROCEDURE give_bag (
        p_staff_id NUMBER,
        p_request_id NUMBER,
        p_bag_id NUMBER) IS
    BEGIN
        pkg_bank.give_bag(p_staff_id => p_staff_id, p_request_id => p_request_id, p_bag_id => p_bag_id);
    END;

    PROCEDURE quarantine_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.quarantine_bag(p_staff_id => p_staff_id, p_bag_id => p_bag_id, p_reason => p_reason);
    END;

    PROCEDURE return_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER) IS
    BEGIN
        pkg_bank.return_bag(p_staff_id => p_staff_id, p_bag_id => p_bag_id);
    END;

    PROCEDURE move_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER,
        p_unit_id NUMBER,
        p_reason VARCHAR2 DEFAULT NULL) IS
    BEGIN
        pkg_bank.move_bag(p_staff_id => p_staff_id, p_bag_id => p_bag_id, p_unit_id => p_unit_id, p_reason => p_reason);
    END;

    PROCEDURE record_temperature (
        p_staff_id NUMBER,
        p_unit_id NUMBER,
        p_temp NUMBER) IS
    BEGIN
        pkg_bank.record_temperature(p_staff_id => p_staff_id, p_unit_id => p_unit_id, p_temp => p_temp);
    END;

    PROCEDURE acknowledge_alert (
        p_staff_id NUMBER,
        p_alert_id NUMBER,
        p_note VARCHAR2) IS
    BEGIN
        pkg_bank.acknowledge_alert(p_staff_id => p_staff_id, p_alert_id => p_alert_id, p_note => p_note);
    END;
END pkg_lab;
/
SHOW ERRORS PACKAGE BODY pkg_lab

-- ---------------------------------------------------------------------
-- PKG_ADMIN: admin actions
-- ---------------------------------------------------------------------
CREATE OR REPLACE PACKAGE pkg_admin AS
    PROCEDURE release_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER,
        p_reason VARCHAR2);
    PROCEDURE discard_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER,
        p_reason VARCHAR2);
    PROCEDURE create_staff (
        p_staff_id NUMBER,
        p_username VARCHAR2,
        p_full_name VARCHAR2,
        p_role VARCHAR2,
        p_hash VARCHAR2,
        o_new_id OUT NUMBER);
    PROCEDURE set_password (
        p_staff_id NUMBER,
        p_target_id NUMBER,
        p_hash VARCHAR2);
    PROCEDURE set_staff_active (
        p_staff_id NUMBER,
        p_target_id NUMBER,
        p_active VARCHAR2,
        p_reason VARCHAR2);
    PROCEDURE acknowledge_alert (
        p_staff_id NUMBER,
        p_alert_id NUMBER,
        p_note VARCHAR2);
END pkg_admin;
/
SHOW ERRORS PACKAGE pkg_admin

CREATE OR REPLACE PACKAGE BODY pkg_admin AS
    PROCEDURE release_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.release_bag(p_staff_id => p_staff_id, p_bag_id => p_bag_id, p_reason => p_reason);
    END;

    PROCEDURE discard_bag (
        p_staff_id NUMBER,
        p_bag_id NUMBER,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.discard_bag(p_staff_id => p_staff_id, p_bag_id => p_bag_id, p_reason => p_reason);
    END;

    PROCEDURE create_staff (
        p_staff_id NUMBER,
        p_username VARCHAR2,
        p_full_name VARCHAR2,
        p_role VARCHAR2,
        p_hash VARCHAR2,
        o_new_id OUT NUMBER) IS
    BEGIN
        pkg_bank.create_staff(p_staff_id => p_staff_id, p_username => p_username, p_full_name => p_full_name, p_role => p_role, p_hash => p_hash, o_new_id => o_new_id);
    END;

    PROCEDURE set_password (
        p_staff_id NUMBER,
        p_target_id NUMBER,
        p_hash VARCHAR2) IS
    BEGIN
        pkg_bank.set_password(p_staff_id => p_staff_id, p_target_id => p_target_id, p_hash => p_hash);
    END;

    PROCEDURE set_staff_active (
        p_staff_id NUMBER,
        p_target_id NUMBER,
        p_active VARCHAR2,
        p_reason VARCHAR2) IS
    BEGIN
        pkg_bank.set_staff_active(p_staff_id => p_staff_id, p_target_id => p_target_id, p_active => p_active, p_reason => p_reason);
    END;

    PROCEDURE acknowledge_alert (
        p_staff_id NUMBER,
        p_alert_id NUMBER,
        p_note VARCHAR2) IS
    BEGIN
        pkg_bank.acknowledge_alert(p_staff_id => p_staff_id, p_alert_id => p_alert_id, p_note => p_note);
    END;
END pkg_admin;
/
SHOW ERRORS PACKAGE BODY pkg_admin

-- ---------------------------------------------------------------------
-- PKG_COMMON: what every account may use (no data changes except the
-- sign-in record)
-- ---------------------------------------------------------------------
CREATE OR REPLACE PACKAGE pkg_common AS
    -- Can blood of this group be given to this patient? (ABO and Rh rules)
    FUNCTION compatible (p_component VARCHAR2, p_donor_group VARCHAR2, p_patient_group VARCHAR2) RETURN VARCHAR2;
    -- First day the donor may give blood again
    FUNCTION next_donation_date (p_donor_id NUMBER) RETURN DATE;
    -- SIGN_IN / SIGN_IN_FAILED in CHANGE_CONTEXT
    PROCEDURE log_sign_in (p_staff_id NUMBER, p_username VARCHAR2, p_ok BOOLEAN);
END pkg_common;
/
SHOW ERRORS PACKAGE pkg_common

CREATE OR REPLACE PACKAGE BODY pkg_common AS
    FUNCTION compatible (p_component VARCHAR2, p_donor_group VARCHAR2, p_patient_group VARCHAR2) RETURN VARCHAR2 IS
    BEGIN
        RETURN pkg_bank.compatible(p_component, p_donor_group, p_patient_group);
    END;

    FUNCTION next_donation_date (p_donor_id NUMBER) RETURN DATE IS
    BEGIN
        RETURN pkg_bank.next_donation_date(p_donor_id);
    END;

    PROCEDURE log_sign_in (p_staff_id NUMBER, p_username VARCHAR2, p_ok BOOLEAN) IS
    BEGIN
        pkg_provenance.log_sign_in(p_staff_id, p_username, p_ok);
    END;
END pkg_common;
/
SHOW ERRORS PACKAGE BODY pkg_common
