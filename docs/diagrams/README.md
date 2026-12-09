# Diagrams

| File | What | How it is made |
|---|---|---|
| `er_diagram.md` | all 26 tables, columns, PK/FK, every foreign key | generated from the live database: `scripts/generate_diagrams.sql` |
| `state_diagrams.md` | donation, bag and request state machines, with the role allowed on each arrow | generated from `STATUS_TRANSITIONS` by the same script |
| `cascade_flows.md` | which action triggers which cascade | written by hand |

Regenerate after any schema or rule change (from the project folder):

```powershell
sqlplus bloodbank@localhost:1521/freepdb1 @scripts/generate_diagrams.sql
```

All diagrams are Mermaid. They render in VS Code (extension "Markdown Preview
Mermaid Support"), on GitHub, or at https://mermaid.live, which can export
PNG/SVG for the report.

Still to draw for the report: the architecture picture (React -> Express API ->
Oracle packages -> tables -> triggers -> audit) once the web app exists.
