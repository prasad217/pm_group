# DEV diagnostics and remaining acceptance

## Confirmed read-only DEV diagnostics

The requester supplied these findings for the baseline implementation. They are DEV observations reported by the requester, not live executions by the offline test runner:

- Same-origin authenticated OData works and CSRF token retrieval succeeds.
- Required metadata entities, properties and function parameters match. `DGField('user')` is String and supports `eq`.
- Active User records return `status="t"`. Both `t` and `active` filters select active records in this tenant. Version 1.0.1 explicitly requests `status eq 't'` and requires returned `t`.
- UserAccount returns `userType="employee"` and `accountStatus="ACTIVE"`. Employee type comparison now trims and normalizes case; account status remains strict.
- Expanded-group readback returns an object; membership returns an array. Username and userId can differ.
- Two no-exclusion reference groups have exact agreement between criterion IDs and effective membership IDs. Both omit `dgExcludePools` when empty.

**Still pending:** a populated-exclusion positive control and all live creation tests. Neither exclusion interpretation nor live creation is marked DEV validated. Native Windows PAD import and Windows PowerShell 5.1 execution have not been established by the offline suite.

## Required exclusion positive control

Configure these values locally in Main's first PowerShell action; the repository defaults are blank:

| Setting | Meaning |
|---|---|
| `referenceGroupId` | A known dynamic Employee permission group with one User/eq include pool and no exclusions |
| `exclusionReferenceGroupId` | A different known dynamic Employee permission group with populated User/eq exclusions |
| `exclusionReferenceUserIds` | Array of the exact known excluded user IDs, stored as strings |

The positive control is a read of an existing group. This implementation does not create it. It must have one complete User/eq include pool and one complete User/eq exclude pool, with the known excluded IDs also in the include criteria. Preflight checks the returned group ID, `groupType=permission`, `staticGroup=false`, `userType=null`, populated exclusion data, exact expected excluded IDs, User field, eq operator, uniqueness, and complete well-formed nested collections. Deferred/paginated data and malformed wrappers fail. An independent membership read must equal the include IDs minus the excluded IDs.

Only after this succeeds in the current run may an absent `dgExcludePools` property represent empty exclusions for a Phase 1 definition. Explicit null, malformed, deferred, paginated or populated exclusion definitions are always rejected for Phase 1. Explicit empty arrays and complete `{results:[]}` wrappers remain valid. The populated positive-control group is the sole special validation case; it is never processed as a Phase 1 target.

Qualification is bound to the configured origin, control ID, expected excluded IDs and engine version. Every resume discards qualification and repeats preflight. Baseline checkpoints retain their schema, frozen IDs, intents, worker fencing and no-replay behavior; the two new control settings are read from local Main configuration on resume.

## Behavior while evidence is pending

Keep `mode='Plan'`, `devValidated=$false` and `exclusiveWriter=$false`.

Plan continues read-only metadata, field, reference membership, user resolution, inventory and identity diagnostics if the exclusion control is missing or fails. It records `NOT_VALIDATED` and the failure code in `execution.json` diagnostics. A reference omission is labelled `EXCLUSION_OMISSION_UNQUALIFIED`, never verified empty. New-group outcomes are `PLANNED_DIAGNOSTIC_ONLY`; they leave an actionable failure report and a nonzero final result. Existing omitted-exclusion definitions cannot be marked verified without qualification.

Execute halts in preflight if the control is missing or fails. No create/save intent is dispatched in that case. A passed runtime control does not set `devValidated`, does not mark the release DEV validated, and does not establish live creation success.

## Remaining acceptance cases

| Case | Required observation |
|---|---|
| Native PAD import | All five pages paste and bind on the installed Windows PAD build |
| Populated exclusion control | Known User/eq exclusions and exact excluded IDs are visible, complete, and corroborated by effective membership |
| Unqualified Plan | Read diagnostics run, omitted exclusions remain unqualified, zero writes |
| Unqualified Execute | Preflight halt before any create |
| Status/account variations | `t` returned for active Users; employee comparison is case normalized; inactive/non-employee records fail |
| Unique resolution | Ambiguous names or username/ID collisions fail; selected User.userId is stored even when username differs |
| Existing matching/conflicting groups | Independent verified skip or failure, with no replacement |
| First isolated live create | Review intent, confirm accepted payload without generated pool/filter IDs, Employee group kind, and OR membership |
| Independent post-save verification | Full persisted criteria and exact effective IDs match after INSERTED |
| Exclusion negatives | Populated, deferred, paginated, null and malformed Phase 1 exclusions fail before verification |
| Save timeout/403/throttle | Halt without automatic POST retry |
| Crash before dispatch/after server commit | Resume reconciles without another create; uncertain absence remains blocked |
| Worker/tenant protections | Origin guard, shared private reports root, worker fencing and old-request termination hold |
| Membership lag | Unconfirmed until later fresh reconciliation agrees |
| Disk/native-action failures | Inspect PAD error and last durable checkpoint; never bypass unresolved intents |
| Original workbook | Validate actual headers, layout, cell types and delimiters when available |

Keep groups unassigned during approved live creation testing. Pause other group writers and retain private run state. The flow never assigns permission roles or deletes groups. Do not commit tenant configuration, group IDs, employee identities, tokens, captures or run reports.
