"""Embed sample outputs into queries/provenance_queries.sql.

Usage:  python scripts/embed_query_outputs.py queries/provenance_queries.sql queries/provenance_queries_output.txt

The output file is a SQL*Plus spool of the queries file. Every query in the
SQL file is announced by a line  PROMPT ===== Qn ... ; the matching block of
the spool (from "===== Qn" to the next "=====") is inserted as a comment
right after that query's terminating semicolon. Earlier embedded blocks
(between "/* SAMPLE OUTPUT" and "*/") are removed first, so the script can
be re-run after every reinstall.
"""
import re
import sys

sql_path, out_path = sys.argv[1], sys.argv[2]
sql = open(sql_path, encoding="utf-8").read()
out = open(out_path, encoding="utf-8", errors="replace").read()

# 1. drop previously embedded outputs
sql = re.sub(r"\n/\* SAMPLE OUTPUT.*?\*/\n", "\n", sql, flags=re.S)

# 2. split the spool into blocks keyed by query id (Q1, Q1b, ...)
blocks = {}
current = None
for line in out.splitlines():
    m = re.match(r"===== (Q\w+)", line)
    if m:
        current = m.group(1)
        blocks[current] = []
        continue
    if current and line.strip():
        blocks[current].append(line.rstrip())

# 3. insert each block after the statement that follows its PROMPT line
lines = sql.splitlines()
result = []
pending = None
for line in lines:
    result.append(line)
    m = re.match(r"PROMPT ===== (Q\w+)", line)
    if m:
        pending = m.group(1)
        continue
    if pending and line.rstrip().endswith(";") and not line.lstrip().upper().startswith(("COLUMN", "DEFINE", "SET")):
        body = "\n".join("   " + l for l in blocks.get(pending, ["(no output captured)"]))
        result.append(f"/* SAMPLE OUTPUT ({pending}):\n{body}\n*/")
        pending = None

open(sql_path, "w", encoding="utf-8").write("\n".join(result) + "\n")
print(f"Embedded {len(blocks)} output blocks into {sql_path}")
