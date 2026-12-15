# Offline verification

Use Node 20+ with Playwright available, a local Chrome binary, Python 3 and PowerShell. These are development dependencies, not prerequisites for the PAD runtime. The spreadsheet builder additionally uses `@oai/artifact-tool` supplied by the desktop artifact runtime.

From the repository root, run:

```bash
export NODE=/absolute/path/to/node
export PWSH=/absolute/path/to/pwsh
export CHROME_PATH=/absolute/path/to/chrome
# Optional local SmartRecruiters reference directory for exact action-name comparison:
export SR_REFERENCE=/absolute/path/to/SmartRecruiters/pad
python3 PAD/tests/run_all.py
```

The browser suite launches an isolated headless profile and intercepts all page network requests. It supplies synthetic metadata and mock fetch responses. It never attaches to the user's signed-in profile or contacts SAP. Configure Playwright's dependency path locally if it is not available through Node module resolution. Do not commit dependency directories.

The runner rebuilds the five pages from source and records a sanitized summary in `results/offline-tests.json`. It checks:

- DEV-shaped synthetic regression fixtures (`t`, lowercase employee, distinct username/ID, object definition, array membership, omitted empty exclusions), fail-closed populated-exclusion controls, diagnostic-only Plan behavior, strict Phase 1 exclusion rejection, name/ID resolution, ambiguity, active Employee validation, group conflicts, create-only behavior, independent criteria/membership readback, pagination, upsert item errors, transport failures and reconciliation.
- Real Chrome DOMParser metadata validation, URL/origin restrictions, nonce reuse, polling deduplication, sanitized errors, write guards and no POST retries.
- Production PowerShell boot, workbook parsing, locking, revisions, receipt correlation, flushed intents, crash-before-checkpoint recovery, worker fencing and reports.
- Mutated XLSX copies: both duplicate occurrences, Unicode-equivalent names, invalid Phase 1 fields, numeric IDs, delimiters, formulas, hidden rows/sheets, merged cells, headers, absent XML and expanded archive bounds.
- End-to-end production JS plus PowerShell through the actual three-row synthetic workbook, first Plan then Execute against a synthetic responder. It checks zero Plan writes, one create per group, durable intent before dispatch, complete reports, and an empty failure report on successful synthetic outcomes.
- The exact embedded scripts decoded from PAD literals: JS syntax and PowerShell AST parsing, source equivalence, interpolation allowlist, balanced control blocks, exactly five subflows and valid cross-page calls. When SR_REFERENCE is provided, all action identifiers must exist in that local reference.

The generated sample workbook was visually rendered and its saved fonts, print settings, headers and absence of formulas checked. It contains synthetic values only. Its dropdowns assist editing but the runtime reader validates the actual cell content independently.

The populated-exclusion fixture is a constructed test case. Actual populated-exclusion DEV evidence is still pending; passing it offline does not validate that capability in DEV. Passing these checks establishes offline behavior under the tested runtimes. It does not establish Windows PowerShell 5.1 execution, native PAD import, complete SAP permissions, per-run authentication/metadata, live payload acceptance, original workbook layout or production speed. See [DEV acceptance](DEV_ACCEPTANCE.md).
