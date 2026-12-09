# Viva guide: where everything is and what it does

Every link opens the file at the exact line (on GitHub the line is highlighted in yellow). Line numbers are from the
current version (after the "Rename SQL files" commit).

---

## 1. The project in one paragraph

A **blood bank system on Oracle** that records **provenance**: for every
change it stores **WHO** did it (staff and role), **WHY** (reason), **WHAT**
changed (row before and after), and **WHAT CAUSED IT** (an automatic change
points back to the human action that set it off). The rules live **inside
the database** (tables, triggers, packages). The website (React) and the API
(Node/Express) only **call procedures**. They never write a table directly.

```
Browser (frontend/)  ->  API (backend/)  ->  Oracle procedure (pkg_desk / pkg_lab / pkg_admin)
                                                 -> pkg_bank (does the work)
                                                     -> triggers fire -> provenance tables filled
```

---

## 2. Folder map

| Folder | What is in it |
|---|---|
| `database/` | **The heart of the project.** All tables, triggers, packages, security, sample data |
| `database/setup/` | Creates the Oracle user accounts (run once as SYSDBA) |
| `database/schema/` | `CREATE TABLE`s: 12 business + 6 provenance = **18 tables** |
| `database/seed/` | Data: rules/staff/fridges/prices (03), sample stories (13, 14) |
| `database/packages/` | PL/SQL packages: provenance engine (04), all actions (08), role doors (09) |
| `database/triggers/` | **28 triggers**: audit (05), status/test/lock/decision (06), cascades (07) |
| `database/jobs/` | Hourly scheduler job that expires old bags |
| `database/security/` | Views, roles and grants |
| `database/migrations/` | Upgrade an existing database without losing data (not used by a fresh install) |
| `backend/src/` | Node/Express API (TypeScript) |
| `frontend/src/` | React website |
| `queries/` | The 14 provenance queries (Q1 to Q14) and 5 live demo scenarios (S1 to S5) |
| `tests/database/` | SQL tests (all roll back, so data is unchanged) |
| `tests/app/` | API tests |
| `scripts/` | PowerShell helpers: reset DB, run queries, start demo, deploy |
| `docs/` | Design, diagrams (ER, state, cascade), report outline |
| `archive/v1/` | **Old version. Not used.** Ignore it |

---

## 3. Install order: who runs what

**Master script:** [database/install.sql](../database/install.sql). Running this one file builds everything, in this order:

| Step | File | Creates |
|---|---|---|
| 0 (once, as SYSDBA) | [setup/00_create_database_accounts.sql](../database/setup/00_create_database_accounts.sql) | Users `BLOODBANK` (owner) and `BB_APP` (web app login) |
| 0 (once, as SYSDBA) | [setup/01_create_staff_role_accounts.sql](../database/setup/01_create_staff_role_accounts.sql) | `BB_DESK`, `BB_LAB`, `BB_ADMIN` (no password, reachable only through BB_APP, [line 38](../database/setup/01_create_staff_role_accounts.sql#L38)) |
| 1 | [schema/01_blood_bank_tables.sql](../database/schema/01_blood_bank_tables.sql) | 12 business tables + view `v_crossmatch_now` |
| 1 | [schema/02_provenance_history_tables.sql](../database/schema/02_provenance_history_tables.sql) | 6 provenance tables |
| 2 | [seed/03_status_rules_staff_fridges.sql](../database/seed/03_status_rules_staff_fridges.sql) | State-machine rules, 5 staff, 4 fridges, price list |
| 3 | [packages/04_provenance_recorder.sql](../database/packages/04_provenance_recorder.sql) | `PKG_PROVENANCE` |
| 3 | [triggers/05_audit_log_triggers.sql](../database/triggers/05_audit_log_triggers.sql) | 10 `TRG_AUD_*` triggers (generated) |
| 3 | [triggers/06_status_test_lock_triggers.sql](../database/triggers/06_status_test_lock_triggers.sql) | 13 triggers |
| 3 | [triggers/07_cascade_followup_triggers.sql](../database/triggers/07_cascade_followup_triggers.sql) | `PKG_CASCADE` + 5 triggers |
| 4 | [packages/08_blood_bank_actions.sql](../database/packages/08_blood_bank_actions.sql) | `PKG_BANK` (every action) |
| 4 | [packages/09_staff_role_actions.sql](../database/packages/09_staff_role_actions.sql) | `PKG_DESK`, `PKG_LAB`, `PKG_ADMIN`, `PKG_COMMON` |
| 5 | [jobs/11_expire_bags_job.sql](../database/jobs/11_expire_bags_job.sql) | `JOB_EXPIRE_BAGS` (hourly) |
| 5 | [security/12_views_roles_permissions.sql](../database/security/12_views_roles_permissions.sql) | 5 views, 3 roles, grants |
| 6 | [seed/13_sample_data.sql](../database/seed/13_sample_data.sql), [seed/14_more_sample_data.sql](../database/seed/14_more_sample_data.sql) | Demo data, entered **through PKG_BANK**, so it has real provenance |
| 7 | [tests/database/verify_install.sql](../tests/database/verify_install.sql) | Checks: 18 tables, 28 triggers, 7 packages, 6 views, 1 job, 3 roles, 0 invalid, hash chain intact |

Rebuild from zero: `scripts/reset_db.ps1` (runs `uninstall.sql`, then `install.sql`).

**Why is the seed (03) loaded before the triggers?** So that reference data
is the *baseline* and is not counted as an audited change.

---

## 4. The 18 tables

### Business tables (12): [01_blood_bank_tables.sql](../database/schema/01_blood_bank_tables.sql)

| Table | Line | Stores |
|---|---|---|
| `staff` | [17](../database/schema/01_blood_bank_tables.sql#L17) | Logins; role is FRONT_DESK / LAB_OFFICER / ADMIN; bcrypt password hash |
| `donors` | [32](../database/schema/01_blood_bank_tables.sql#L32) | People who give blood; `eligibility` ELIGIBLE / DEFERRED |
| `patients` | [51](../database/schema/01_blood_bank_tables.sql#L51) | People who need blood |
| `storage_units` | [68](../database/schema/01_blood_bank_tables.sql#L68) | Fridges; safe min/max temperature and last reading |
| `donations` | [84](../database/schema/01_blood_bank_tables.sql#L84) | One collection; health check + 5 infection tests + blood group as columns |
| `blood_bags` | [128](../database/schema/01_blood_bank_tables.sql#L128) | Bags made from a donation (RBC / PLASMA / PLATELETS); `donation_id` = its origin |
| `blood_requests` | [153](../database/schema/01_blood_bank_tables.sql#L153) | A patient's request; status = the sample's journey |
| `crossmatches` | [173](../database/schema/01_blood_bank_tables.sql#L173) | Bag tested against patient; a correction is a **new row** (revision 2, 3…) pointing to the old one |
| `transfusions` | [204](../database/schema/01_blood_bank_tables.sql#L204) | A bag given to a patient (a bag can be given only once: `UNIQUE(bag_id)`) |
| `charge_rates` | [221](../database/schema/01_blood_bank_tables.sql#L221) | Price list (6 tests + processing per component) |
| `payments` | [241](../database/schema/01_blood_bank_tables.sql#L241) | One payment per request; the prices used are frozen as JSON in `lines` |
| `status_rules` | [272](../database/schema/01_blood_bank_tables.sql#L272) | **The state machine as data**: which role may move what from which state to which |

Also in this file: view `v_crossmatch_now` ([line 198](../database/schema/01_blood_bank_tables.sql#L198)) shows only the latest revision of each crossmatch.

### Provenance tables (6): [02_provenance_history_tables.sql](../database/schema/02_provenance_history_tables.sql)

| Table | Line | Answers |
|---|---|---|
| `change_context` | [21](../database/schema/02_provenance_history_tables.sql#L21) | **WHO / WHY.** One row per action: staff, role, action name, reason. `parent_context_id` = the action that caused an automatic one |
| `audit_log` | [44](../database/schema/02_provenance_history_tables.sql#L44) | **WHAT.** Every row change, old and new as JSON, **SHA-256 hash chain** (`prev_hash`, `row_hash`) |
| `status_history` | [64](../database/schema/02_provenance_history_tables.sql#L64) | Every state change of a donation, bag or request |
| `test_result_audit` | [78](../database/schema/02_provenance_history_tables.sql#L78) | Every test result entered or changed (old → new) |
| `decision_inputs` | [97](../database/schema/02_provenance_history_tables.sql#L97) | **Frozen facts** a decision was made on (crossmatch, screening, issue) |
| `alerts` | [124](../database/schema/02_provenance_history_tables.sql#L124) | Problems the database found, sent to one role |

---

## 5. The 28 triggers

### A. Audit triggers (10, generated): [05_audit_log_triggers.sql](../database/triggers/05_audit_log_triggers.sql)

The file only calls `pkg_provenance.generate_audit_triggers`. That procedure,
in [04_provenance_recorder.sql:279](../database/packages/04_provenance_recorder.sql#L279),
reads the column names from the data dictionary (`user_tab_columns`) and
builds one trigger per table with `EXECUTE IMMEDIATE`. The table list is in
[line 72](../database/packages/04_provenance_recorder.sql#L72).

`trg_aud_staff`, `trg_aud_donors`, `trg_aud_patients`, `trg_aud_storage_units`,
`trg_aud_donations`, `trg_aud_blood_bags`, `trg_aud_blood_requests`,
`trg_aud_crossmatches`, `trg_aud_transfusions`, `trg_aud_payments`

- **Fires:** AFTER INSERT/UPDATE/DELETE, for each row
- **Does:** turns `:OLD` and `:NEW` into JSON and calls `pkg_provenance.log_change` → one `audit_log` row
- **Skips** `PASSWORD_HASH` ([line 75](../database/packages/04_provenance_recorder.sql#L75)), so passwords never get into the log
- **Not audited:** `status_rules` and `charge_rates` (reference data the app never edits)
- **Why generated?** If a column is added, re-run the generator: no hand edits

### B. Status, test, lock and decision triggers (13): [06_status_test_lock_triggers.sql](../database/triggers/06_status_test_lock_triggers.sql)

| Trigger | Line | Table / timing | Job |
|---|---|---|---|
| `trg_state_donation` | [19](../database/triggers/06_status_test_lock_triggers.sql#L19) | donations, BEFORE INSERT/UPDATE OF status | Checks the move against `status_rules`, writes `status_history` |
| `trg_state_bag` | [30](../database/triggers/06_status_test_lock_triggers.sql#L30) | blood_bags, BEFORE | Same; **also blocks an expired bag** from stock or a patient (-20010), and clears the fridge when the bag leaves |
| `trg_state_request` | [50](../database/triggers/06_status_test_lock_triggers.sql#L50) | blood_requests, BEFORE | Same for requests |
| `trg_test_results_audit` | [62](../database/triggers/06_status_test_lock_triggers.sql#L62) | donations, AFTER UPDATE OF the 6 test columns | One `test_result_audit` row per test changed |
| `trg_lock_change_context` | [86](../database/triggers/06_status_test_lock_triggers.sql#L86) | BEFORE UPDATE/DELETE | Append-only: raises -20020 |
| `trg_lock_audit_log` | [93](../database/triggers/06_status_test_lock_triggers.sql#L93) | 〃 | 〃 |
| `trg_lock_status_history` | [100](../database/triggers/06_status_test_lock_triggers.sql#L100) | 〃 | 〃 |
| `trg_lock_test_result_audit` | [107](../database/triggers/06_status_test_lock_triggers.sql#L107) | 〃 | 〃 |
| `trg_lock_alerts` | [115](../database/triggers/06_status_test_lock_triggers.sql#L115) | alerts, row level | Only lets an alert be **acknowledged once**; nothing else may change |
| `trg_lock_decision_inputs` | [127](../database/triggers/06_status_test_lock_triggers.sql#L127) | 〃 | Append-only |
| `trg_decision_crossmatch` | [142](../database/triggers/06_status_test_lock_triggers.sql#L142) | crossmatches, AFTER INSERT | Freezes bag, tests, fridge temp, patient into `decision_inputs` |
| `trg_decision_screening` | [191](../database/triggers/06_status_test_lock_triggers.sql#L191) | donations, AFTER UPDATE OF status → PASSED/FAILED | Freezes the 6 results and the health check |
| `trg_decision_issue` | [222](../database/triggers/06_status_test_lock_triggers.sql#L222) | transfusions, AFTER INSERT | Freezes the bag, tests and the crossmatch that cleared it |

### C. Cascade (automatic follow-up) triggers (5): [07_cascade_followup_triggers.sql](../database/triggers/07_cascade_followup_triggers.sql)

Each trigger collects rows, then calls a procedure in **`PKG_CASCADE`** (same
file, from [line 25](../database/triggers/07_cascade_followup_triggers.sql#L25)).
4 of them are **compound triggers**: they collect in AFTER EACH ROW and act in
AFTER STATEMENT, which **avoids the mutating-table error (ORA-04091)**.

| Trigger | Line | When | Calls → what happens |
|---|---|---|---|
| `trg_donation_flow` | [248](../database/triggers/07_cascade_followup_triggers.sql#L248) | donation status or tests updated | `donation_changed` ([48](../database/triggers/07_cascade_followup_triggers.sql#L48)): all negative → PASSED → bags IN_STOCK. Any positive → FAILED → bags DISCARDED, donor DEFERRED. Failed **after** passing → bags quarantined/recalled, CRITICAL alert for patients who already received it |
| `trg_bag_withdrawn` | [273](../database/triggers/07_cascade_followup_triggers.sql#L273) | a RESERVED/ISSUED bag becomes unusable | `bag_withdrawn` ([138](../database/triggers/07_cascade_followup_triggers.sql#L138)): the request goes back to CROSSMATCHING, alert to lab (and to desk if recalled) |
| `trg_crossmatch_reserve` | [298](../database/triggers/07_cascade_followup_triggers.sql#L298) | crossmatch inserted | COMPATIBLE → `reserve_bag` ([166](../database/triggers/07_cascade_followup_triggers.sql#L166)) bag RESERVED. Corrected to incompatible → `unreserve_bag` ([181](../database/triggers/07_cascade_followup_triggers.sql#L181)). Uses **`FOLLOWS trg_decision_crossmatch`** so the inputs are frozen first |
| `trg_transfusion_given` | [312](../database/triggers/07_cascade_followup_triggers.sql#L312) | transfusion inserted | `transfusion_given` ([202](../database/triggers/07_cascade_followup_triggers.sql#L202)): bag TRANSFUSED; request COMPLETED when every bag is given |
| `trg_fridge_temperature` | [332](../database/triggers/07_cascade_followup_triggers.sql#L332) | fridge reading out of range | `fridge_reading` ([222](../database/triggers/07_cascade_followup_triggers.sql#L222)): bags inside QUARANTINED, CRITICAL alert to lab |

Every cascade is wrapped in `begin_automatic` / `end_automatic`. That opens a
**child `change_context`** with role SYSTEM, `is_automatic='Y'` and
`parent_context_id` = the human action. This is how "why did this happen?"
is always answerable.

**Total: 10 + 13 + 5 = 28.**

---

## 6. The 7 packages

### `PKG_PROVENANCE`: the provenance engine. [04_provenance_recorder.sql](../database/packages/04_provenance_recorder.sql)

| Procedure / function | Line | What it does |
|---|---|---|
| `set_context` | [95](../database/packages/04_provenance_recorder.sql#L95) | Starts every action: checks staff exists and is active, inserts a `change_context` row |
| `set_system_context` | [114](../database/packages/04_provenance_recorder.sql#L114) | Same, for the scheduler job (role SYSTEM) |
| `current_context_id` | [130](../database/packages/04_provenance_recorder.sql#L130) | If no context exists (someone used plain SQL), records **`UNATTRIBUTED_DIRECT_SQL`**, so even bypasses leave a trace |
| `begin_automatic` / `end_automatic` | [159](../database/packages/04_provenance_recorder.sql#L159) / [166](../database/packages/04_provenance_recorder.sql#L166) | Child context for cascades (stack of contexts) |
| `row_digest` | [175](../database/packages/04_provenance_recorder.sql#L175) | SHA-256 of previous hash + this row (`STANDARD_HASH`) |
| `log_change` | [187](../database/packages/04_provenance_recorder.sql#L187) | Writes `audit_log` with the hash chain |
| `verify_audit_chain` | [201](../database/packages/04_provenance_recorder.sql#L201) | Recomputes every hash; returns 0 if intact, else the first tampered `audit_id` |
| `check_transition` | [216](../database/packages/04_provenance_recorder.sql#L216) | Looks up `status_rules`; refuses illegal moves (-20002) or a missing reason (-20003) |
| `log_status` | [252](../database/packages/04_provenance_recorder.sql#L252) | Writes `status_history` |
| `raise_alert` | [258](../database/packages/04_provenance_recorder.sql#L258) | Writes `alerts` |
| `log_sign_in` | [265](../database/packages/04_provenance_recorder.sql#L265) | A `change_context` row per sign-in (also failed ones) |
| `generate_audit_triggers` | [279](../database/packages/04_provenance_recorder.sql#L279) | Builds the 10 audit triggers |
| `reconstruct_as_of` | [317](../database/packages/04_provenance_recorder.sql#L317) | **Time travel**: a row as it was at a past moment |

### `PKG_CASCADE`: automatic follow-ups. [07_cascade_followup_triggers.sql:25](../database/triggers/07_cascade_followup_triggers.sql#L25)
See table 5C.

### `PKG_BANK`: every action staff can take. [08_blood_bank_actions.sql](../database/packages/08_blood_bank_actions.sql)
Each procedure follows the same pattern: `begin_action` (context + role check) → validate → change data → triggers do the rest → `end_context`.

**Helpers:** `begin_action` [110](../database/packages/08_blood_bank_actions.sql#L110) (role check, admin can do anything, -20110), `need_reason` [121](../database/packages/08_blood_bank_actions.sql#L121), `next_donation_date` [133](../database/packages/08_blood_bank_actions.sql#L133) (3 months for men, 4 for women), `compatible` [149](../database/packages/08_blood_bank_actions.sql#L149) (**ABO/Rh compatibility rules**), `home_unit` [166](../database/packages/08_blood_bank_actions.sql#L166), `bags_available` [300](../database/packages/08_blood_bank_actions.sql#L300), `take_payment` [312](../database/packages/08_blood_bank_actions.sql#L312)

| Role | Procedure | Line |
|---|---|---|
| Front desk | `register_donor` (age 18 to 65) | [203](../database/packages/08_blood_bank_actions.sql#L203) |
| | `check_in_donor` (deferred / too soon) | [225](../database/packages/08_blood_bank_actions.sql#L225) |
| | `update_donor` (reason needed) | [249](../database/packages/08_blood_bank_actions.sql#L249) |
| | `register_patient` / `update_patient` | [265](../database/packages/08_blood_bank_actions.sql#L265) / [282](../database/packages/08_blood_bank_actions.sql#L282) |
| | `request_blood` (stock check + payment) | [331](../database/packages/08_blood_bank_actions.sql#L331) |
| | `cancel_request` (refund or not) | [368](../database/packages/08_blood_bank_actions.sql#L368) |
| | `record_transfusion` | [393](../database/packages/08_blood_bank_actions.sql#L393) |
| Lab | `collect_blood` (health check: Hb ≥ 12.5, weight, BP, pulse, fever; makes bags) | [412](../database/packages/08_blood_bank_actions.sql#L412) |
| | `start_testing` | [486](../database/packages/08_blood_bank_actions.sql#L486) |
| | `record_tests` (changing a result needs a reason) | [500](../database/packages/08_blood_bank_actions.sql#L500) |
| | `fail_donation` | [544](../database/packages/08_blood_bank_actions.sql#L544) |
| | `mark_sample_collected` | [355](../database/packages/08_blood_bank_actions.sql#L355) |
| | `start_crossmatch` / `crossmatch_bag` / `correct_crossmatch` / `finish_crossmatch` | [558](../database/packages/08_blood_bank_actions.sql#L558) / [597](../database/packages/08_blood_bank_actions.sql#L597) / [633](../database/packages/08_blood_bank_actions.sql#L633) / [687](../database/packages/08_blood_bank_actions.sql#L687) |
| | `crossmatch_complete` (auto CROSSMATCH_DONE) | [576](../database/packages/08_blood_bank_actions.sql#L576) |
| | `mark_no_match` | [712](../database/packages/08_blood_bank_actions.sql#L712) |
| | `issue_blood` / `give_blood` / `give_bag` | [724](../database/packages/08_blood_bank_actions.sql#L724) / [740](../database/packages/08_blood_bank_actions.sql#L740) / [777](../database/packages/08_blood_bank_actions.sql#L777) |
| | `quarantine_bag` / `return_bag` / `move_bag` | [804](../database/packages/08_blood_bank_actions.sql#L804) / [821](../database/packages/08_blood_bank_actions.sql#L821) / [838](../database/packages/08_blood_bank_actions.sql#L838) |
| | `record_temperature` | [851](../database/packages/08_blood_bank_actions.sql#L851) |
| Admin | `release_bag` / `discard_bag` | [863](../database/packages/08_blood_bank_actions.sql#L863) / [877](../database/packages/08_blood_bank_actions.sql#L877) |
| | `create_staff` / `set_password` / `set_staff_active` | [891](../database/packages/08_blood_bank_actions.sql#L891) / [908](../database/packages/08_blood_bank_actions.sql#L908) / [918](../database/packages/08_blood_bank_actions.sql#L918) |
| Any | `acknowledge_alert` | [933](../database/packages/08_blood_bank_actions.sql#L933) |
| System | `expire_bags` (called by the job) | [958](../database/packages/08_blood_bank_actions.sql#L958) |

### `PKG_DESK`, `PKG_LAB`, `PKG_ADMIN`, `PKG_COMMON`: the role "doors". [09_staff_role_actions.sql](../database/packages/09_staff_role_actions.sql)
They only pass their arguments on to `PKG_BANK`. **Why do they exist?** Each
database role account may execute **only its own package**, so Oracle itself
refuses a front-desk session that tries a lab action, even if the API had a bug.

| Package | Spec / body line | Who may run it |
|---|---|---|
| `pkg_desk` | [24](../database/packages/09_staff_role_actions.sql#L24) / [86](../database/packages/09_staff_role_actions.sql#L86) | BB_DESK |
| `pkg_lab` | [186](../database/packages/09_staff_role_actions.sql#L186) / [275](../database/packages/09_staff_role_actions.sql#L275) | BB_LAB |
| `pkg_admin` | [438](../database/packages/09_staff_role_actions.sql#L438) / [471](../database/packages/09_staff_role_actions.sql#L471) | BB_ADMIN |
| `pkg_common` | [531](../database/packages/09_staff_role_actions.sql#L531) / [542](../database/packages/09_staff_role_actions.sql#L542) | Everyone (read-only helpers + sign-in log) |

---

## 7. Security (two locks)

[12_views_roles_permissions.sql](../database/security/12_views_roles_permissions.sql)

- **Views** (line 29 to 76): `v_bag_fate` (bag → donor → patient), `v_status_trail` (state changes + who/why), `v_test_changes`, `v_audit_trail`, `v_open_alerts`
- **Roles** ([line 96](../database/security/12_views_roles_permissions.sql#L96)): `ROLE_FRONT_DESK` → EXECUTE pkg_desk ([112](../database/security/12_views_roles_permissions.sql#L112)); `ROLE_LAB` → pkg_lab ([114](../database/security/12_views_roles_permissions.sql#L114)); `ROLE_ADMIN` → pkg_admin + both other roles ([118](../database/security/12_views_roles_permissions.sql#L118))
- **No role has INSERT/UPDATE/DELETE on any table.** Only SELECT + EXECUTE on its own package
- `BB_APP` only reads `staff` and runs `pkg_common` ([137](../database/security/12_views_roles_permissions.sql#L137))

**Lock 1, Oracle:** which package a session may run (grants above).
**Lock 2, PKG_BANK:** `begin_action` checks the staff role, and `check_transition` checks `status_rules`.
(Plus lock 0 in the API: `requireRole` middleware.)

**Proxy login:** the API connects as `bb_app[bb_desk]` (BB_APP's password,
session as BB_DESK). See [backend/src/db/oracle.ts:41](../backend/src/db/oracle.ts#L41).

---

## 8. The scheduled job

[jobs/11_expire_bags_job.sql](../database/jobs/11_expire_bags_job.sql), `JOB_EXPIRE_BAGS`: `DBMS_SCHEDULER`, every hour,
runs `pkg_bank.expire_bags` → bags past `expires_at` become EXPIRED, logged under a SYSTEM context.

---

## 9. State machines (from `status_rules`): [seed/03, line 21 to 64](../database/seed/03_status_rules_staff_fridges.sql#L21)

- **Donation:** COLLECTED → TESTING → PASSED / FAILED (PASSED → FAILED allowed with reason)
- **Bag:** IN_TESTING → IN_STOCK → RESERVED → ISSUED → TRANSFUSED; side states QUARANTINED, RECALLED, DISCARDED, EXPIRED
- **Request:** REQUESTED → SAMPLE_COLLECTED → CROSSMATCHING → CROSSMATCH_DONE → ISSUED → COMPLETED; also NO_MATCH, CANCELLED

Also in seed/03: staff accounts [line 66](../database/seed/03_status_rules_staff_fridges.sql#L66)
(admin, desk1, desk2, lab1, lab2; password `123456`), fridges [line 77](../database/seed/03_status_rules_staff_fridges.sql#L77),
prices [line 87](../database/seed/03_status_rules_staff_fridges.sql#L87).

---

## 10. Backend (API): `backend/src/`

| File | Job |
|---|---|
| [index.ts](../backend/src/index.ts) | Starts Express; mounts routes: `/api/auth`, `/api` (common), `/api/desk`, `/api/lab`, `/api/admin` (lines 30 to 36) |
| [config.ts](../backend/src/config.ts) | Reads `.env` (DB user, password, connect string, JWT secret, port) |
| [db/oracle.ts](../backend/src/db/oracle.ts) | Connection pools, **one per role account**, proxy login; `query()` for SELECTs |
| [db/callProcedure.ts](../backend/src/db/callProcedure.ts) | Calls a PL/SQL procedure; routes `pkg_bank.x` to the role's own package (`doorFor`, line 18) |
| [middleware/auth.ts](../backend/src/middleware/auth.ts) | JWT in an httpOnly cookie; `requireAuth` sets the role for the DB session |
| [middleware/requireRole.ts](../backend/src/middleware/requireRole.ts) | 403 if the route is not for your role |
| [middleware/errorHandler.ts](../backend/src/middleware/errorHandler.ts) | Shows the database's own `ORA-20xxx` business-rule messages to the user |
| [routes/auth.ts](../backend/src/routes/auth.ts) | Login (bcrypt check, line 28), logout, `/me`; logs every sign-in |
| [routes/desk.ts](../backend/src/routes/desk.ts) | Front desk actions → `pkg_bank.register_donor`, `request_blood`… |
| [routes/lab.ts](../backend/src/routes/lab.ts) | Lab actions → `collect_blood`, `record_tests`, `crossmatch_bag`, `give_bag`… |
| [routes/admin.ts](../backend/src/routes/admin.ts) | Admin actions + **audit screens**: `/audit/as-of` uses `reconstruct_as_of` (line 180), `/audit/verify` uses `verify_audit_chain` (line 200) |
| [routes/common.ts](../backend/src/routes/common.ts) | Read-only lists and details for every role (donors, patients, requests, bags, alerts, stock) |
| [routes/history.ts](../backend/src/routes/history.ts) | History timelines for the donor and patient pages |
| [schemas/index.ts](../backend/src/schemas/index.ts) | Zod input validation |

## 11. Frontend (website): `frontend/src/`

- [routes/router.tsx](../frontend/src/routes/router.tsx): page addresses; `RoleGuard` hides lab and admin pages (lines 46 to 55)
- `features/`: one folder per screen: `auth/LoginPage`, `donors/`, `patients/`, `requests/`, `tests/TestsPage` (lab), `bags/`, `alerts/`, `admin/AuditPage` (provenance viewer), `admin/StaffPage`
- `components/ProvenancePanel.tsx`: the "Why / Where / How" panel; `HistoryTable.tsx`, `BagTrack.tsx`, `BagFate.tsx`: timelines
- [lib/api.ts](../frontend/src/lib/api.ts): every call to the backend

---

## 12. Queries and tests to show

- [queries/provenance_queries.sql](../queries/provenance_queries.sql): **Q1 to Q14** (why a bag is quarantined, why a donor is deferred, where a donor's blood went, cause tree, time travel Q11, hash check Q13, frozen inputs Q14). Output: `queries/provenance_queries_output.txt`
- [queries/demo_scenarios.sql](../queries/demo_scenarios.sql): **live demo, everything is rolled back afterwards**: S1 new donor to patient ([50](../queries/demo_scenarios.sql#L50)), S2 passed donation fails later ([81](../queries/demo_scenarios.sql#L81)), S3 corrected test ([105](../queries/demo_scenarios.sql#L105)), S4 freezer fault ([125](../queries/demo_scenarios.sql#L125)), S5 forbidden actions refused ([144](../queries/demo_scenarios.sql#L144))
- `tests/database/`: `verify_install`, `test_cascade_followups`, `test_billing`, `test_issue_bags_one_at_a_time`, `test_staff_role_permissions`

---

## 13. "Where does X happen?" quick answers

| Question | Show this |
|---|---|
| Where is WHO/WHY recorded? | `change_context` table [02:21](../database/schema/02_provenance_history_tables.sql#L21), filled by `set_context` [04:95](../database/packages/04_provenance_recorder.sql#L95) |
| Where are old/new values stored? | `audit_log` [02:44](../database/schema/02_provenance_history_tables.sql#L44), via `trg_aud_*` → `log_change` [04:187](../database/packages/04_provenance_recorder.sql#L187) |
| How do you detect tampering? | Hash chain: `row_digest` [04:175](../database/packages/04_provenance_recorder.sql#L175), `verify_audit_chain` [04:201](../database/packages/04_provenance_recorder.sql#L201); plus `trg_lock_*` make logs append-only |
| How do you rebuild old data? | `reconstruct_as_of` [04:317](../database/packages/04_provenance_recorder.sql#L317); query Q11 |
| What if someone edits with plain SQL? | `current_context_id` [04:130](../database/packages/04_provenance_recorder.sql#L130) logs `UNATTRIBUTED_DIRECT_SQL`; and no role has table write grants |
| Where are illegal state moves blocked? | `check_transition` [04:216](../database/packages/04_provenance_recorder.sql#L216) called by `trg_state_*` [06:19](../database/triggers/06_status_test_lock_triggers.sql#L19); rules in `status_rules` |
| How does a donation pass/fail automatically? | `trg_donation_flow` [07:248](../database/triggers/07_cascade_followup_triggers.sql#L248) → `donation_changed` [07:48](../database/triggers/07_cascade_followup_triggers.sql#L48) |
| How does an automatic change know its cause? | `begin_automatic` [04:159](../database/packages/04_provenance_recorder.sql#L159) sets `parent_context_id` |
| Blood group compatibility? | `pkg_bank.compatible` [08:149](../database/packages/08_blood_bank_actions.sql#L149) |
| Donor health check rules? | `collect_blood` [08:412](../database/packages/08_blood_bank_actions.sql#L412), lines 438 to 456 |
| Mutating-table problem? | Compound triggers in file 07 (AFTER STATEMENT) |
| Trigger order? | `FOLLOWS trg_decision_crossmatch` [07:301](../database/triggers/07_cascade_followup_triggers.sql#L301) |
| Role security in the database? | Grants [12:96 to 138](../database/security/12_views_roles_permissions.sql#L96); proxy accounts [setup/01](../database/setup/01_create_staff_role_accounts.sql#L38) |
| Where does the website call the database? | [callProcedure.ts](../backend/src/db/callProcedure.ts) (actions), [oracle.ts](../backend/src/db/oracle.ts) `query` (reads) |
| Fridge too warm? | `record_temperature` [08:851](../database/packages/08_blood_bank_actions.sql#L851) → `trg_fridge_temperature` [07:332](../database/triggers/07_cascade_followup_triggers.sql#L332) |
| Expired bags? | Job [11](../database/jobs/11_expire_bags_job.sql) → `expire_bags` [08:958](../database/packages/08_blood_bank_actions.sql#L958); `trg_state_bag` blocks issuing an expired bag |
| Billing / refund? | `take_payment` [08:312](../database/packages/08_blood_bank_actions.sql#L312), `cancel_request` [08:368](../database/packages/08_blood_bank_actions.sql#L368) |

---

## 14. One action, end to end (good to explain out loud)

**The lab enters test results with HBV positive:**

1. Website `TestsPage` → `POST /api/lab/donations/:id/tests` ([lab.ts:47](../backend/src/routes/lab.ts#L47))
2. `callProcedure('pkg_bank.record_tests')` → sent through **`pkg_lab`** as `bb_app[bb_lab]`
3. `pkg_bank.record_tests` [08:500](../database/packages/08_blood_bank_actions.sql#L500) → `begin_action` → **change_context row** (lab1, LAB_OFFICER, RECORD_TESTS)
4. `UPDATE donations SET test_hbv='POSITIVE'` fires:
   - `trg_aud_donations` → **audit_log** (old/new JSON, hashed)
   - `trg_test_results_audit` → **test_result_audit** (HBV: null → POSITIVE)
   - `trg_donation_flow` → `donation_changed` → **child context** (SYSTEM, parent = step 3) → donation FAILED
     - `trg_state_donation` checks the rule TESTING→FAILED for SYSTEM ✓ → **status_history**
     - `trg_decision_screening` → **decision_inputs** (frozen results)
     - again `trg_donation_flow` → bags DISCARDED (each checked by `trg_state_bag` + logged), donor DEFERRED
5. Commit. Query Q2 can now answer "why is this donor deferred?" all the way back to lab1's action.
