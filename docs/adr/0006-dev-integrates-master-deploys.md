# `dev` integrates, `master` deploys

Beda, 3 Dec 2026. All work branches from `dev` and merges into `dev`; `master` changes only by merging `dev`, and every merge into `master` deploys. This lets many threads merge small PRs daily while production moves only after an eye check of every changed screen (desktop + phone, light + dark).

## Consequences

- CI and the deploy build run only for `master`, so before merging into `dev` run `npx tsc --noEmit`, `npx eslint` and `npx vitest run` yourself (and the planner's pytest for `planner/` changes).
- `CHANGELOG.md` gets its release section at each `dev` -> `master` merge.
