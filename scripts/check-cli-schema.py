"""Validate JSON objects (one per input line) against the versioned public contract."""
import json
from pathlib import Path
import sys
from jsonschema import Draft202012Validator

schema = json.loads((Path(__file__).resolve().parents[1] / "public/agent/radar-v1.schema.json").read_text())
Draft202012Validator.check_schema(schema)
validator = Draft202012Validator(schema)
required = {
    ("help", "ok"),
    ("context", "ok"),
    ("airdrops.list", "ok"),
    ("airdrops.show", "ok"),
    ("airdrops.show", "not_found"),
    ("browse", "ok"),
    ("browse", "browser_required"),
    ("browse", "blocked"),
    ("invalid", "usage"),
}
coverage = set()
detail_with_tasks = False
count = 0
for line in sys.stdin:
    response = json.loads(line)
    validator.validate(response)
    pair = (response["command"], response["status"])
    coverage.add(pair)
    if pair == ("airdrops.show", "ok") and response["data"]["card"]["tasks"]:
        detail_with_tasks = True
    count += 1
missing = required - coverage
if missing:
    raise ValueError(f"Missing CLI response coverage: {sorted(missing)}")
if not detail_with_tasks:
    raise ValueError("Expected a successful airdrops.show response with at least one task")
print(f"Validated {count} CLI response(s) and required command/status coverage")
