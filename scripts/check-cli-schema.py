"""Validate JSON objects (one per input line) against the versioned public contract."""
import json
from pathlib import Path
import sys
from jsonschema import Draft202012Validator

schema = json.loads((Path(__file__).resolve().parents[1] / "public/agent/radar-v1.schema.json").read_text())
Draft202012Validator.check_schema(schema)
validator = Draft202012Validator(schema)
count = 0
for line in sys.stdin:
    validator.validate(json.loads(line))
    count += 1
if count == 0:
    raise ValueError("Expected at least one JSON response")
print(f"Validated {count} CLI response(s)")
