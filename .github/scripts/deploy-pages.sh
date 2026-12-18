#!/usr/bin/env bash
# Deploys this run's github-pages artifact under a build version unique to the run.
# actions/deploy-pages always sends the commit SHA as the version. Pages takes the version as the
# deployment's identity, so after the first refresh of a commit, later refreshes of the same commit
# "Reported success" while the old copy stayed live (December 17-18, 2026: about 12 hours stale).
# Usage: deploy-pages.sh [attempt]   needs GITHUB_TOKEN with pages: write and actions: read, id-token: write
set -euo pipefail
api="${GITHUB_API_URL:-https://api.github.com}/repos/${GITHUB_REPOSITORY}"
auth=(-H "Authorization: Bearer ${GITHUB_TOKEN}" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28")
out=$(mktemp)
# call STEP curl-args...: prints the response body; on an HTTP error names the step, the status and
# GitHub's message (API error bodies carry no secrets) and stops.
call() {
  local step=$1; shift
  local code
  code=$(curl -sS -o "$out" -w '%{http_code}' "$@") || { echo "::error::${step}: request failed" >&2; exit 1; }
  if [ "${code:0:1}" != 2 ]; then
    echo "::error::${step}: HTTP ${code} $(jq -c '{message, documentation_url}' "$out" 2>/dev/null || head -c 300 "$out")"  >&2
    exit 1
  fi
  cat "$out"
}
artifact=$(call "Find this run's Pages artifact" "${auth[@]}" "${api}/actions/runs/${GITHUB_RUN_ID}/artifacts?name=github-pages&per_page=10" | jq -r '.artifacts[0].id // empty')
[ -n "$artifact" ] || { echo "::error::No github-pages artifact in run ${GITHUB_RUN_ID}"; exit 1; }
oidc=$(call "Get an OIDC token" -H "Authorization: Bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}" "${ACTIONS_ID_TOKEN_REQUEST_URL}" | jq -r '.value // empty')
[ -n "$oidc" ] || { echo "::error::No OIDC token (the job needs id-token: write)"; exit 1; }
version="${GITHUB_SHA}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT:-1}-${1:-1}"
echo "Artifact ${artifact}, build version ${version}"
body=$(jq -n --argjson a "$artifact" --arg v "$version" --arg t "$oidc" '{artifact_id: $a, pages_build_version: $v, oidc_token: $t}')
id=$(call "Create the Pages deployment" -X POST "${auth[@]}" "${api}/pages/deployments" -d "$body" | jq -r '.id // empty')
[ -n "$id" ] || { echo "::error::Pages did not create a deployment"; exit 1; }
echo "Created deployment ${id} (artifact ${artifact})"
[ -n "${GITHUB_OUTPUT:-}" ] && echo "page_url=${SITE:-}" >> "$GITHUB_OUTPUT"
st=unknown
for i in $(seq 1 120); do
  st=$(curl -sS "${auth[@]}" "${api}/pages/deployments/${id}" | jq -r '.status // "unknown"' 2>/dev/null || echo unknown)
  case "$st" in
    succeed) echo "Deployed after $(( i * 5 ))s"; exit 0 ;;
    deployment_failed|deployment_content_failed|deployment_cancelled|deployment_perms_error|deployment_attempt_error|deployment_lost)
      echo "::error::Pages deployment ${st}"; exit 1 ;;
  esac
  sleep 5
done
echo "::error::Pages deployment still ${st} after 10 minutes"
exit 1
