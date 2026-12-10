# Notes for Claude

Read `00_README.md` (rules, cycle, folder map) and the ADRs in the repo's `docs/adr/` that touch the planner (0004, 0010-0014) before changing anything. For TX work also read `10_TX_Library/README_TX.md`.

This folder is the planner inside the Production-Control repo (ADR 0004); the repo root `CLAUDE.md` holds the branch, review and deploy rules, and the root `GLOSSARY.md` the terms. Paths above are relative to `planner/`. Older `D` numbers in the code are explained in `docs/adr/README.md`.

The web screens (`97_App/web`) take their design tokens from the app: `97_App/web/app/tokens.css` is generated from the root `app/globals.css` by `npm run planner:tokens` (ADR 0036); never edit it here.
