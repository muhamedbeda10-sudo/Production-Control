# Notes for Claude

## The system now (single source of truth; update it with every change you ship)
- **The app is the system** (Beda 09-12, source = app only). The Google Sheet "planning" was the test bed; it is a sandbox now and nothing syncs from it.
- **Look:** the old app's screens, menu, look and speed; the sheet's rules and numbers live INSIDE those screens. No sheet- or Excel-style screens. Every figure opens an old-app screen (the Plan Tracker filtered, Trace, Shifts).
- **Numbers:** one engine, `lib/tracking/engine/` (strict TypeScript, the app's own code since H5 S1; was the sheet's `Engine.gs`, which is history now). Entry `ENG` from `lib/tracking/engine`; a rule changes there, in a RULE PR with its decision row and a re-taken number lock (see below). Inputs = `TrackRow` / `TrackMeta`. No sheet sync and no copy script any more (`tracking:sync`, `tracking-engine-copy.mjs` deleted). Inside the engine (H5 S2, part 1 on dev): `engine/inputs/` is the parse layer, the only place that knows which column of a stored table (Log, attendance, MTR, zero papers, weekly plan, Parts Map, FG transfer, MO follow-up, Lists, Calc) holds what (`tables.ts` column maps + typed records; a Pressing record becomes Bending there), `text.ts` reads typed text (MO, Parts #, balance remarks); the plan tables' columns are still `PLAN` in `layout.ts` until S2 part 2 / S3. Rules sit in subject modules (`stages.ts`, `mtr.ts`, `report/format.ts`; the rest of `core.ts` splits in part 2) with real names (`OrderStage`, `Order`, `Effect`); `engine/rules.test.ts` = tests per rule named with their D number (D127, D139, D141 and the rest come with part 2's modules).
- **Data:** the sheet's last state (plans, log, attendance, MTR up to 09-12) + papers recorded since + planning (library, nesting). The old app's orders and records were deleted 09-12. MTR after 09-12: an hourly pull from the MTR sheet by row key, called by n8n; text dates read as days, a typo corrected only when unambiguous, else left out and logged; a row gone from the sheet is kept as origin `sheet-gone` and not counted (the engine's MTR rows = the sheet's); the full import (`saveInputs`, the first-start seed only) keeps the MTR rows unless `replaceMtr`; every `TrackRow` reader counts through `COUNTED` / `fromRows` (`lib/tracking/inputs.ts`, `tests/trackRowReaders.test.ts`) (D224, `docs/features/23-mtr-sync.md`; PR #182 into dev, not live until master is merged and `MTR_SYNC_TOKEN` is set).
- **Recording:** Read papers only (AI reads the photo, review, Confirm) on the Plan Tracker bar; attendance also typed on Shifts (D218); TX plan orders by monthly file or one by hand on the Plan Tracker (D219, D220; LV / MB plans not yet). Gone: Daily log pages (D210), Floor 3D + worklists (D213), the old monthly Orders import; the Orders page lists the plan orders read only.
- **Log (D223, H4; on dev, ships with H5):** every recorded row is reachable: the Log page (a day's production + attendance rows, the day's papers, a Day summary popup by department and machine), the paper itself kept (`uploads/papers/<sha256>.<ext>`, one `TrackRecording` per Confirm), and fix / void / put back (right `report.record`; review of the MOs that move, tracking lock, stale check). Never delete a recorded row: void it (the engine reads blank cells in its place, `voidedCells` in `lib/tracking/inputs.ts`). Pure helpers `lib/tracking/recordingLog.ts`; server `logView` / `reviewLogChange` / `saveLogChange` in `lib/server/tracking.ts`. Change history of `TrackRow` keeps `{ cells, file?, reason?, voided? }` (older rows: bare cells).
- **Menu:** Dashboard, Plan Tracker (TR / LV, monthly + weekly), Closing, Trace, Log (D223), Material, Shifts, Planning (cutting plans, nesting, Machine plan), Capacity, Admin.
- **Everywhere:** both lines (TR and LV) on every screen a change touches; every table centred; filters are the one shared dropdown (`FilterSelect`); every question to Beda is a choice card (2-4 options, one recommended); replies in short Egyptian Arabic.
- **Process:** plans are discussed and approved in the thread "Discuss and plan app improvements"; approved plans are handoff files in `/mnt/project-files/handoffs/` (H1, H2, ...) that the writer thread executes. Before a merge: /code-review, /mp-code-review, /simplify; tests, tsc, eslint.
- **Live since 10-12 (master 3c1df58):** Achievement counts every making stage (D221, engine B17: component = average of its stages; LV / MB box row and stage cards = average of parts; Done / Remaining / status / Delayed unchanged); every filter is the shared `FilterSelect` (a pick that is never empty uses `required`), and a server-answered filter fetches its choices' pages while the list is open (`useAddressFilter`); the sheet-style `/report/<view>` pages are gone, old addresses redirect to `/dashboard` (D222).
- **Every screen shipped is checked by eye first** (Beda 10-12 04:52, hard gate): screenshots desktop + phone, light + dark, before it goes live.
- **In progress (approved, not live yet):** H4 (D223, above) is on dev; H4 and H5 ship in one deploy. H5 the engine becomes typed app code under a **number lock** (`lib/tracking/numberLock.ts`, `scripts/tracking-number-lock.ts`; handoff `2026-12-10_H5_engine-as-app-code.md`): a REFACTOR PR keeps `npx vitest run lib/tracking/numberLock.test.ts` green and changes no number; a RULE change re-takes the lock (`--write`) in its own PR with its decision row. Until H5's live check the frozen B17 engine `tests/fixtures/tracking/engine-reference-b17.js` is the oracle (`--reference`, also on the server, see DEPLOY.md); while H5 runs, engine rule changes go through the H5 thread.
- **Decisions:** `planner/01_Decisions_Log.csv`; take the next free `D` on `dev` just before merging (last on dev: D223; D224 is the MTR sync, PR #182).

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
