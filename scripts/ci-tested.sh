#!/usr/bin/env bash
# The app's suite runs once per tree (ci.yml, ADR 0051). Both sides of that record live here:
#
#   scripts/ci-tested.sh record <head-sha>   a pull request's green run: post the commit status `ci/tested-tree` on the
#                                            PR's head, the tree it tested (the checkout: the PR merged into its base)
#                                            as the description
#   scripts/ci-tested.sh check <sha>         before a deploy: writes hit=true to $GITHUB_OUTPUT when <sha>'s tree is
#                                            one such tree, else hit=false
#
# env: GH_TOKEN, GITHUB_REPOSITORY (and GITHUB_SERVER_URL, GITHUB_RUN_ID for the status's link).
# check looks at the commit's parents (a merge commit's second parent is the PR's head) and the pull requests GitHub
# links to it (a squash merge). Anything unsure (no such status, a different tree, an API error) is a miss, and the
# suite runs.
set -uo pipefail

CONTEXT="ci/tested-tree"
mode="${1:?usage: ci-tested.sh record|check <sha>}"
sha="${2:?usage: ci-tested.sh record|check <sha>}"
repo="${GITHUB_REPOSITORY:?}"
summary() { if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then echo "$1" >> "$GITHUB_STEP_SUMMARY"; fi; }

if [[ "$mode" == record ]]; then
  set -e
  tree=$(git rev-parse 'HEAD^{tree}')
  gh api "repos/$repo/statuses/$sha" -f state=success -f context="$CONTEXT" -f description="$tree" \
    -f target_url="${GITHUB_SERVER_URL:-https://github.com}/$repo/actions/runs/${GITHUB_RUN_ID:-}" > /dev/null
  summary "Recorded tree ${tree::7} as passed on ${sha::7}."
  exit 0
fi

answer() {
  echo "hit=$1"
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then echo "hit=$1" >> "$GITHUB_OUTPUT"; fi
  summary "$2"
  exit 0
}

# first line: the tree; then the parents
commit=$(gh api "repos/$repo/git/commits/$sha" --jq '.tree.sha, .parents[].sha' 2>/dev/null) || commit=""
tree=$(head -n1 <<< "$commit")
[[ "$tree" =~ ^[0-9a-f]{40}$ ]] || answer false "Could not read the tree of ${sha::7}: the tests run."

candidates=$({
  tail -n +2 <<< "$commit"
  gh api "repos/$repo/commits/$sha/pulls" --jq '.[].head.sha' 2>/dev/null
} | sort -u)

for c in $candidates; do
  [[ "$c" =~ ^[0-9a-f]{40}$ ]] || continue
  url=$(gh api "repos/$repo/commits/$c/statuses?per_page=100" \
    --jq "[.[] | select(.context == \"$CONTEXT\" and .state == \"success\" and .description == \"$tree\")][0].target_url // empty" 2>/dev/null) || url=""
  if [[ -n "$url" ]]; then
    answer true "Tree ${tree::7} of ${sha::7} passed the tests already on ${c::7} ($url): not run again."
  fi
done

answer false "No green run of tree ${tree::7} (${sha::7}) found: the tests run."
