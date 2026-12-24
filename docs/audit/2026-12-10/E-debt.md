# E. Code health and technical debt audit (Production-Control, dev head 7491bd0)

Scope: app (Next.js 16 + Prisma) and `planner/`. Read-only: no repo file was changed (`git status` clean after every run).
Source of truth used: `CLAUDE.md` on disk at 7491bd0 ("The system now"; last decision on dev D222, D221/D222 live).

## 0. Tool results (exact)

| Tool | Command | Result |
|---|---|---|
| generate | `npm run generate` | OK ("AI schema: 68052 characters") |
| TypeScript | `npx tsc --noEmit` | **pass**, exit 0, 0 errors |
| ESLint | `npx eslint` (whole repo) | **pass**, exit 0, 0 errors, 0 warnings. (A first run crashed with `ENOENT scripts/__mkuser_tmp.ts`: a temp file created and deleted by a concurrent process in the same checkout during the glob, not a repo defect; the re-run is clean.) 14 inline `eslint-disable` (7 `@next/next/no-img-element`, 4 `react-hooks/exhaustive-deps`, 3 `no-explicit-any`); 3 `@ts-ignore/as any`. Engine `lib/tracking/engine.js`, `notes.js` and `planner/**` are ignored by config. |
| Vitest | `npx vitest run` | **pass**: Test Files 221 passed (221), Tests 2328 passed (2328), 40.1 s. Warning: `vitest.config.ts` ESM loaded as CommonJS (no `"type": "module"`), "planned to become the default" in a future Vite. |
| knip 5 | `npx knip --reporter compact` | 112 unused files (12 app files are real; the rest are false positives: planner web app as a separate workspace, CLI scripts, the oracle fixture), unused deps `three`, `@types/three`; unlisted `postcss`; 100 unused exports; 131 unused exported types; 1 duplicate export (`parseItemList`/`parseExcludedItems`, `lib/domain/constants.ts`). |
| npm audit | `npm audit --omit=dev` | 13 vulnerabilities (7 high, 6 moderate): exceljs (via unzipper Zip Slip GHSA-2756-j7rr-9464, archiver/glob/uuid), prisma (via @prisma/config -> effect ReDoS, deepmerge-ts), zod <4.6.6 (high, fix available without breaking). |
| Planner pytest | `cd planner/97_App && python -m pytest tests -q` (venv in scratchpad, `pip install -r planner/requirements.txt pytest` worked) | **138 passed, 20 subtests passed, 8 warnings**, 16.8 s. Warnings: `DeprecationWarning: This process is multi-threaded, use of fork() may lead to deadlocks` (tests/test_manual_plan.py::ManualPlanApiTest::test_bad_input). |
| Planner engine tests (CI runs them too) | `pytest engine/plan_build/tests`, `pytest engine/scheduler/tests` | 94 passed, 2 skipped (87.7 s); 13 passed (4.1 s). |
| Planner web unit tests | `node --experimental-strip-types --test lib/*.test.ts` in `planner/97_App/web` | 9 pass, 1 fail: `lib/pageBar.test.ts` cannot find `happy-dom` (web `node_modules` not installed: environment, not a code bug). No CI job runs these, nor the web lint/typecheck. |

## 1. Dead code

### DEBT-1 (High) Files of removed features that nothing imports
- Files (knip, confirmed by grep: no importer, no route): `components/Floor3D.tsx` (748), `components/floorScene.ts` (608), `components/floorMovers.ts`, `components/webgl.ts`, `components/FloorMachinesList.tsx`, `components/FloorHistory.tsx`, `components/DailySheetImport.tsx` (527), `components/DailyLines.tsx`, `components/SheetPreview.tsx`, `components/ShiftBoard.tsx`, `lib/domain/soi.ts`, `lib/server/soi.ts`. **3,106 lines.**
- `three` (package.json `dependencies`, 24 MB in node_modules) and `@types/three` (5.2 MB) are only imported by `Floor3D.tsx`, `floorScene.ts`, `floorMovers.ts`.
- Impact: build/CI install weight, review noise, false "feature still exists" signal to agents.
- Recommendation: delete the 12 files and both deps in one PR; add `knip` (with a `knip.json` declaring `planner/97_App/web` as a separate workspace and `scripts/*` as entries) to the pre-merge checks.

### DEBT-2 (High) The old recording chain is still compiled and callable although no screen reaches it
- `app/tracker/page.tsx:167` always passes `editableDepts={[]}`; `photoDepts` defaults to `[]` (`components/MasterTrackerTable.tsx:166`) and is never passed; `loose` (`:185`) is never passed; LV gets `canEdit={false}`, `canStatus={false}`, `canPriority={false}`, `editableStages={[]}` (`app/tracker/page.tsx:96-104`). So `PhotoOutputReader`, `LooseOutputBanner`, `recordTrackerTotal`/`recordGroupOutput` (`MasterTrackerTable.tsx:18, 1028, 1168`), `pushOrderToWorklist` (`:17, :500`), `recordLvTotal`/`setMeterBoxKind` never run from the UI.
- Yet the server actions stay in the client module graph (imported by `MasterTrackerTable`/`LvTrackerTable`), so Next still builds action IDs for them: `app/worklist/actions.ts` (467 lines, writes `HandoverEntry`), `app/handover/actions.ts`, `app/lv/actions.ts`, `app/orders/actions.ts:141 pushOrderToWorklist` (writes `WorklistPush`), `app/tracker/photoActions.ts`, `app/tracker/sheetActions.ts` (only used by the unimported `DailySheetImport`).
- Live API routes with no caller: `app/api/daily-sheet/route.ts` (110 lines, calls Anthropic `messages.create` at :79), `app/api/ai/read-output/route.ts` (only `PhotoOutputReader.tsx:164` calls it), `app/api/floor-history/route.ts` (only the unimported `FloorHistory.tsx:32`).
- Impact: write endpoints into legacy tables (records nothing reads except the AI tools, DEBT-3) and a paid AI endpoint remain reachable by any signed-in user with the old keys; dead branches inflate the biggest component.
- Recommendation: remove the props/branches, the actions and the three API routes (about 2,700 lines incl. `lib/server/dailySheet.ts`, `lib/server/floorHistory.ts`, `lib/domain/floorHistory.ts`); point CLAUDE.md "AI calls" (line 36) at `app/api/report/read/route.ts` instead of the dead `read-output`.

### DEBT-3 (High) The AI assistant still reads removed features and legacy tables
- `lib/server/ai/tools/index.ts:10-11,38` registers `WORKLIST_TOOLS` and `FLOOR_READ_TOOLS` (`get_dept_worklist`, `get_lv_worklist`, `get_floor_pieces`, `get_floor_machines`, ... `lib/server/ai/tools/floorReads.ts:63,120,154,201`), backed by `lib/server/floorList.ts`, `floor3d.ts`, `execution.ts`, `lvWorklist.ts`, `worklistExtras.ts`, which read `HandoverEntry`, `WorklistPush`, `WorklistLineHide`, `RunOrderEntry` (old records, deleted 09-12), not the engine's `TrackRow`.
- The SQL tool's schema text (`scripts/gen-ai-schema.ts` -> `lib/server/ai/schemaText.generated.ts`, 68 KB) describes 56 models, including `HandoverEntry` as "the supervisor picks it on every production record"; `TrackRow` is one opaque JSON-cells model.
- Impact: assistant answers about production can be built from empty or stale tables and contradict the Plan Tracker ("one engine" rule); prompt cost of 68 KB of mostly legacy schema per question.
- Cluster size reachable only through these tools: about **4,000 lines** (`lib/domain/floor3d|floorAsOf|floorJourney|floorList|floorMachines|floorMotion|floorQueue.ts`, `lib/server/floor3d|floorList|floorMachines.ts`, `execution.ts` x2, `lvWorklist.ts`, `worklistExtras.ts`, the two tool files).
- Recommendation: drop the floor/worklist tools; give the assistant engine-backed tools (`engineTracker`, `reportFor`); filter legacy models out of `aiSchemaText`.

### DEBT-4 (High) The Orders Registry still offers the removed monthly import
- `app/orders/page.tsx:48` renders `PlanImportBox` on the Weekly view; its kind select lists `PLAN_KINDS = ["monthly_tr", "monthly_lv_panels", "monthly_lv_mb", "weekly_tr"]` (`lib/domain/planImport.ts:26`, `components/PlanImport.tsx:262-264`). The page's own comment (`app/orders/page.tsx:57-58`) says "the registry's own monthly import feeds nothing any more"; CLAUDE.md lists it as gone.
- Impact: a monthly plan can be imported (dry run, Import, audit row, `plan.imported` event) and silently change nothing on any screen.
- Recommendation: limit the box to `weekly_tr` (or remove it if the planner no longer needs it), and remove `importMonthly*` (`lib/server/importMonthly.ts`, `lib/domain/importMonthly.ts`, `scripts/import-monthly-cli.mjs`) if nothing else uses them.

### DEBT-5 (Medium) Permission and tab model still lists removed screens
- `lib/domain/tabs.ts:48-58` (8 worklist tabs + `floor3d`), `:76` (`handover` Daily log), `:78` (`report.daily` at `/dashboards/daily`), `:99`; `lib/domain/permissions.ts:71` (`reports.daily` "Daily log -> Report"), `:166`; `lib/domain/appNav.ts:110` still lights Orders on `/import`.
- Impact: Users & Permissions shows toggles that switch nothing; confusing for the owner.
- Recommendation: drop the entries (keep a migration-safe read of old keys as "nothing", as was done for LV welding).

### DEBT-6 (Medium) Sheet sync path kept although the sheet is a sandbox
- `scripts/tracking-sync.ts` (`--sheet` reads the Google Sheet), `package.json` script `tracking:sync`, `lib/server/tracking.ts:28` hard-coded default `PLANNING_SHEET` id, `:311-370` service-account reader (`GOOGLE_SA_KEY`), `readSheetInputs` used only by the script.
- Impact: one command re-imports sandbox data next to app rows (`--force` double counts by its own warning).
- Recommendation: delete `--sheet` and the reader; keep `--file` only if still used for restores; remove the hard-coded sheet id.

### DEBT-7 (Medium) Orphan scripts and stale seed
- No reference anywhere: `scripts/create-admin.ts`, `scripts/import-monthly-cli.mjs`, `scripts/import-plan-cli.mjs`, `scripts/setup-balances.mjs`; `scripts/validate-tracker.mjs` only from README (validates `lib/domain/tracker.ts computeTracker`, which nothing else uses).
- `scripts/seed.ts` (README:17, `npm run seed`) loads the old VBA workbook into `PlanOrder`/`PlanSchedule`/`HandoverEntry`; the engine reads `TrackRow`, so a freshly seeded dev DB shows an empty Plan Tracker.
- Recommendation: delete the orphans and `computeTracker`; replace the seed with a `TrackRow` fixture load (the H5 inputs export is the natural source).

### DEBT-8 (Low) 13 Prisma models with no code reference
- `AiCheck`, `AiJob`, `AiMemory`, `AiPlaybookEntry`, `AiPlaybookRevision`, `AiReport`, `AiReportForm(Version)`, `AiReportVersion`, `AiStore`, `AiStoreRevision`, `AiStoreRow`, `AutomationIdea`, `CutPlanRecord`, `DashboardLayout`, `FloorLayout`, `ManualJobPart`, `NestRun` (no `prisma.<model>` use outside tests). `prisma/schema.prisma` is 2,354 lines / 86 models.
- Recommendation: after checking row counts on the server, drop them in one migration (also shrinks the AI schema text, DEBT-3).

Deletable estimate: about **3.1k** (DEBT-1) + **2.7k** (DEBT-2) + **4.0k** (DEBT-3 cluster) = **~10k source lines** of ~106k, plus **~6.2k test lines** (DEBT-12), **206 lines** of feature docs (02, 04, 18), deps `three` + `@types/three` (~29 MB), and possibly `exceljs` (DEBT-13).

## 2. Docs drift

### DEBT-9 (High) DEPLOY.md tells the owner to switch off the only recording path
- `DEPLOY.md:119`: "`AI_IMPORTS` leave it empty: plan imports and photo reading by AI off, everything manual". Since D210/D213 the only production recording is Read papers, enabled only when `aiImportsOn() && apiKeyOf()` (`app/tracker/page.tsx:38,42`, `lib/server/aiImports.ts:9-13`); with it empty the button is disabled with "import by hand", and there is no manual production entry any more.
- Recommendation: DEPLOY.md: `AI_IMPORTS=1` is required in production; reword `AI_IMPORTS_OFF`.

### DEBT-10 (Medium) CLAUDE.md contradictions
- `CLAUDE.md:39` "Both lines, always" names "Floor pages, Daily log, worklists" (all removed).
- `CLAUDE.md:12` "Live since 10-12 (master 3c1df58)" vs the Branches section ("`master` stays frozen until one final merge"): one of the two is out of date.
- `CLAUDE.md:36` points to the dead `app/api/ai/read-output/route.ts` as the reference (DEBT-2).
- The CLAUDE.md copy handed to this audit said "last on dev: D220, D221-D222 in the open batch"; the file at 7491bd0 says D222 and the log's last row is D222 (consistent on disk; the copy in the session prompt was stale).
- `CLAUDE.md` asks for `python -m pytest tests` only; `.github/workflows/planner-image.yml:96-97` also runs `engine/plan_build/tests` and `engine/scheduler/tests`.

### DEBT-11 (Medium) README and docs/ describe the old app
- README: Setup seeds from the VBA workbook (`:17-22`, DEBT-7); "Validation against the workbook" (`:68-73`) validates dead `computeTracker`; "`BomGroup` ... used by the worklists and reallocation" (`:76`), "Reallocation" (`:83`); "panels are no longer welded" (`:40`) while `components/LvTrackerTable.tsx:395-405` shows the engine's Weld column.
- `docs/navigation.md`: whole page still describes the Floor section, Daily log views [Record, Opening, Entries, Report], `/dashboards/daily`, Orders Registry importing every plan, `lib/domain/aiHeadTools.ts` (missing file, line 36) and AI tiles Playbook/Automations/Memory/Saved reports whose models are unused (DEBT-8).
- `docs/features/03-plan-tracker.md:3-8`: "Every transformer stage is recorded on its own Floor page"; `01-plan-import.md:3`: every plan incl. monthly comes in on the Registry (DEBT-4).
- `docs/features/02-daily-log.md`, `04-daily-worklists.md`, `18-3d-floor.md` remain (README strikes them) and cite missing files (`components/HandoverLog.tsx`, `lib/server/dailyReport.ts`, `components/FloorList.tsx`, `app/worklist/reminderActions.ts`, `components/Floor3DClient.tsx`).
- Code comments: `app/tracker/page.tsx:76,166` ("recorded on its own Floor page"); `next.config.ts:65-68` ("their records stay in the database") vs CLAUDE.md ("deleted 09-12").
- Recommendation: delete 02/04/18, rewrite navigation.md and 01/03 from "The system now", trim README to stack + setup + pointer.

### DEBT-26 (Low) DEPLOY.md inconsistencies
- Node "20 or newer" (`DEPLOY.md:33`) vs "22 or newer" (`:13`) and `node:22` in Dockerfile; `package.json` has no `engines`.
- "CI on GitHub reviews every PR" (`:155`): CI runs only for PRs into `master` (`.github/workflows/ci.yml` on:), nothing for `dev`.
- Arabic local section still names the folder `prod-planner`, `D:\SYS\prod-planner\open-app.cmd`.

## 3. Duplication and complexity

### DEBT-12 (Medium) Tests that keep removed features alive
- 31 test files, ~490 tests, ~6,250 lines: `lib/domain/{floor3d,floorAsOf,floorHistory,floorJourney,floorList,floorMachines,floorMotion,floorQueue,floorReminder,dailySheet,dailyGroups,dailyLogView,execution,looseOutput,productionDesk,photoOutput,odooClosed}.test.ts`, `tests/{aiFloorReadTools,aiWorklistTools,cutWorklistExtras,dailyLogClosings,floorList,handoverLedgerSync,handoverPermissions,handoverReturnRows,importGuardSave,looseOutput,lvActionsRace,lvWorklist,odooClosedWrite,queueLiveOrders,worklistActions}.test.ts` (`worklistActions.test.ts` alone 910 lines).
- Impact: green suite that guards code with no screen; slows every refactor.
- Recommendation: delete with the code of DEBT-1..3 (check `photoOutput`/`odooClosed` pieces still used by `api/report/read` and Closing first).

### DEBT-13 (Medium) KPI logic outside the one engine
- `lib/domain/achievement.ts groupAchievement` (quantity-weighted mean for BOM group rows) and the `complete / required` fallback in `lib/tracking/oldTracker.ts:113,159` compute Achievement in app code.
- `app/tracker/page.tsx:118` falls back to `getWeeklyPlanTracker` (`lib/server/weeklyPlanTracker.ts`, 535 lines, old `PlanOrder`/`HandoverEntry` model) when the engine has no week.
- `lib/domain/tracker.ts computeTracker` (old compute) is kept for the validate script only.
- Recommendation: move group/box averages into the engine (H5 is the vehicle), drop the weekly fallback and `computeTracker`.

### DEBT-14 (Medium) Two attendance stores with different input rules
- `app/shifts/page.tsx:98-102`: `DeptAttendance` (legacy roster tables; `components/DeptAttendance.tsx:22` truncates decimals and clamps to 0) when the engine has no groups, else `AttendanceTyping` (engine `TrackRow`; `components/AttendanceTyping.tsx:18` keeps decimals and refuses them on save).
- Impact: the same day can be typed into two stores with different rules; numbers depend on which branch rendered.
- Recommendation: one path (engine), drop `saveDeptAttendance` once the engine covers every department.

### DEBT-15 (Low) Repeated small helpers with diverging semantics
- Cell-to-number in `lib/tracking`: `intake.ts:212` (string numbers accepted), `dashboard.ts:46` (numbers only, else 0), `paperChecks.ts:10` (strips commas) - three readings of the same engine cells. `num` exists in 18 files.
- Excel day-serial epoch defined 4 times: `lib/tracking/views.ts:177`, `lib/tracking/sheetInputs.ts:58`, `lib/domain/dates.ts:8` (offset 25569), `lib/tracking/engine.js:125`.
- Percent formatters: `app/dashboard/page.tsx:27`, `app/capacity/parts.tsx:40`, `components/MoMaterialPopup.tsx:60`, `components/charts/kit.tsx:41` (`formatShare`).
- Recommendation: one `cellNum` in `lib/tracking/cells.ts`, one `serialToISO` in `lib/domain/dates.ts`, one `formatShare`.

### DEBT-16 (Medium) Oversized components

| File | Lines | ~functions | useState | max indent | lines >200 chars |
|---|---|---|---|---|---|
| components/MasterTrackerTable.tsx | 1560 | 59 | 14 | 30 | 38 |
| lib/domain/aiChart.ts | 1063 | 47 | 0 | 8 | 0 |
| components/LvTrackerTable.tsx | 877 | 30 | 10 | 24 | 38 |
| components/columnOrderEngine.ts | 817 | 19 | 0 | 10 | 0 |
| lib/domain/capacity.ts | 803 | 39 | 0 | 6 | 1 |
| components/CloseoutClient.tsx | 791 | 30 | 6 | 20 | 11 |
| components/AiChat.tsx | 791 | 33 | 17 | 22 | 4 |
| lib/server/ai/agent.ts | 735 | 30 | 0 | 14 | 3 |

- `MasterTrackerTable` mixes read-only rendering with dead edit dialogs, cell editors, group spreading and photo reading (DEBT-2); about a third is edit-only code. The TR and LV tables re-implement the same sheet concerns (`COL`, `DEFAULT`, `SPEC`, `SHEET`, `ALWAYS`, `ID` constants, closeout cells, group rows) separately.
- `aiChart.ts` and `capacity.ts` are long but flat pure modules (lower priority).
- Recommendation: after DEBT-2, split each tracker table into a shared `TrackerSheet` (columns, filters, grouping) + line-specific cell renderers.

## 4. Tooling and dependencies

### DEBT-17 (Medium) Three spreadsheet libraries; exceljs carries the audit findings
- `xlsx` (SheetJS 0.20.3 from `https://cdn.sheetjs.com/...tgz`, package.json; 13 importing files), `exceljs` (1 file: `lib/excel/workbook.ts`, used by `components/downloadXlsx.tsx` and `app/api/report/excel/route.ts`), `jszip` (`lib/tracking/excelReport.ts`, `scripts/tracking-report-template.mjs`).
- exceljs brings the high Zip Slip in `unzipper`, `archiver`, and all 6 deprecated transitive packages (`fstream`, `inflight`, `glob@7`, `rimraf@2`, `uuid@8`, `lodash.isequal`).
- The CDN tarball is integrity-pinned (good) but invisible to `npm audit`/Dependabot and makes `npm ci` depend on cdn.sheetjs.com.
- Recommendation: port `lib/excel/workbook.ts` to SheetJS or the jszip template writer and drop exceljs; `npm audit fix` for zod (non-breaking).

### DEBT-18 (Low) Stale `allowScripts`
- `package.json` `allowScripts` allows `prisma@7.8.0` while the installed CLI is `prisma@6.19.3` (lock and `npm ls`); 6.19.3 itself is not listed. Recommendation: align to 6.19.3 or remove.

### DEBT-19 (Low) Vercel-era build leftovers
- `package.json` `build` runs `scripts/migrate-on-build.ts` -> `lib/domain/buildMigrate.ts` keyed on `VERCEL_ENV` (unset = migrate: a local `npm run build` migrates whatever `.env` points to); `next.config.ts:10` `VERCEL_*` version fallbacks and the Vercel-motivated `outputFileTracingExcludes`; `.github/workflows/ci.yml` header ("Vercel already refuses to deploy..."). Docker builds with `next build` directly and migrates at start.
- Recommendation: drop migrate-on-build from `build` (Docker and start-local already migrate), clean the comments.

### DEBT-20 (Low) Windows launchers duplicated and stale
- Two generations at the repo root: `setup.bat` + `run.bat` + `stop.bat` + `open-app.cmd` (hard-codes `D:\SYS\pgsql\bin\pg_ctl.exe` and `D:\SYS\pgdata`, `open-app.cmd:13-14`) vs `start-local.bat` + `stop-local.bat` (`D:\BEDA\tools\pgsql`, DEPLOY.md:17-21). `setup.bat`/`run.bat` know nothing of the planner or Postgres.
- Recommendation: keep start-local/stop-local, delete the rest and their DEPLOY.md sections.

### DEBT-21 (Low) vitest config warning
- `vitest.config.ts` is ESM loaded as CJS; rename to `vitest.config.mts` (and `vitest.ai-eval.config.ts`).

## 5. Planner

### DEBT-22 (Medium) plannerApi error handling hides timeouts and risks double POSTs
- `lib/server/plannerApi.ts:37-39`: every non-`UserError` (network error, own timeout abort, caller abort) becomes "Planning is not reachable right now — is the planner running?".
- Long non-idempotent POSTs use it: `/api/plan/accept` 120 s (`lib/server/ai/tools/plannerActions.ts:115`), `/api/compare/start` and `/api/sim/start` 120 s (`planner.ts:164,264`), `/api/demand/main-app` 60 s (`planner.ts:49`). A slow accept that completes after the abort is reported as "not reachable"; a retry can accept twice.
- `:26-36`: a 2xx with a non-JSON body returns `null` cast to `T`; `:22` spreads `init.headers` (a `Headers` instance would spread to `{}` and drop headers); `:10` silently falls back to `http://127.0.0.1:8765` in production when `PLANNER_INTERNAL_URL` is missing; `timeoutMs` is spread into `fetch` init.
- Recommendation: distinguish `AbortError` from timeout ("Planning is still working, check the plan before retrying") and network errors; reject non-JSON 2xx; fail loudly at start when `PLANNER_INTERNAL_URL` is unset in production; make accept idempotent on the planner side.

### DEBT-23 (Medium) No version contract between app and planner
- Planner `VERSION = '2.0'` constant (`planner/97_App/app.py:35`) returned by `/api/ping` (`:203-208`); the app never reads it. App image deploys on merge; the planner image is pushed as `:latest` and redeployed by hand in Coolify (DEPLOY.md Planning section). A merge that changes both sides ships them out of step.
- Recommendation: stamp the planner image with the commit sha, expose it on `/api/ping`, have the app check a contract number at start (and on `/admin` health), and redeploy both from one workflow.

### DEBT-24 (Medium) Committed planner web build and an unchecked web app
- `planner/97_App/web/out/` (83 tracked files, 2.2 MB) is the served UI; `planner/Dockerfile` does `COPY . .` and never builds `web/`, so the image serves whatever `out/` was committed (rebuilt by hand, `tools/build_web.cmd`). Last change to both is the same commit today (9cc3fe7, D211), but nothing enforces it.
- No CI step runs the planner web lint, typecheck or `node --test` (DEBT row in section 0).
- `planner/97_App/static/` (v1 UI: app.js, index.html, style.css) is only a fallback when `web/out` is missing (`app.py:58-64`): dead in the image.
- Recommendation: build `web/` in a Dockerfile stage (node) and untrack `out/`; add web tests/lint/tsc to planner-image.yml; delete `static/`.

### DEBT-25 (Low) Planner smaller issues
- `app.py _err`: `KeyError` (a missing query param such as `q['path']`) maps to 404 with body `"'path'"`; should be 400 "path is required".
- The open-folder POST (`app.py` ~:380-387) runs `xdg-open` inside the server container: meaningless on the VPS.
- `planner/Dockerfile` clones Nestbolt by tag (`NESTBOLT_TAG=v0.2.0`) from GitHub, not a pinned commit; a moved tag changes nesting output.
- `fork()` in a multi-threaded process (pytest warning, `tests/test_manual_plan.py`): the server is a `ThreadingHTTPServer` (`app.py:406`) that starts multiprocessing work; on Linux this can deadlock. Prefer the `spawn`/`forkserver` start method.
- Committed `planner/deploy/seed_atc.db` (SQLite binary) and `planner/Setup.bat`/`Start_App.*` duplicate what `start-local.bat` now does.
