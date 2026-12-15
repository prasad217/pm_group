# API decision and capture findings

Research checked 15 December 2026. Treat this as implementation evidence, not tenant qualification.

## Public APIs

| Route | Decision |
|---|---|
| OData V2 DynamicGroup + `upsert` | SAP documents creation with a full definition and no group ID. The engine supplies `groupType=permission`, one include pool, `user` equality expressions, and no exclusions. It never supplies an existing group ID. |
| `DGField('user')` | Queried in DEV preflight. The implementation requires a String field and the `eq` operator. It does not substitute `std_username`, which has different semantics. |
| User + UserAccount | Exact-name/username/ID resolution, then active Employee validation. Required permissions and visible target population must be complete for the input. |
| `getExpandedDynamicGroupById` | Independently rereads criteria; validates group kind, name, user IDs, operators and absence of exclusions or additional filters. |
| `getUsersByDynamicGroup` | Independently compares effective IDs with `activeOnly=false`, consuming pagination. |
| Workforce SCIM REST Groups | Not used: SAP documents search and existing static-group membership operations, not group creation/deletion. |
| DynamicGroupDefinition | A reporting alternative, not a create endpoint. It needs the dynamic definition reporting feature; this implementation uses the documented expanded-group function instead. |

SAP describes Employee groups created through DynamicGroup as `userType=null`. The implementation omits userType in writes and requires null on readback. API writes do not validate supplied users, which is why both pre-save identity checks and post-save effective membership checks are required. See [DynamicGroup](https://help.sap.com/docs/successfactors-platform/sap-successfactors-api-reference-guide-odata-v2/dynamicgroup), [DGField](https://help.sap.com/docs/successfactors-platform/sap-successfactors-api-reference-guide-odata-v2/dgfield), [UserAccount](https://help.sap.com/docs/successfactors-platform/sap-successfactors-api-reference-guide-odata-v2/useraccount), and [Workforce SCIM overview](https://help.sap.com/docs/successfactors-platform/managing-user-information/overview-of-sap-successfactors-workforce-system-for-cross-domain-identity-management-api).

Schemas are checked against live `$metadata` before use. Fixtures represent documented response patterns; no tenant metadata was supplied. A mismatch is a DEV blocker, not permission to invent a replacement schema.

## Session authentication boundary

All runtime fetches are same-origin `/odata/v2/` calls in the attached authenticated Chrome tab, with `credentials=same-origin`, redirect rejection, and an exact origin guard. A CSRF token returned by metadata preflight is retained only in browser memory. The flow never copies UI cookies or replays HAR credentials.

SAP's API session-reuse documentation concerns authenticated API sessions. It does not prove that this tenant's UI session can call OData on its UI host. If preflight returns a login document, authentication/permission error, invalid metadata, or unavailable route, execution stops. Cross-origin API-server calls and OAuth acquisition are intentionally unimplemented because their configuration/authentication was not supplied. If DEV lacks a supported same-origin route, an independently approved API authentication integration or recorded UI implementation is still required. See [SAP API authentication and session reuse](https://help.sap.com/doc/a7c08a422cc14e1eaaffee83610a981d/2611/en-US/SF_HCM_OData_API_DEV.pdf) and [logon errors](https://help.sap.com/docs/successfactors-platform/sap-successfactors-api-reference-guide-odata-v2/logon-errors-lgn).

## HAR inspection

The two locally supplied captures contained 7 and 9 entries respectively. Both showed these private DWR calls:

- `dGUpdateControllerProxy.getMemberCountByFilters`
- `dGUpdateControllerProxy.addGroupData`
- `dgListControllerProxy.retrieveStickyGroups`

The request structures used included/excluded groups, a User field with internal key `user`, and `eq` expressions. The observed sequence was count, save, list refresh. The captures did not contain user-search calls, expanded definition readback, public OData metadata, complete page DOM/selectors, or exported runtime proxy JavaScript. A DWR callback or list refresh alone does not establish persisted criterion equality.

No DWR payload is shipped or replayed. The captures contain session context and client values; neither original content nor request/response examples have been copied into this public repository. Browser session, company, group, employee and token values were excluded from findings.

## PAD evidence

Action-text identifiers, literal escaping, Base64 transport, synchronous JavaScript polling and PowerShell wrappers follow the locally available SmartRecruiters `SR_Universal_Configuration_Automation/pad` reference. The offline validator compares the action identifiers with that reference and decodes/parses the scripts actually embedded in the pages. That check does not establish compatibility with an installed PAD build.

Microsoft documents [attaching to existing browsers](https://learn.microsoft.com/en-us/power-automate/desktop-flows/automation-web) and [JavaScript browser actions](https://learn.microsoft.com/en-us/power-automate/desktop-flows/actions-reference/webautomation). Confirm the installed extension's execution context and page-script behavior in DEV. No tenant CSS selector has been fabricated.
