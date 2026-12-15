import csv
import json
import sys
from pathlib import Path

def plan(rows):
    seen = set()
    result = []
    for index, row in enumerate(rows, 2):
        name = row.get("Group Name", "").strip()
        key = name.casefold()
        errors = []
        if not name or key in seen:
            errors.append("Missing or duplicate group name")
        seen.add(key)
        if row.get("User Type", "").strip().casefold() != "employee":
            errors.append("Only Employee supported")
        if row.get("Static or Dynamic", "").strip().casefold() != "dynamic":
            errors.append("Only Dynamic supported")
        if row.get("Locked", "").strip().casefold() != "no":
            errors.append("Only unlocked groups supported")
        if row.get("People Pool", "").strip().casefold() not in {"user", "username"}:
            errors.append("Unsupported category")
        if row.get("Exclude", "").strip():
            errors.append("Exclusions not supported")
        members = list(dict.fromkeys(x.strip() for x in row.get("Members", "").split(";") if x.strip()))
        if not members:
            errors.append("No members")
        result.append({"row":index,"groupName":name,"category":"User",
                       "memberQueries":members,"usage":row.get("Granted / Target",""),
                       "status":"INVALID" if errors else "NEEDS_RESOLUTION","errors":errors})
    # Reject every occurrence of duplicate group names, not merely later rows.
    from collections import Counter
    counts = Counter(x["groupName"].casefold() for x in result)
    for item in result:
        if counts[item["groupName"].casefold()] > 1:
            item["status"] = "INVALID"
            item["errors"].append("Duplicate group name in input")
    return result

def main():
    source, destination = map(Path, sys.argv[1:3])
    with source.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        required = {"Group Name","User Type","Static or Dynamic","Locked","People Pool","Members","Exclude"}
        if not required.issubset(reader.fieldnames or []):
            raise SystemExit("Missing required CSV columns")
        queue = plan(reader)
    with destination.open("x", encoding="utf-8") as f:
        json.dump(queue,f,indent=2)
    return 1 if any(x["status"]=="INVALID" for x in queue) else 0

if __name__ == "__main__":
    raise SystemExit(main())
