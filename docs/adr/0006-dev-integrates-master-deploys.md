# `dev` integrates, `master` deploys

Beda, 3 Dec 2026. All work branches from `dev` and merges into `dev`; `master` changes only by merging `dev`, and every merge into `master` deploys. Many threads can merge small PRs daily while production moves only after an eye check of every changed screen. Because CI runs only for `master`, the checks before a merge into `dev` are run by hand (`CLAUDE.md`, How work is done).

_No rule test: a process or hosting decision, nothing in the code computes it._
