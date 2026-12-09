"""Build the single-file submission scripts from the project's SQL files.

Usage (from the project folder):  python scripts/build_deliverables.py

The faculty asks for ONE commented setup script. We develop in small files
(database/...) and this joins them, in exactly the order install.sql runs
them, into:

  deliverables/BloodBank_Create_Accounts.sql  run once as SYSDBA/SYSTEM
  deliverables/BloodBank_Setup.sql            schema + triggers + procedures + sample data
  deliverables/BloodBank_Provenance_Queries.sql  queries with sample outputs
"""
import re
import shutil
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "database"
OUT = ROOT / "deliverables"
OUT.mkdir(exist_ok=True)

install = (DB / "install.sql").read_text(encoding="utf-8")
parts = re.findall(r"^@@(\S+)", install, flags=re.M)

header = f"""/* ======================================================================
   Blood Bank Provenance System - CSE464 Advanced Database Systems
   BloodBank_Setup.sql  (generated {date.today().isoformat()} by scripts/build_deliverables.py)

   Running this ONE script makes the database ready: it creates all tables,
   loads reference data, creates the provenance engine, every trigger and
   procedure, loads the sample data, and finally verifies the result.

   1. Once, as an administrator:  sqlplus / as sysdba @BloodBank_Create_Accounts.sql
   2. Then, as the schema owner:  sqlplus bloodbank@localhost:1521/freepdb1 @BloodBank_Setup.sql

   Contents (in run order):
{chr(10).join('     - ' + p for p in parts)}
   ====================================================================== */

SET ECHO OFF
SET FEEDBACK ON
SET SERVEROUTPUT ON SIZE UNLIMITED
SET DEFINE OFF
SET LINESIZE 200
SET PAGESIZE 100
WHENEVER SQLERROR EXIT FAILURE ROLLBACK
"""

body = []
for rel in parts:
    path = (DB / rel).resolve()
    text = path.read_text(encoding="utf-8")
    body.append(f"\n\n-- #####################################################################\n"
                f"-- ##  {path.relative_to(ROOT).as_posix()}\n"
                f"-- #####################################################################\n\n{text.strip()}\n")

(OUT / "BloodBank_Setup.sql").write_text(header + "".join(body) + "\nEXIT\n", encoding="utf-8")
# the users script runs 01_create_staff_role_accounts.sql: put it inline, so it is one file
users = (DB / "setup" / "00_create_database_accounts.sql").read_text(encoding="utf-8")
roles = (DB / "setup" / "01_create_staff_role_accounts.sql").read_text(encoding="utf-8").strip()
roles = re.sub(r"^PROMPT Role accounts ready.*$", "", roles, flags=re.M)
users = users.replace("@@01_create_staff_role_accounts.sql", roles)
(OUT / "BloodBank_Create_Accounts.sql").write_text(users, encoding="utf-8")
shutil.copyfile(ROOT / "queries" / "provenance_queries.sql", OUT / "BloodBank_Provenance_Queries.sql")

for f in sorted(OUT.glob("*.sql")):
    print(f"{f.relative_to(ROOT)}  ({sum(1 for _ in f.open(encoding='utf-8'))} lines)")
