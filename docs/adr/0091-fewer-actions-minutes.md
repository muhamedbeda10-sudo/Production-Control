# The planner image keeps its layers; a release PR is checked once

Amends ADR 0051. #710.

Beda 14-12 ("تمام اعمله"): GitHub warned that the private repository's free Actions minutes were nearly gone. The last 250 runs (03-12 to 14-12) billed about 1,670 minutes: the planner image about 1,080 (65 %), nearly all of it the Rust build of Nestbolt (14-17 minutes, from scratch on every build), the app suite about 360, the app image about 213. Nothing runs for `dev`; the minutes went to pull requests into `master`, where every merge into `dev` under an open release PR ran the suite and rebuilt the planner image again.

## Decision

1. **The planner image keeps its build layers in GHCR**: `atc-planner:buildcache` (BuildKit registry cache, mode max), read by every build and written where the image may be pushed (`master`, a PR from this repository); a failed write does not fail the build, and the image cleanup never deletes it. Nestbolt's stage (pinned tag and commit), LibreOffice and the pip layer are pulled, not built, while their inputs are unchanged. Not the Actions cache: its 10 GB holds CI's `node_modules` (`cache-warm.yml`).
2. **A pull request into `master` is checked once**: `ci.yml` and `planner-image.yml` run when it is opened, reopened or marked ready, not on every push to it. ADR 0051's tree match keeps `master` safe: a tree the PR did not test runs the suite in the deploy before anything is built, and a planner tree with no tested `tree-` image is built and tested on `master`. `ci.yml` can be run by hand on any branch (Actions → CI → Run workflow), like the planner image.

## Considered Options

- **No checks on the release PR at all:** least minutes, but a red suite would be found only after the merge (the deploy still stops). Rejected: one check per release is cheap with the cache.
- **The Actions cache (`type=gha`) for the planner layers:** gigabytes that would push CI's `node_modules` out of the 10 GB cache, as ADR 0051 found for the app image.
- **A layer cache for the app image too:** its Dockerfile copies the source before `npm ci`, so every commit rebuilds from there; little to gain without reordering the build.

## Consequences

- A release's planner build takes a few minutes instead of ~15 while Nestbolt, LibreOffice and `requirements.txt` are unchanged; the first build after this, or after one of them changes, is cold.
- A merge into `dev` while the release PR is open starts no run. A release PR fixed after a red check is re-checked by hand or by the deploy on `master`.
- `/code-review` and the light checks before every merge into `dev` are unchanged.

_No rule test: a CI and process decision, no rule of the app._
