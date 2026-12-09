# Notes for Claude

## Hosting (since 21 Nov 2026)
- Production runs on a **Hostinger VPS** (KVM 2, Ubuntu 24.04, `srv2184387.hstgr.cloud`) under **Coolify**: the app, its PostgreSQL and n8n on the one server, at https://atc.bedaaps.tech (Coolify panel: panel.bedaaps.tech).
- **Vercel and Supabase are no longer used.** Do not look for the app, its logs or its database there; an old Vercel deployment only redirects to atc.bedaaps.tech (`proxy.ts`).
- Deploy: a merge to `master` builds the image on GitHub Actions (`.github/workflows/deploy.yml`), Coolify pulls it from the `deploy` branch, and the container applies the migrations when it starts. Details in `DEPLOY.md`.
- On the server: uploads live in `/app/uploads` (a persistent volume), the automations' clock is `scripts/server-clock.mjs` (`AUTOMATIONS_TICK_SECRET`), and `TRUST_PROXY=1` sits behind Traefik.
- The Hostinger connector reaches the VPS (`vps_*` operations); runtime logs are in Coolify.
- Server work (database, containers, logs) is done in the **ATC Server** Remote Control session (systemd `claude-rc` on the VPS, folder `/srv/atc-ops`), which runs on the server itself. A cloud session cannot reach the database: the session proxy blocks raw Postgres, and there is no HTTPS gateway to it.
- The Coolify panel and n8n sit behind **Authelia** (`auth.bedaaps.tech`, password + TOTP); the panel's `/api` and `/webhooks` stay open, so the Coolify API works from a cloud session. Details in `DEPLOY.md`.

## Branches (Beda, 3 Dec 2026)
- All work goes into **`dev`**: branch from `dev`, open the PR into `dev`, merge it there. `master` stays frozen until one final merge, which is what deploys.
- Nothing runs on GitHub for `dev` (CI and the deploy build run only for `master`): run `npx tsc --noEmit`, `npx eslint` and `npx vitest run` yourself before merging into `dev`; for a change under `planner/`, run its Python tests too (in `planner/97_App`: `python -m pytest tests`).

## Planner (`planner/`, since 9 Dec 2026, D206)
- The planning engine, the cutting library and the **one decision log** live in `planner/` (was the Planning- repo, merged with its full history; nothing is developed there any more, and it is archived once the server builds `atc-planner` from here). Before changing anything there, read `planner/CLAUDE.md`.
- Decision numbers: take the next `D` from `planner/01_Decisions_Log.csv` on `dev` just before you merge; app changes that carry a decision log it there too.
- Two images, each built only when its own files change on `master`: the app (`deploy.yml`, everything outside `planner/`) and `atc-planner` (`planner-image.yml`). Details in `DEPLOY.md`.

## AI calls
- Claude Opus 5.5 (`claude-opus-5-5`) rejects a forced `tool_choice` (`tool` / `any`) with a 400: get JSON back through `output_config.format` instead (see `app/api/ai/read-output/route.ts`).

## Both lines, always
- The owner's standing rule: **every feature or change is applied to both product lines** — the transformers (TR) and the LV panels / meter boxes (LV) — on every screen it touches (Plan Tracker monthly and LV sheet, Floor pages, Daily log, worklists…), unless the owner says otherwise or the line has nothing it applies to (then say so in the report).

## Agent skills
Matt Pocock's skills (mattpocock/skills, pinned in `skills-lock.json`) live in `.claude/skills/`. Invoke by name: `/grill-me`, `/grill-with-docs`, `/to-spec`, `/to-tickets`, `/implement`, `/diagnosing-bugs`, `/retro`, `/to-questionnaire`, `/mp-code-review` (their `code-review`, renamed so the built-in `/code-review` keeps its name). It is an extra review: `/code-review` + `/simplify` before every merge stay the rule. Update: `npx skills@latest update -p`.

### Issue tracker
GitHub Issues of this repo. See `docs/agents/issue-tracker.md`.

### Domain docs
Single-context. Decisions are rows in `planner/01_Decisions_Log.csv` (D206), not ADRs; terms in `planner/GLOSSARY.md`. See `docs/agents/domain.md`.
