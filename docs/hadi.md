# Hadi in Production Control

Hadi 0.17.0 for the check (`.github/hadi-gate.mjs`), 0.15.1 for every page. Way: existing. Station now: every page is on Hadi; its last look faults are being mended. Waiting for: nothing.
Product: `docs/product.md`. Pages: `docs/design-system.md`. System: `docs/system.md`. What must not be lost: `docs/checklist.md`. Asks: `docs/asks.md`. Releases: `docs/release.md`. The line: `docs/line/`.

## Decisions

| Date | Decided | Refused | Why |
|---|---|---|---|
| 2026-12-24 | The check stands before `master` only; commits to `dev` stay plain and are never joined into one | Gates on `dev` | `dev` is where the work gathers and does not reach the factory |
| 2026-12-24 | It runs on `pull_request` (`--public`) | `pull_request_target` | GitHub blocks that event in public repositories; a change under `.github/` is looked at by hand |
| 2026-12-24 | No stop in Claude Code (`--stop`) | An entry in `.claude/` | Nothing of that kind goes into this repository |
| 2026-12-24 | No standing rule in the check (`goOn` is false) | `--go-on` | Releases go by themselves; the plan of large work still waits for the owner |
