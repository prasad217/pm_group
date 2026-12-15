# Workbook-driven SuccessFactors Permission Groups

Five native Power Automate Desktop clipboard pages, with JavaScript and Windows PowerShell embedded. Phase 1 creates dynamic Employee permission groups containing explicit individual users. `Username` in the workbook maps to the SuccessFactors **User** category (`DGField` key `user`), then member values resolve to unique `User.userId` strings.

**Status:** implemented and offline-tested. Windows PAD paste/import and live SAP DEV acceptance remain outstanding. The original workbook is unavailable; the supplied synthetic workbook uses the eight columns specified by the requester. This is a conditional OData implementation: an authenticated UI Chrome session alone does not establish authenticated API access.

## Install

1. On Windows, open PAD and create exactly these subflows: `Main`, `WorkbookReader`, `Library`, `PermissionGroupEngine`, `ReportEngine`. Paste the matching `.txt` file into each page. The pages contain action text, not Markdown code fences. They use action names and escaping taken from the existing SmartRecruiters automation. Confirm successful import on the installed PAD version.
2. In **Main's first PowerShell action**, configure `workbookPath`, `sheetName`, exact HTTPS `expectedOrigin`, and `referenceGroupId`. A blank workbook path opens a local XLSX picker. No workbook path or tenant identifier is supplied by this repository. The reference ID must identify a readable dynamic Employee permission group in the same DEV tenant, enabling both readback APIs to be exercised before a create.
3. Keep `mode='Plan'`, `devValidated=$false`, and `exclusiveWriter=$false` for initial validation. Set `reportsRoot` to a private local Windows directory, outside any repository or synced public folder. All operators targeting the same tenant must use the **same** reports root.
4. Sign in to the intended DEV SuccessFactors tenant in Chrome, using the same Windows account as PAD. Leave exactly one matching tenant tab open. Install/enable the Power Automate browser extension. The flow attaches to the existing tab; it does not launch Chrome, navigate away, export cookies, or log in.
5. Run Plan. Inspect `execution.csv`, `failures.csv`, `execution.json`, `execution.html`, and the local checkpoint. Synthetic people must exist as approved DEV test accounts for the supplied examples to resolve. Example IDs and names are deliberately fictional.
6. Complete [DEV acceptance](docs/DEV_ACCEPTANCE.md). For execution, set `mode='Execute'`, `devValidated=$true`, `exclusiveWriter=$true` locally. These flags record an operational prerequisite; they do not perform that validation or enforce an SAP server lock. Writes require a single authorized writer, with human/API creation paused for the batch.

## Workbook contract

Use sheet `Permission Groups`, or configure another exact sheet name. Put the header on the first nonempty row. Header order may vary; spelling must match:

| Column | Phase 1 value |
|---|---|
| Group Name | Nonempty unique text; maximum 100 characters, an implementation limit |
| Granted / Target | Granted, Target, or Granted / Target; reported as purpose, without role assignment |
| User Type | Employee |
| Static or Dynamic | Dynamic |
| Locked | No |
| Choose Group Members — People Pool | Username or User |
| Member Values | Semicolon or newline separated names, IDs or usernames |
| Exclude these people from the group | Blank |

Plain member tokens match exact `defaultFullName`, `username`, or `userId`. Every match must resolve to one distinct ID. Use `name:`, `username:`, or `id:` to restrict the lookup. Commas remain part of names. An exact name shared by two users is an error. Phase 1 accepts active employees only, verifies `UserAccount` type/status, and allows at most 500 tokens per group. Store identifiers as text to preserve leading zeros.

Hidden rows become invalid outcomes. Hidden sheets, formulas, merged cells, missing/duplicate headers, numeric input cells and oversized archives are rejected. Every occurrence of a duplicate group name is rejected. No macros or workbook instructions execute. The workbook is opened read-only and never rewritten.

## Execution and recovery

The flow resolves users, inventories all visible groups with pagination, and checks active Employee identities again before saving. A normalized case-insensitive name collision is either independently verified and skipped or reported as a conflict. Existing groups are never updated or deleted.

Each create has a durable, flushed `*.intent.json` **before** network dispatch. HTTP success is insufficient: the engine checks the upsert item status, reads the expanded saved definition by returned ID, compares exact user criteria, reads effective membership independently, and checks the name inventory again. An unexpected or uncertain write outcome halts the batch and retains its tenant reservation.

To resume, terminate the previous PAD worker and ensure all its browser requests have completed or been cancelled. Set `resumeCheckpoint` in Main to that run's local `checkpoint.json` and set `priorWorkerStopped=$true`. Keep the same workbook, origin, sheet and mode. Resume rotates worker ownership, rereads API preflight, restores frozen IDs from durable intents, and reconciles without issuing another create for an existing intent. If the group remains absent, the flow halts for investigation. Do not delete intent files or restart as a fresh run to bypass an uncertain outcome.

Reports retain previous failure attempts even after reconciliation. `COMPLETE` means the queue was processed; Main exits with failure if any failure outcome remains. Native PAD action failures stop the flow and leave its last checkpoint/reservation; inspect PAD's error details before recovery. Local disk failures may prevent report generation.

## Evidence and development

- [API and HAR findings](docs/API_AND_HAR.md)
- [Architecture and performance](docs/ARCHITECTURE.md)
- [DEV acceptance and blockers](docs/DEV_ACCEPTANCE.md)
- [Offline test evidence](results/offline-tests.json)

Only the five clipboard pages and synthetic XLSX are needed on the PAD machine. `src/`, `build.py`, and `tests/` make the delivery auditable and reproducible; Python and Node are development dependencies only. Rebuild with `python3 PAD/build.py`. See [testing](docs/TESTING.md) for checks. Never commit local settings, workbooks containing people, captures, checkpoints, journals or reports from a real tenant.
