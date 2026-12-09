# Running the demo on the laptop (with a public link)

The whole system runs on the laptop: the Oracle database, the API and the website.
`START-DEMO.cmd` gives a public `https://….trycloudflare.com` link, so anyone can
open the site on a phone or PC. The database itself is never on the internet; only
the website is forwarded, through `tools\cloudflared.exe`.

---

## Part 1: one-time setup (do this the day before)

### 1. Replace Oracle 18c XE with Oracle Database 23ai Free

The project is built and tested on 23ai Free. 18c lacks some of what it uses.

1. **Optional:** if you want to keep anything from the old DBMS course, export it first
   (in SQL Developer: *Tools → Database Export*).
2. Uninstall 18c XE: *Settings → Apps → Installed apps → Oracle Database 18c Express
   Edition → Uninstall*. Restart the laptop.
3. Download **Oracle Database 23ai Free for Windows** (the `.zip` for Windows x64) from
   <https://www.oracle.com/database/free/get-started/>. Unzip it and run `setup.exe`.
4. Keep the defaults (port 1521). When asked, choose a password for SYS/SYSTEM and
   **remember it**: you need it once, in step 4 below.
5. When it finishes, the Windows services `OracleServiceFREE` and
   `OracleOraDB23Home1TNSListener` are running, and the database is `FREEPDB1`.
   Both start by themselves with Windows.

Check it in a new PowerShell window:

```powershell
sqlplus system@localhost:1521/freepdb1
```

Type the SYSTEM password; you should get an `SQL>` prompt. Type `exit`.

### 2. Install Node.js

Install **Node.js 24 LTS** from <https://nodejs.org>, with the default options.

### 3. Copy the project

On this PC, zip the `D:\CSE464\project` folder **without** the `node_modules` folders
(the start script reinstalls them). Make sure these come with it:

| File | Why |
|---|---|
| `.env` (project root) | the database passwords |
| `backend\.env` | the API's settings (sign-in secret) |
| `tools\cloudflared.exe` | makes the public link |

Unzip it on the laptop, for example to `D:\CSE464\project`.

### 4. Create the database accounts (once)

Open PowerShell in the project folder:

```powershell
sqlplus system@localhost:1521/freepdb1 "@database/setup/00_create_database_accounts.sql"
```

It asks for the SYSTEM password, then for two new passwords. Type **the same
passwords that are in the project's `.env`**: `BLOODBANK_PASSWORD` for BLOODBANK and
`BB_APP_PASSWORD` for BB_APP. It also creates the role accounts BB_DESK, BB_LAB and BB_ADMIN.

### 5. Build the database

```powershell
.\scripts\reset_db.ps1
```

This creates all 18 tables, 28 triggers, the packages and the sample data. It
takes a few minutes. Every page then has at least five records:

- **Donors:** about 80, including 13 who haven't given blood yet and 6 deferred.
- **Donations:** 6 being tested, 57 passed and 6 failed.
- **Patients and requests:** 12 patients. 9 requests are open, at every step
  (waiting for the sample, sample collected, crossmatching, crossmatch done,
  issued, no match), and 6 are completed.
- **Stock:** 16–20 bags in stock for every blood group (red cells, plasma and
  platelets), plus 8 quarantined bags waiting for the admin and 6 open alerts.

**Do this step the day before the demo.** A donor registered today counts as
already sent to the lab today, so the "Can donate" list fills up from the next day. Errors, if any, are in
`database\install.log`. The first lines saying an object "does not exist" are
normal: on an empty database there is nothing to remove yet.

### 6. Test it

Double-click `START-DEMO.cmd`. The first run installs packages and builds the website
(a few minutes). It should end with:

```
Database OK: 5 staff accounts found.
PUBLIC LINK (copied to the clipboard):
https://some-random-words.trycloudflare.com
```

Open the link on your phone. Sign in as `desk1` / `123456`. Press Enter in the window to stop.

---

## Part 2: on demo day

1. **Send donors to the lab.** Open PowerShell in the project folder and run:

   ```powershell
   .\scripts\check_in_donors.ps1
   ```

   The front desk account checks in 6 donors who can give blood today, so the
   lab's "Donors to collect" list has people in it. Each check-in is recorded
   like a click on "Send to lab".
2. **Plug the laptop in.** Make sure it won't sleep during the demo:
   *Settings → System → Power → Screen and sleep → "Never" when plugged in*.
3. **Connect to the internet.** Use university Wi-Fi, or your phone's hotspot if the
   link doesn't come up on campus Wi-Fi.
4. **Double-click `START-DEMO.cmd`.** Wait for the green "Database OK" line and the
   yellow link. The link is copied to the clipboard and opens in the browser.
5. **Share the link.** For phones, use Chrome's *Share → QR code* on that page.
6. **Show the database side** in SQL Developer, connected as `bloodbank` to
   `localhost:1521/FREEPDB1`:
   - triggers: *Triggers* in the tree, or `SELECT trigger_name, status FROM user_triggers;`
   - the audit trail and decisions: `@queries/provenance_queries.sql`
   - the viva scenarios: `@queries/demo_scenarios.sql` (each rolls back)
7. **Afterwards**, press Enter in the start window (or close it). The link stops
   working at once.

**Keep in mind:**
- The link is new every time you start it, so share it on the spot.
- Everything also works on the laptop alone at `http://localhost:4500`, even with no internet.
- Every staff account uses the password `123456`.

---

## Part 3: keeping the laptop up to date (Git)

The project is in a private GitHub repository. Changes are made on the main PC,
sent to GitHub, and pulled onto the laptop. The `.env` files (passwords) and
`tools\cloudflared.exe` are **not** in Git, so they never reach GitHub; the
laptop keeps its own copies.

### Once: replace the zipped copy with a Git copy

1. Install Git for Windows from <https://git-scm.com/download/win> (default options).
2. Rename the zipped folder, for example `D:\CSE464\project` to `D:\CSE464\project-zip`.
3. In PowerShell, inside `D:\CSE464`, download the project
   (use your repository's address):

   ```powershell
   git clone https://github.com/YOUR-NAME/YOUR-REPO.git project
   ```

   The first time, a GitHub sign-in window opens. Sign in there.
4. From `project-zip`, copy these into the new `project` folder, to the same places:
   `.env`, `backend\.env` and `tools\cloudflared.exe`.
5. Inside `D:\CSE464\project`, run `npm install`, then `npm run build`. The database
   is already built, so you don't need to rebuild it.
6. When START-DEMO works from the new folder, you can delete `project-zip`.

### On the main PC, after a change

```powershell
git add -A
git commit -m "What changed"
git push
```

### On the laptop, to get the change

```powershell
.\scripts\update.ps1
```

It downloads only the changed files and rebuilds the website and the API. If the
database scripts changed, it asks whether to rebuild the database. Rebuilding
replaces the laptop's data with the sample data, so answer `n` if you want to keep
what you entered there. Then restart START-DEMO.

Don't edit files on the laptop: keep every change on the main PC, so the two
copies never disagree.

---

## If something goes wrong

| Message | What to do |
|---|---|
| `The API did not start` | Check *Services* for `OracleServiceFREE` and start it if needed. The details are in `logs\api-errors.log`. |
| `The API cannot read the database` | The tables are missing. Run Part 1 steps 4–5. |
| `No public link` | The network blocks Cloudflare. Switch to the phone hotspot and run it again. |
| The link opens but shows an error page | Wait 30 seconds and reload; a new link takes a moment to come alive. |
| `node is not recognised` | Install Node.js (Part 1, step 2) and open a new window. |

The logs are in the `logs` folder: `api.log`, `api-errors.log`, `tunnel.log`.
