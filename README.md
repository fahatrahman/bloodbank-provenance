# Blood Bank Provenance System

A provenance-enabled relational database on Oracle Database 23ai Free (26ai). It tracks every blood unit from donor to patient. Every change records who made it, when, why, and the values before and after. Problems found later, such as a positive infection test or a fridge temperature failure, are traced to every affected bag and patient automatically.

<p align="center"><img src="docs/report/figures/cover_hero.png" alt="Every bag, from donor to patient, with the reason for every change" width="420"></p>

- **Live system:** https://bloodbank-ewu.centralindia.cloudapp.azure.com
- **Source code:** https://github.com/fahatrahman/bloodbank-provenance
- **Report (PDF):** [docs/report/BloodBank_Provenance_Report.pdf](docs/report/BloodBank_Provenance_Report.pdf): design, audit tables, triggers, the 14 provenance queries and the GUI
- **Screenshots (PDF):** [docs/report/BloodBank_Screenshots.pdf](docs/report/BloodBank_Screenshots.pdf); the images are in [docs/report/figures/](docs/report/figures/)
- **Design (tables, triggers, screens):** [docs/DESIGN.md](docs/DESIGN.md)
- **Code guide (where everything is):** [docs/CODE_GUIDE.md](docs/CODE_GUIDE.md)

## Quick start

1. **One time, as SYSTEM:** create the accounts (BLOODBANK, BB_APP, then BB_DESK, BB_LAB, BB_ADMIN).

   ```
   sqlplus system@localhost:1521/freepdb1 @database/00_create_database_accounts.sql
   sqlplus system@localhost:1521/freepdb1 @database/01_create_staff_role_accounts.sql
   ```

2. **Build the whole database** from inside the `database` folder:

   ```
   sqlplus bloodbank@localhost:1521/freepdb1 @install.sql
   ```

3. **Run the provenance queries:**

   ```
   sqlplus bloodbank@localhost:1521/freepdb1 @../queries/provenance_queries.sql
   ```

   Shortcuts (read the password from `.env`):
   - `.\scripts\reset_db.ps1`: rebuild the database from scratch
   - `.\scripts\check_in_donors.ps1`: on a day after the build, the front desk checks in 6 donors, so the lab has donors to collect
   - `.\scripts\run_queries.ps1`: run the queries, paste their outputs into the `.sql` file, rebuild `deliverables/`
   - `sqlplus ... @queries/demo_scenarios.sql`: demo scenarios S1-S5 (each rolls back, so they can be repeated)
   - `sqlplus ... @tests/database/test_cascade_followups.sql`: 27 PASS/FAIL checks of the automatic follow-ups (rolled back); `@tests/database/test_billing.sql`: 5 checks of payment, stock refusal and refunds (rolled back); `@tests/database/test_issue_bags_one_at_a_time.sql`: 7 checks that each bag is issued on its own (rolled back)
   - `.\scripts\test_staff_role_permissions.ps1`: 32 checks that Oracle keeps each role account (BB_DESK, BB_LAB, BB_ADMIN, BB_APP) to its own package
   - `.\scripts\test_app.ps1` (or `npm test` in `backend`): 33 API tests against the running app: sign-in, role routing, input checks, database refusals, provenance on the pages, and one full donor-to-patient journey with a corrected crossmatch
   - `sqlplus ... @scripts/generate_diagrams.sql`: regenerate the ER and state diagrams in `docs/diagrams/`

4. **Web app (React + Node.js), locally:**

   ```
   npm install
   npm run dev
   ```

   Then open http://localhost:5173. Before the first run, create `backend/.env` from `backend/.env.example` with a long random `JWT_SECRET`; leave `DB_PASSWORD` empty to use `BB_APP_PASSWORD` from the root `.env`. The frontend needs no settings locally.

   Demo accounts: `desk1`, `desk2` (front desk), `lab1`, `lab2` (lab officer), `admin` (admin). Every account uses the demo password `123456` (local test data only).

## Where it runs
Everything runs locally: Oracle (FREEPDB1), the API on http://localhost:4400 and the website on http://localhost:5173. It is also hosted online (link above): an Azure virtual machine runs Oracle Database Free in Docker, the API with Node.js and Caddy for https.

**Demo with a public link:** double-click `START-DEMO.cmd`. It builds and serves the website and API together on http://localhost:4500, then opens a Cloudflare quick tunnel (`tools\cloudflared.exe`, no account) and prints an `https://….trycloudflare.com` link that works on any phone or PC while the window stays open. The database stays on this computer. Setting it up on another computer: [docs/LAPTOP_SETUP.md](docs/LAPTOP_SETUP.md).

## Status
Version 2 (18 tables, 28 triggers, 7 packages) is built, tested and deployed: database, queries, demo scenarios, cascade tests and the web app for all three roles. Version 1 is kept in `archive/v1/`.
