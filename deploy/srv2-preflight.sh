#!/usr/bin/env bash
set -euo pipefail

state=misconfigured
case "${SRV2_DEPLOY_ENABLED:-}" in
  false) state=disabled ;;
  ""|true)
    if [[ -n "${SRV2_HOST:-}" && -n "${SRV2_USER:-}" && -n "${SRV2_SSH_KEY:-}" && -n "${SRV2_KNOWN_HOSTS:-}" ]]; then
      state=configured
    elif [[ -z "${SRV2_DEPLOY_ENABLED:-}${SRV2_HOST:-}${SRV2_USER:-}${SRV2_SSH_KEY:-}${SRV2_KNOWN_HOSTS:-}" ]]; then
      state=disabled
    fi
    ;;
  *)
    echo '::error::SRV2_DEPLOY_ENABLED must be true or false when set.'
    ;;
esac

printf 'state=%s\n' "$state" >> "$GITHUB_OUTPUT"
case "$state" in
  disabled)
    echo 'srv2 deployment disabled. SSH step skipped.' >> "$GITHUB_STEP_SUMMARY"
    ;;
  configured)
    echo 'srv2 deployment configured. Awaiting SSH result.' >> "$GITHUB_STEP_SUMMARY"
    ;;
  misconfigured)
    echo 'srv2 deployment misconfigured. SSH step skipped.' >> "$GITHUB_STEP_SUMMARY"
    echo '::error::Expected srv2 deployment requires SRV2_HOST, SRV2_USER, SRV2_SSH_KEY and SRV2_KNOWN_HOSTS.'
    exit 1
    ;;
esac
