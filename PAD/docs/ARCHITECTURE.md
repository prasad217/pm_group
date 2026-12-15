# Five-page architecture

| Page | Responsibility |
|---|---|
| Main | Local configuration, workbook boot, attach to existing Chrome, bounded control loop, final result |
| WorkbookReader | Read-only XLSX ZIP/XML reader, exact header mapping, row validation, checkpoint boot/recovery |
| Library | Install the embedded library once per build/page and deterministically plan the next request/outcome |
| PermissionGroupEngine | Guarded browser fetch, request-nonce deduplication, bounded asynchronous polling |
| ReportEngine | Flush create intent, checkpoint before dispatch, consume correlated receipts, report outcomes |

No additional PAD subflow, HTTP service, extension other than PAD's browser extension, Excel installation, Python or Node runtime is required for execution. All shared PAD variables remain in one flow. Script-to-script data uses UTF-8 JSON encoded as Base64; only Base64 variables interpolate into embedded scripts.

## State and failure boundaries

The checkpoint is authoritative for revision, queue cursor, pending request and read receipts. A per-run file guard serializes checkpoint operations. A tenant reservation identifies the run and worker; a resumed run rotates worker ownership and fences subsequent disk operations from the old worker. The lock is local to the configured reports root. It is not an SAP lock and cannot stop a user or another host using another reports root.

Create intents are separate flushed atomic files. Recovery reads them even when a crash occurred before the newer checkpoint was saved. Frozen expected IDs prevent a changed employee-name lookup from redefining the intended group after an uncertain create. A pending POST is never automatically replayed. Resume requires termination of the prior worker and its requests because a disk lease cannot revoke an HTTP request already sent to SAP.

A group with the same normalized name must have the same exact definition and membership to count as verified. No merge or replacement is attempted. A race with an uncoordinated external writer cannot be made atomic through a client-side name check; `exclusiveWriter` is a prerequisite, not a server guarantee. A fresh complete inventory immediately precedes each create, and a further check follows save.

Read receipts may be reused within one deterministic group evaluation. Independent post-save calls have distinct tags and never reuse pre-save responses. Recovery discards all read receipts, lookup caches and exclusion qualification. It rereads the configured populated-exclusion control before omitted exclusions can qualify as empty. Engine 1.0.1 preserves checkpoint schema 1.0.0 and all baseline save-intent safeguards. Preflight binds exclusion qualification to origin, known control ID, excluded IDs and engine version. A missing/failed control halts Execute. ReportEngine also checks the bound qualification before writing any create intent. Plan remains diagnostic-only when unqualified and does not verify omitted exclusion data. Expanded nested collections must be complete; deferred or paged nested criteria are rejected. Top-level inventory/user/member lists follow validated same-origin next links with cycle and page limits.

The workbook remains read-only. Granted/Target is reported as intent and never assigns groups to permission roles. Locked groups, static groups, external users, non-User filters and exclusions are outside Phase 1.

## Speed

The XLSX is parsed once. Member resolutions are cached across groups, while each group's final ID-specific identity checks remain fresh. Browser libraries initialize once per build in page memory. Polling uses 200 ms rather than a fixed long wait. Completed browser request slots are reclaimed. GET calls alone may retry twice on 429/502/503/504 with bounded delay; POST calls never retry. Checkpoints and journals remain durable per request, while CSV/HTML snapshots regenerate on state changes and outcomes rather than on every poll or receipt.

Full inventories preserve normalized collision checking and cost more on large tenants. The implementation deliberately avoids undocumented name-filter behavior and batch writes. Full frame packets favor auditability for Phase 1; measure actual PAD packet size, checkpoint cost, throttling and tenant inventory size before a large rollout. No production throughput or live SAP timing is claimed. The integration test exercises all three synthetic rows through real PowerShell persistence and a synthetic OData responder.
