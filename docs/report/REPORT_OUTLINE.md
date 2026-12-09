# Final Report Outline

This follows the faculty's 9-section template, with our content mapped to each section.

**Cover page:** course (CSE464 Advanced Database Systems), title ("Blood Bank Provenance System: A Provenance-Enabled RDBMS"), group members and IDs, instructor, date.

1. **Introduction**
   - The scenario: a blood bank with front desk, lab and admin users
   - Why provenance matters here: patient safety, recalls, look-back tracing, fraud prevention
   - The why, where and how provenance types, with one example of each from our system
2. **Database Design**
   - ER (schema) diagram of the 18 tables (`docs/diagrams/er_diagram.md`)
   - Table list with keys, plus the normalization argument (third normal form; test results as columns of DONATIONS, since every donation has the same 6 tests)
   - The 3 state machines (diagrams) and the `STATUS_RULES` design
3. **Audit Table Design**
   - Figure and SQL code for each of the 6 provenance tables (CHANGE_CONTEXT, AUDIT_LOG, STATUS_HISTORY, TEST_RESULT_AUDIT, DECISION_INPUTS, ALERTS)
   - Captured metadata: action, time, staff, role, database user, host, reason, before and after JSON, table and row, cause (parent action), hash
4. **Trigger and Procedure Implementation**
   - Generic audit triggers (show the generator and one generated trigger)
   - State, test-result, cascade and lock triggers: code with explanations (23 in all)
   - Packages: PKG_PROVENANCE, PKG_CASCADE, PKG_BANK
   - Role-based security (no direct table edits)
5. **Provenance Queries:** for each of Q1–Q14:
   - SQL code
   - Type of provenance (why, where or how)
   - Sample result screenshot and interpretation
6. **GUI Tool**
   - Role menus, donor journey (where the blood went), request page (next step), blood tests, audit trail (actions / states / tests / rows)
   - Screenshots
7. **Challenges and Lessons Learned**
   - The mutating-table error and compound triggers
   - Linking cascades to their cause
   - Making the audit log tamper-evident
   - Redesigning from 28 tables to 15 to keep it simple
8. **Conclusion:** what we built, and future work (real fridge sensors, barcode scanning, linking with hospital systems)
9. **Appendix:** references (ISBT 128 traceability guide, FDA 21 CFR Part 11, Oracle documentation), plus extra screenshots
