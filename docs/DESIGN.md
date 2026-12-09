# Blood Bank Provenance System: Design (version 2)

Version 2 is a clean redesign of the first build: **18 tables, 28 triggers, 7 packages**.
The first build (28 tables, 42 triggers) is kept in `archive/v1` for reference.

## 1. The story

| Who | Does |
|---|---|
| **Front desk** | Registers **donors** and **patients** (or picks a returning one from the name suggestions). Sends a returning donor to the lab: the database refuses it if the 3 / 4 month gap is not over or the donor is deferred (CHECK_IN_DONOR). **Requests blood** for a patient, seeing the stock first (stock cards on every page). |
| **Lab officer** | Takes the donor's blood after a health check, enters the **test results** (5 infection tests + blood group; the database passes or fails the donation and puts passed bags in stock). Collects the patient's **sample**, **crossmatches** bag by bag (pass / fail) and **gives** the blood. |
| **Admin** | Can do everything the front desk and the lab can, plus decide about quarantined bags, manage staff, and read the full audit trail. |

Two journeys are tracked from start to finish.

**The patient's sample (BLOOD_REQUESTS.status)**

```
REQUESTED --lab--> SAMPLE_COLLECTED --lab--> CROSSMATCHING --system--> CROSSMATCH_DONE --lab--> ISSUED --system--> COMPLETED
(the first crossmatched bag starts CROSSMATCHING; when the last bag the request
 needs passes, the database moves it to CROSSMATCH_DONE by itself (automatic
 action CROSSMATCH_COMPLETE); a kept bag that later becomes unusable or a
 crossmatch corrected to failed moves it back. Each bag that passed is issued
 and given ON ITS OWN (GIVE_BAG), even while the request's other bags are still
 being crossmatched; the request shows ISSUED once blood goes out after the
 crossmatch is done, and becomes COMPLETED only when every bag asked for was
 given. "Issue all" (GIVE_BLOOD) gives every passed bag in one action. A request
 with a bag already given can no longer be cancelled)
                                                        |  ^
                                                        v  | (lab tries again)
                                                      NO_MATCH
any open state --front desk/admin, with reason--> CANCELLED
CROSSMATCH_DONE / ISSUED --automatic--> CROSSMATCHING   (a reserved/issued bag was withdrawn)
```

**The donor's blood (DONATIONS.status), and its bags (BLOOD_BAGS.status)**

```
donation:  COLLECTED --lab--> TESTING --automatic--> PASSED   (all 5 tests negative)
                                        --automatic--> FAILED   (any test positive)
           PASSED --lab, with reason--> FAILED   (a later re-test or correction)

bag:       IN_TESTING --auto--> IN_STOCK --auto--> RESERVED --lab--> ISSUED --auto--> TRANSFUSED
           IN_TESTING --auto--> DISCARDED                         (donation failed first time)
           IN_STOCK / RESERVED --lab or auto--> QUARANTINED       (doubt, failed later, fridge fault)
           ISSUED --lab or auto--> RECALLED                       (already sent to the ward)
           QUARANTINED / RECALLED --admin, with reason--> IN_STOCK or DISCARDED
           IN_STOCK / RESERVED / QUARANTINED --auto--> EXPIRED
```

When a **PASSED donation becomes FAILED**, the database itself:
bags still in the fridge are **quarantined**, bags on a ward are **recalled**,
bags already given raise an alert to **notify the patient's doctor**, and the
donor is **deferred**. Every one of these changes is recorded and linked back
to the lab officer's action that caused it.

## 2. Tables (18)

| Group | Table | Holds |
|---|---|---|
| People | `STAFF` | Accounts, role, bcrypt password hash |
| | `DONORS` | Donor details and whether they may donate |
| | `PATIENTS` | Patient details |
| Blood | `DONATIONS` | One collection of blood: the 5 test results and blood group are columns |
| | `BLOOD_BAGS` | Bags made from a donation (red cells, plasma, platelets), state, fridge, expiry |
| | `STORAGE_UNITS` | Fridges and freezers, safe range, latest temperature |
| Patients' blood | `BLOOD_REQUESTS` | The patient's request and sample state |
| | `CROSSMATCHES` | Each bag tested against the patient's sample. A wrong result is corrected by a NEW row (revision 2, `supersedes_id`); the first decision is kept. `V_CROSSMATCH_NOW` shows the ones in force |
| | `TRANSFUSIONS` | Bag issued to the patient |
| Billing | `CHARGE_RATES` | The price list (Tk). The blood is free: per bag the patient pays the 6 screening tests (HIV 200, HBsAg 150, Anti-HCV 200, VDRL 55, malaria 50, group 100 = 755) and processing (red cells 300, plasma 500, platelets 600) |
| | `PAYMENTS` | One per request, taken at the desk when the request is made (a request is saved only together with its payment, status `PAID`). Per bag asked for: extra crossmatch tries are free. The price list used is frozen in `LINES` (JSON). Cancelled before the crossmatch is done: `REFUNDED`; after: `NOT_REFUNDED`, with who, when and why |
| Rules | `STATUS_RULES` | Which role may move which record from which state to which (the state machine as data) |
| Provenance | `CHANGE_CONTEXT` | One row per action: who, role, why, when, and the action that caused it (automatic follow-ups point to their cause). Sign-ins are recorded here too. |
| | `AUDIT_LOG` | Every insert/update/delete on the 10 audited business tables: whole row before and after (JSON), hash-chained against tampering |
| | `STATUS_HISTORY` | Every state change of a sample, donation or bag: from, to, and the action |
| | `TEST_RESULT_AUDIT` | Every test result entered or changed: old result, new result, and the action |
| | `DECISION_INPUTS` | Frozen decision inputs: at every crossmatch, screening pass/fail and bag given, the facts it was decided on (bag, tests, patient group, use-by, fridge ...) as JSON, at that moment |
| | `ALERTS` | Problems found automatically, for one role to acknowledge with a note |

## 3. Triggers (28)

| Kind | Triggers | Count |
|---|---|---|
| Audit (generated from the data dictionary) | `TRG_AUD_<table>` on the 10 audited business tables (all but `STATUS_RULES`, `CHARGE_RATES`) | 10 |
| State rules + history | `TRG_STATE_DONATION`, `TRG_STATE_BAG`, `TRG_STATE_REQUEST`: check `STATUS_RULES`, stop an expired bag from being used, write `STATUS_HISTORY` | 3 |
| Test provenance | `TRG_TEST_RESULTS_AUDIT`: one `TEST_RESULT_AUDIT` row per changed test | 1 |
| Frozen decision inputs | `TRG_DECISION_CROSSMATCH`, `TRG_DECISION_SCREENING`, `TRG_DECISION_ISSUE`: copy what each decision was based on into `DECISION_INPUTS` | 3 |
| Automatic follow-ups (cascades) | `TRG_DONATION_FLOW` (pass/fail and its consequences), `TRG_BAG_WITHDRAWN`, `TRG_CROSSMATCH_RESERVE` (also: a crossmatch corrected to failed puts the bag back in stock), `TRG_TRANSFUSION_GIVEN`, `TRG_FRIDGE_TEMPERATURE` | 5 |
| Tamper protection | `TRG_LOCK_*` on the 6 provenance tables (alerts: only the acknowledgement may change) | 6 |

## 4. Packages (7)

- `PKG_PROVENANCE`: who/why context and automatic follow-ups, audit writer with hash chain, state-rule check, alerts, audit-trigger generator, time travel (`reconstruct_as_of`), `verify_audit_chain`.
- `PKG_CASCADE`: the automatic follow-ups the triggers run.
- `PKG_BANK`: every action a person can take, one procedure each, with its role check.
- `PKG_DESK`, `PKG_LAB`, `PKG_ADMIN`: the doors into PKG_BANK, one per kind of staff (each only passes its arguments on).
- `PKG_COMMON`: read-only rules (blood group compatibility, next donation date) and the sign-in log, for every account.

### Database accounts (two locks)

| Account | Password | May run | Used for |
|---|---|---|---|
| `BLOODBANK` | yes | everything (owner) | installing |
| `BB_APP` | yes | `PKG_COMMON`, read `STAFF` | signing staff in; then opens sessions as the role accounts (proxy) |
| `BB_DESK` | none (proxy only) | `PKG_DESK` | front-desk requests |
| `BB_LAB` | none (proxy only) | `PKG_LAB` | lab requests |
| `BB_ADMIN` | none (proxy only) | `PKG_ADMIN`, `PKG_DESK`, `PKG_LAB`, `PKG_PROVENANCE` | admin requests |

1. **Oracle** refuses a package that is not the account's own (PLS-00201), and any direct INSERT / UPDATE / DELETE (ORA-41900). Proven by `tests/database/test_staff_role_permissions.sql` (32 checks, run by `scripts/test_staff_role_permissions.ps1`).
2. **PKG_BANK** then checks the staff member's role and `STATUS_RULES` again.

## 5. Screens

| Front desk | Lab officer | Admin |
|---|---|---|
| Patient's requests (request only when in stock, take the payment, receipt) | Donor's blood (donors to collect / donations to test / passed / failed) | Alerts, with a "Bags to decide" tab (quarantined and recalled bags: release or discard) |
| Patients | Patient's requests (sample, crossmatch pass / fail, give blood; history on the page) | |
| Donors | Blood bags (stock, quarantine, fridges) | Audit trail: actions, state changes, test changes, row changes |
| Alerts | Donors (collect blood) | Staff |
| | Alerts | plus every front desk and lab screen |

Pages are one box deep (a section is a heading, not a box around boxes), and each fact has one home. Clicking a donor, a patient, a request or a bag opens its **journey**:

- **Donor**: can they donate and their numbers in the header; every donation with its health check and tests beside *where the blood went* (one line per bag, opening the bag), then its history (older ones fold away).
- **Patient**: one table of requests grouped by visit (need, doctor, status, bags issued, next step); each row opens the request.
- **Request**: one progress track per bag with the lab's next step under it, then the Provenance panel.
- **Bag**: its facts in the header (kind, group, fridge, use-by, donation, donor, patient), then the Provenance panel.

**Provenance panel** (request and bag pages): a picker for the decision (every crossmatch revision, the screening, the bag given) and three tabs:

| Tab | Shows | From |
|---|---|---|
| Why · Decision | outcome, revision, reason, who and when; the facts it was made on (bag and patient group, bag state, use-by, tests) | `DECISION_INPUTS`, `CHANGE_CONTEXT` |
| Where · Evidence | the linked chain donor -> donation -> bag -> patient -> request; where the blood was (fridge and its temperature, ward); which tables hold the record | `DECISION_INPUTS` and its foreign keys |
| How · Steps & history | the derivation (inputs frozen -> rule applied -> result -> automatic follow-ups), the revisions of a corrected crossmatch, and the full history | `STATUS_HISTORY` through `CHANGE_CONTEXT.parent_context_id` |

A lab officer corrects a crossmatch from the Why tab. Donor and patient pages keep each donation or visit in one card; the history of older, finished ones folds away. On a record's own page the stock shows as one slim row that opens into the full tiles.
