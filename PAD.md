# PAD setup

1. Attach to the approved DEV browser and open Manage Permission Groups, then an empty group editor.
2. Use Run JavaScript function on web page with page-discovery.js. For console use, paste the function then call ExecuteScript().
3. Inspect output locally; redact customer identifiers before sharing. The script reads control metadata and category options, not input values. Cross-origin frames are not traversed.
4. Export the reviewed worksheet to CSV with the example headers. Use semicolons between members (names may contain commas).
5. Run python planner.py input.csv queue.json. Exit 1 means invalid rows exist; never execute those.
6. Resolve each member uniquely in the tenant, check the group inventory and review the membership. Current release does not perform live writes.
7. Before implementing Save, obtain exact selectors for group name, category, member picker, selection confirmation, Update, membership count, Done, and independent readback. Validate in DEV with an unassigned test group.
8. Future execution must journal SAVE_INTENT before Save, reconcile unknown outcomes without retrying, and verify full group definition independently. No role assignment or replacement of existing groups.
