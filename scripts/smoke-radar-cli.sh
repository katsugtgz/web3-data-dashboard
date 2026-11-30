#!/usr/bin/env bash
# A compiled native binary must run even if bun/node cannot be found in PATH.
set -euo pipefail
bin="$1"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
/usr/bin/env -i PATH=/nonexistent "$bin" context --json >"$tmp/context" 2>"$tmp/log"
test ! -s "$tmp/log"
test "$(wc -l < "$tmp/context" | tr -d ' ')" = 1
jq -e '.schema_version == 1 and .command == "context" and .status == "ok" and (.data.discovery.dashboard | endswith("/web3-data-dashboard/#drops")) and (.data.discovery | has("live") or has("snapshot") | not)' "$tmp/context" >/dev/null
set +e
/usr/bin/env -i PATH=/nonexistent "$bin" browse https://127.0.0.1 --json >"$tmp/blocked" 2>"$tmp/log"
code=$?
set -e
test "$code" = 3
test -s "$tmp/log"
jq -e '.status == "blocked" and .schema_version == 1' "$tmp/blocked" >/dev/null
echo "Native context + network guard smoke passed: $(uname -sm); PATH=/nonexistent"
