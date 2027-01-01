#!/usr/bin/env bash
# Run personally at a terminal, never via a secret-bearing chat or CI.
set +x
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
export GH_PROMPT_DISABLED=1 GH_HOST=github.com
readonly repo="katsugtgz/web3-data-dashboard" env_name="radar-ai" secret="RADAR_CF_AI_TOKEN"
secret_value=''
trap 'unset secret_value' EXIT
command -v gh >/dev/null || { echo 'GitHub CLI is required.' >&2; exit 1; }
[[ -t 0 && -t 1 ]] || { echo 'Run directly in an interactive terminal.' >&2; exit 1; }
[[ "$(gh api user --jq .login)" == katsugtgz ]] || { echo 'Wrong GitHub account; stopped.' >&2; exit 1; }
[[ "$(gh api "repos/$repo" --jq '.permissions.admin')" == true ]] || { echo 'Repository admin permission required.' >&2; exit 1; }
[[ "$(gh api "repos/$repo" --jq .default_branch)" == master ]] || { echo 'Unexpected default branch; stopped.' >&2; exit 1; }

# Reuse the existing deployment account ID only, never the deployment token.
repo_secret_names="$(gh secret list --repo "$repo" --json name --jq '.[]|.name')"
grep -Fxq CLOUDFLARE_ACCOUNT_ID <<< "$repo_secret_names" ||
  { echo 'Missing CLOUDFLARE_ACCOUNT_ID secret; stopped. Do not paste the deployment key.' >&2; exit 1; }
# GitHub resolves a missing environment secret/variable from repository scope.
# Prevent silent fallback to a broadly scoped token or enable flag.
if grep -Fxq "$secret" <<< "$repo_secret_names"; then
  echo 'A repository-scope AI token exists; stopped. Keep it environment-only.' >&2; exit 1
fi
repo_var_names="$(gh variable list --repo "$repo" --json name --jq '.[]|.name')"
if grep -Eq '^(RADAR_WORKERS_FREE_VERIFIED|RADAR_AI_SHADOW_ENABLED)$' <<< "$repo_var_names"; then
  echo 'Repository-scope AI enable flags exist; stopped. Keep them environment-only.' >&2; exit 1
fi

echo 'Cloudflare: create a NEW token using only Workers AI Read + Edit, restricted to the account used by Radar.'
echo 'https://dash.cloudflare.com/profile/api-tokens'
echo 'Verify that account is Workers Free (no Paid plan/AI Gateway credits). Existing free allowance is shared.'
read -r -p 'Type FREE to confirm the plan and authorize scheduled free-only AI: ' plan
[[ "$plan" == FREE ]] || { echo 'Cancelled: no changes made.'; exit 1; }

# Never relax an existing Environment. For a new one, install restrictive policy before saving secrets.
envs="$(gh api --paginate "repos/$repo/environments" --jq '.environments[].name')"
if ! grep -Fxq "$env_name" <<< "$envs"; then
  printf '%s' '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
    gh api --method PUT "repos/$repo/environments/$env_name" --input - >/dev/null
  gh api --method POST "repos/$repo/environments/$env_name/deployment-branch-policies" -f name=master -f type=branch >/dev/null
fi
[[ "$(gh api "repos/$repo/environments/$env_name" --jq '
  .deployment_branch_policy.custom_branch_policies == true and
  .deployment_branch_policy.protected_branches == false')" == true ]] ||
  { echo 'Environment restriction is not exactly custom branch-only; stopped.' >&2; exit 1; }
policies="$(gh api --paginate "repos/$repo/environments/$env_name/deployment-branch-policies" --jq '.branch_policies[] | [.name,.type] | @tsv')"
[[ "$policies" == $'master\tbranch' ]] || { echo 'Environment allows additional or unexpected branches/tags; stopped.' >&2; exit 1; }

if gh secret list --repo "$repo" --env "$env_name" --json name --jq '.[] | .name' | grep -Fxq "$secret"; then
  read -r -p 'A token already exists. Type ROTATE to replace it: ' rotate
  [[ "$rotate" == ROTATE ]] || { echo 'Existing token untouched.'; exit 1; }
fi
# Never put secret in command argument, export, file, or output.
read -r -s -p 'Paste NEW Cloudflare Workers AI API token, then press Enter: ' secret_value
printf '\n'
[[ -n "$secret_value" && ! "$secret_value" =~ [[:space:]] ]] || { echo 'Empty or invalid whitespace in token; stopped.' >&2; exit 1; }
printf '%s' "$secret_value" | gh secret set "$secret" --repo "$repo" --env "$env_name"
unset secret_value
gh variable set RADAR_WORKERS_FREE_VERIFIED --repo "$repo" --env "$env_name" --body yes
gh variable set RADAR_AI_SHADOW_ENABLED --repo "$repo" --env "$env_name" --body yes
# No validation inference. Setting the secret is not a successful provider call.
gh secret list --repo "$repo" --env "$env_name" --json name --jq '.[]|.name' | grep -Fxq "$secret"
echo "Saved token in $repo -> Environment $env_name (master only)."
echo 'No AI call or deploy made by this script. AI starts only after the reviewed workflow is merged.'
echo 'If the Cloudflare account is ever upgraded to Paid, disable RADAR_WORKERS_FREE_VERIFIED before the change.'
