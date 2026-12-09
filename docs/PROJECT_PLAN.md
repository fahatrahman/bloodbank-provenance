# Blood Bank Provenance System: Project Plan (version 2)

CSE464 Advanced Database Systems, term project: a provenance-enabled RDBMS.
Demo: 10 December 2026. The full design is in [DESIGN.md](DESIGN.md); version 1
(28 tables, 42 triggers) is kept in `archive/v1/`.

---

## 1. The idea in one paragraph
A blood bank on Oracle used by three kinds of staff. The **front desk** registers
donors and patients and requests blood for a patient (stock cards show what is
available). The **lab** takes the donor's blood, enters 6 test results (the
database decides passed / failed and puts passed bags in stock), collects the
patient's sample, crossmatches bag by bag (pass / fail) and gives the blood. The **admin** watches: stock and history (who did what, when), and decides about quarantined bags.
Every change is recorded automatically: who, role, when, why, before and after.
When a passed donation is later found unsafe, the database itself quarantines
the bags in the fridge, recalls the ones on a ward, raises an alert for the ones
already given and defers the donor; every one of those changes links back to
the lab officer's action that caused it.

---

## 2. Faculty deliverables, and the file that satisfies each

| Faculty asks for | Our file |
|---|---|
| A commented SQL script for the schema, triggers, procedures and sample data that makes the database ready when run | `deliverables/BloodBank_Setup.sql` (built from `database/` by `scripts/build_deliverables.py`) |
| A working database with audit logging enabled | Result of `database/install.sql` (checked by `tests/database/verify_install.sql`) |
| Provenance queries with sample outputs, in a separate commented script | `queries/provenance_queries.sql` = `deliverables/BloodBank_Provenance_Queries.sql` |
| GUI (optional) | `frontend/` + `backend/`, run locally with `npm run dev` |
| Final report | `docs/report/`, following `REPORT_OUTLINE.md` |

---

## 3. Architecture

```
 React + TypeScript + Tailwind (frontend/, http://localhost:5173)
        |  sign-in cookie (JWT, httpOnly); every sign-in is a CHANGE_CONTEXT row
        v
 Node.js + Express + TypeScript API (backend/, http://localhost:4400): signs in as BB_APP, then
        |  works AS the role's own account (proxy): BB_DESK / BB_LAB / BB_ADMIN
        |  checks the role, then calls ONE procedure of the role's package (PKG_DESK / PKG_LAB / PKG_ADMIN)
        v
 PKG_BANK  -- the only way to change data (no account has INSERT/UPDATE/DELETE; Oracle refuses another role's package)
        |  begin_action: CHANGE_CONTEXT(who, role, action, reason); role check (admin may do all)
        v
 12 business tables --> 28 triggers --> 6 provenance tables
                        |- 9 generated audit triggers (JSON before/after, SHA-256 hash chain)
                        |- 3 state triggers (STATUS_RULES check, STATUS_HISTORY)
                        |- 1 test-result trigger (TEST_RESULT_AUDIT)
                        |- 3 decision triggers (DECISION_INPUTS: inputs frozen at each decision)
                        |- 5 cascade triggers (each follow-up opens a child CHANGE_CONTEXT)
                        '- 6 lock triggers (provenance tables are append-only)
```

**Key design rules**
1. **One data-driven state machine.** `STATUS_RULES` says which role may move a donation, bag or request from which state to which, and whether a reason is needed.
2. **No direct table edits.** All changes go through PKG_BANK, so every change has a person, a role and (where needed) a reason. A direct UPDATE of a state is refused.
3. **Automatic changes are traceable.** Each follow-up points to its cause through `CHANGE_CONTEXT.parent_context_id`.
4. **Audit tables are append-only** (lock triggers) and **tamper-evident** (hash chain).

---

## 4. Database objects

| Object | Count | Where |
|---|---|---|
| Tables | 18 (12 business + 6 provenance) | `database/schema/01_blood_bank_tables.sql`, `02_provenance_history_tables.sql` |
| Triggers | 23 | `database/triggers/05_audit_log_triggers.sql` (generated), `06_status_test_lock_triggers.sql`, `07_cascade_followup_triggers.sql` |
| Packages | 3: PKG_PROVENANCE, PKG_CASCADE, PKG_BANK | `database/packages/04_provenance_recorder.sql`, `triggers/07_cascade_followup_triggers.sql`, `packages/08_blood_bank_actions.sql` |
| Views | 5: V_BAG_FATE, V_STATUS_TRAIL, V_TEST_CHANGES, V_AUDIT_TRAIL, V_OPEN_ALERTS | `database/security/12_views_roles_permissions.sql` |
| Roles | 3: ROLE_FRONT_DESK -> BB_DESK, ROLE_LAB -> BB_LAB, ROLE_ADMIN -> BB_ADMIN (no passwords; reached through BB_APP) | same file |
| Scheduled job | 1: JOB_EXPIRE_BAGS (hourly) | `database/jobs/11_expire_bags_job.sql` |
| Provenance queries | 14 (why: Q1-Q4 + Q14, where: Q5-Q8, how: Q9-Q13) | `queries/provenance_queries.sql` |
| Demo scenarios | 5 (each rolls back) | `queries/demo_scenarios.sql` |
| Cascade tests | 27 checks | `tests/database/test_cascade_followups.sql` |
| Role account tests | 32 checks (4 accounts x 8) | `tests/database/test_staff_role_permissions.sql` |
| API tests | 31 (sign-in, roles, input checks, refusals, provenance, full journey) | `tests/app/*.test.ts` |

State diagrams: `docs/diagrams/state_diagrams.md` (generated from STATUS_RULES); cascades: `docs/diagrams/cascade_flows.md`; ER diagram: `docs/diagrams/er_diagram.md` (generated).

---

## 5. File structure

```
database/
  setup/00_create_database_accounts.sql        once, as SYSTEM: users BLOODBANK and BB_APP (+ 01_create_staff_role_accounts.sql: BB_DESK, BB_LAB, BB_ADMIN)
  install.sql / uninstall.sql      build / remove everything (install.log)
  schema/01_blood_bank_tables.sql    12 tables (incl. CHARGE_RATES, PAYMENTS)
  schema/02_provenance_history_tables.sql  6 provenance tables (incl. DECISION_INPUTS)
  seed/03_status_rules_staff_fridges.sql       state rules, staff, fridges
  packages/04_provenance_recorder.sql   who/why, audit writer, hash chain, time travel
  triggers/05_audit_log_triggers.sql            generates the 10 audit triggers
  triggers/06_status_test_lock_triggers.sql       state, test-result and lock triggers
  triggers/07_cascade_followup_triggers.sql          PKG_CASCADE + the 5 cascade triggers
  packages/08_blood_bank_actions.sql         every staff action
  jobs/11_expire_bags_job.sql                 hourly expiry job
  security/12_views_roles_permissions.sql     views, roles, grants
  seed/13_sample_data.sql          the demo stories, entered through PKG_BANK
  seed/14_more_sample_data.sql     5+ records for every page, 6 donors of every group in stock
queries/provenance_queries.sql     14 queries with sample outputs
queries/demo_scenarios.sql         viva demos S1-S5
tests/database/                    verify_install.sql, test_cascade_followups.sql, test_staff_role_permissions.sql
tests/app/                         roles.test.ts, api.test.ts (33 API tests, node:test)
backend/src/routes/                auth, common (lists and journeys), desk, lab, admin
frontend/src/features/             donors, patients, requests, tests, bags, alerts, admin
scripts/                           reset_db.ps1, run_queries.ps1, build_deliverables.py, generate_diagrams.sql
deliverables/                      the generated single-file scripts
docs/                              DESIGN.md, this plan, diagrams, report outline
archive/v1/                        the first version (28 tables), for reference
```

---

## 6. Status (8 December 2026)

- [x] Version 2 design (DESIGN.md)
- [x] Database: 18 tables, 28 triggers, 7 packages, one database account per role, 0 invalid objects, hash chain intact
- [x] Sample data covering every story (passed, failed at once, failed later, corrected result, fridge fault, recall, cancelled)
- [x] Provenance queries Q1-Q14 with sample outputs; demo scenarios S1-S5; 27/27 cascade checks pass (on a fresh install)
- [x] API and screens for all three roles, checked in the browser
- [x] Deliverables rebuilt
- [ ] Screenshots, then the report, then viva preparation

---

## 7. Suggested split for a team of four

| Member | Owns |
|---|---|
| A | Schema (01-03), sample data (13), ER diagram |
| B | Provenance engine (04-06), hash chain, time travel |
| C | Cascades and PKG_BANK (07-08), demo scenarios, cascade tests |
| D | Queries (Q1-Q14), GUI, report assembly |

Everyone must be able to explain the cascades and the provenance tables in the viva.

---

## 8. Risks and how we handle them

| Risk | Mitigation |
|---|---|
| ORA-04091 "mutating table" error inside cascades | Use compound triggers, or move the logic into procedures |
| Scope is too big | Stop after any stage; every stage is complete on its own |
| Script fails on the examiner's machine | `uninstall.sql`, then `install.sql`, tested from a clean start; `verify_install.sql` checks the result |
| Team can't explain the advanced parts | Demo scenarios double as viva rehearsal |
| Real patient data | Use made-up demo data only |
| Always Free Oracle database stops after 7 days unused | Log in or run a query at least weekly; keep the local database as a backup for the viva |
| Render free backend sleeps when idle (first request ~1 min) | Open the site a few minutes before the demo |
| Site is public on the internet | Login required for every page; demo data only; secrets only in hosting settings, never in Git |

---

## 9. Hosting (OPTIONAL, only if time remains after stage 3)

**Decision (2026-12-08): everything runs locally.** The database, the API and the website all run on our own laptop, and the report screenshots and the viva demo are done locally. Hosting online is an optional extra at the very end; nothing in the faculty requirements needs it.

If we do host it later:

| Part | Where it runs | What it holds |
|---|---|---|
| **Database** | **Oracle Autonomous Database** (Oracle Cloud Always Free; Oracle 23ai) | **All data**: the 18 tables, triggers, packages, audit trail |
| **Backend (API)** | **Render** (free web service) | No data. Our Express code: checks login and role, calls the Oracle procedures |
| **Frontend** | **Vercel** (free) | No data. The React pages shown in the browser |

**Development:** the local Oracle (FREEPDB1) during stages 1–2; the same scripts are then run on the cloud database.

**Differences on Autonomous Database to handle in the scripts:**
- There is no SYSTEM or SYSDBA; the admin user is `ADMIN`, so `00_create_database_accounts.sql` needs a cloud variant (no `ALTER SESSION SET CONTAINER`).
- Connections use TLS; node-oracledb thin mode supports this with the connection string from the cloud console.
- Allow the backend's address in the database's access list (or allow all with TLS + strong passwords for the demo).

**Why the backend is not on Vercel:** Vercel runs code as short-lived functions, which open a new Oracle connection on many requests. A normal always-on server (Render) keeps one connection pool, which suits Oracle better. Putting the API on Vercel too is possible with a very small pool if we want a single host.
