# A release runs the tests and builds the planner image once per tree

Builds on ADR 0040 (the build redeploys the server). #483.

Beda 12-12 ("نفذ" on the coordinator's two cuts): a release (`dev` into `master`) waited about 35 minutes of CI, and half of it was the same work done twice. The release PR ran the app's suite (~5 min) and built and tested the planner image (~15 min, then thrown away); the merge into `master` ran the same suite again on the same tree, and built the planner image again (~15 min) before it was pushed and redeployed. The release merge commit has the very tree the PR's CI tested (checked on `325f467`: its tree is its PR head's). Meanwhile `deploy.yml` never waited for the suite at all: the app could go live while its tests were still running, or red.

## Decision

1. **The app's suite runs once per tree, and the deploy waits for it.** A pull request into `master` runs `ci.yml` on its merge with `master`; once green, it posts the commit status `ci/tested-tree` on the PR's head, with the tree it tested as the description. `deploy.yml` now starts by calling `ci.yml` (a reusable workflow): `scripts/ci-tested.sh` looks at the pushed commit's parents and the PRs GitHub links to it, and when one of them carries a green `ci/tested-tree` for this exact tree, the suite is not run again (~20 s); otherwise (a direct push, a tree the PR did not test, an API error, a roll back to a commit from before this) the suite runs (~5 min). Either way nothing is built before it is green. `ci.yml` no longer runs on its own on a push to `master`.
2. **The planner image is built once per tree.** A pull request into `master` that touches `planner/` builds and tests the image as before (unless it pushed that tree in the last 24 hours), then pushes it as `atc-planner:tree-<key>` (key = the `planner/` tree and `planner-image.yml`; never `:latest`, so nothing goes live from a PR). On `master`, when that tag exists for its own key and was built in the last 24 hours, the image is not built again: `docker buildx imagetools create` tags the same image `:<sha>` and `:latest` (seconds), and `atc-planner` is redeployed through Coolify as before. No tag (a direct push, a fork, an older image, a `workflow_dispatch`): it is built and tested on `master` as before. No `planner/` change: no planner run at all, as before (the path filter).
3. **Unchanged:** `npm run check:premerge` before every merge into `dev`, `/code-review` and `/simplify`, the manual backup before a migration, the Coolify deploy step (`scripts/coolify-deploy.sh`, ADR 0040) and the `/api/version` wait.

_No rule test: CI wiring. `scripts/ci-tested.sh` was run against the real repository (release `325f467`: miss with no status, hit with a stand-in green status on its PR head `78b18b9`, miss for another tree); the workflows pass `actionlint`; the next release proves it on GitHub._

## Considered Options

- **Skip the suite on `master` when the merge comes from a PR (as `ci.yml` did for squash merges):** trusts the commit message, not the tree; a PR tested against an older `master` would ship untested. Rejected for the tree match.
- **Match by the PR's head commit only:** the PR's CI tests the merge with `master`, not the head, so the head's tree is not what was tested. The status carries the tested tree instead.
- **Keep the deploy in parallel with the tests:** faster when the suite runs, but a red suite could still go live; with the tree match the wait is ~20 s on a release.
- **Build the planner image only on `master` and drop the PR build:** the release would merge without knowing the image builds and its tests pass; the PR build is the check, so it is the one kept and reused.

## Consequences

- A release goes live in about the time of the app image build (~5 min) after the merge, the planner a minute or two after it, instead of ~5 and ~15-20 minutes; the release PR itself still takes its ~15 minutes for the planner (when `planner/` changed).
- `atc-planner`'s `/api/ping` `build` is now the PR's head commit (a `dev` commit) for a promoted image, not the `master` merge commit; the app only shows it (`lib/domain/plannerContract.ts`).
- Release PRs push `tree-` images to GHCR, so the planner keeps its last 20 image versions (was 10) to reach about ten releases back. A `tree-` image that never reached `master` is not served by the server (it pulls `:latest`) and ages out with them.
- A roll back through Actions → Deploy → Run workflow runs that commit's own `deploy.yml`: on a commit from before this change, no test gate, as before; on a later one, the tree check (a released commit is a hit).
- The promoted planner image must be at most a day old: the cleanup deletes the oldest versions by when they were pushed, so an older image (a tree that came back after a revert) is built again instead of promoted. A release PR's re-run of a tree it already pushed builds nothing.
- The ESLint / tsc cache is saved on `master` only when a deploy runs the suite, so a release PR's first run may start cold.
- A promoted image's `build` names the PR's head; if `master` held a `planner/` change that `dev` did not, the image (built from the merge) has it though that commit does not.
