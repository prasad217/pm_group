# Remaining blockers and DEV acceptance

No live SAP session or Windows PAD runtime was exercised during development. These are required acceptance steps, not completed results.

## Blocking prerequisites

1. **PAD import/runtime:** paste the five native pages into the target Windows PAD build. Confirm all actions bind, the first Main action can be edited, shared variables resolve, and PowerShell/JavaScript return values are delivered unchanged. Offline action-name and parser checks cannot substitute for native import.
2. **Authenticated API route:** prove the exact DEV UI origin supports same-origin OData using the existing Chrome session, without copying session secrets. A 401/403/404, HTML login, CSP/extension restriction, or unavailable route blocks execution. The HAR files provide no proof of API session access. If unavailable, an approved API authentication bridge or separately evidenced UI workflow remains necessary.
3. **Metadata and permissions:** validate the actual User, UserAccount, DynamicGroup and DGField schema, full read population, group functions and upsert permissions. Verify `DGField('user')` exists and maps to UI User. Require `eq` and confirm its `fieldValue` accepts User.userId, including an account whose username differs from its ID. Do not silently use the documented `std_username` example for this User-category task.
4. **Payload/readback qualification:** create an isolated, unassigned test group in DEV after reviewing the exact intent. Confirm omission of server-generated people-pool/filter IDs is accepted, an omitted userType creates Employee, one equality expression per ID is OR membership, empty exclude pools persist correctly, returned groupID casing/type matches metadata, and the membership function's response/pagination matches the adapter. Any difference requires a reviewed source change and relevant offline rerun, not a guessed schema patch in production.
5. **Reference group:** supply a known readable dynamic Employee group ID to exercise definition and membership APIs before the first create. The flow cannot infer a safe reference ID from the provided captures.
6. **Single writer and private state:** use one shared local reports root for that tenant's operators. Stop other group writers for the batch. Restrict its filesystem ACL to authorized operators. Keep run state for recovery; do not put it in this public repository.

## Acceptance cases

| Case | Required observation |
|---|---|
| Plan with synthetic accounts | Unique IDs, active Employee validation, zero writes |
| Two/multiple members | Correct User criterion and exact independent effective ID set |
| Duplicate display names | Group fails before save; explicit ID/username restriction resolves ambiguity |
| Username differs from ID | User category stores the unique user ID and readback agrees |
| Existing identical name and criteria | Verified skip; no save call |
| Existing conflicting/static/external group | Failure with no replacement |
| Repeated aliases/leading-zero ID | Deduplicated membership; ID remains text |
| Save success | Upsert INSERTED plus independent full criteria and membership readback |
| Timeout/403/throttle after intent | Halt; no automatic create retry |
| Terminate after intent before dispatch | Resume investigates without create, even if no group exists |
| Terminate after server commit before receipt | Resume reconciles the group without another create |
| Concurrent old worker | Disk ownership fenced; previous requests terminated before resume |
| Asynchronous membership lag | Remains unconfirmed until a later fresh reconciliation agrees |
| Wrong tab/logout/navigation | Origin/authentication guard stops processing and preserves checkpoint |
| Workbook changes | Resume rejects a different workbook hash |
| Partial invalid workbook | Invalid rows reported; valid rows can finish; final exit indicates failures |
| Disk denied/full/native browser error | Inspect PAD's native error and last durable checkpoint; do not bypass unresolved intents |

## Original workbook

The requester confirmed it is unavailable locally and authorized a synthetic workbook with the specified eight columns. Test the original workbook once it arrives: actual sheet name, first header row, heading punctuation, hidden/merged layout, numeric/text IDs, formulas and member delimiter conventions. The strict reader rejects unsupported representations instead of interpreting a screenshot as reliable workbook data. No original-workbook compatibility claim has been made.

## Release decision

Keep Plan mode until these prerequisites pass. `devValidated` and `exclusiveWriter` are operator-set local values recording completed validation and coordination. They are not automatic approvals. Keep groups unassigned during DEV testing and inspect the UI independently. This implementation does not assign permission roles or delete test groups.
