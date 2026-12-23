# Audit 10-12: fix status of every finding

Checked against the code at `913e0c3` (branch `claude/brave-mccarthy-mpt7wc` vs `origin/dev`), with the owner's decisions D226–D233
(`planner/01_Decisions_Log.csv`). There are 120 findings: **98 Fixed**, **16 Partly**, **5 Not done** and **1 Won't fix**.
"Fixed" means the fix was found in the code. Where the code could not confirm a fix, the finding is marked Partly and the
cell says what is left. The merge of dev's H5 S5–S7 can move file names (for example, `lib/tracking/views.ts` is now `lib/tracking/days.ts`).

## A. Security (`A-security.md`)

| ID | Severity | Title (short) | Status | Where / what is left |
|---|---|---|---|---|
| SEC-1 | Medium | Zip-bomb DoS through Excel uploads | Fixed | One guarded reader: `lib/server/workbook.ts` + `lib/excel/zipGuard.ts` checks the entry count, the sizes and the ratio before it unzips. The old readers are deleted (daily-sheet, importMonthly). |
| SEC-2 | Medium | Login throttle not atomic; sync scrypt | Fixed | `app/login/actions.ts` writes the attempt before it counts. scrypt is async with a gate of 4 at once and 32 waiting (`lib/server/auth.ts`). |
| SEC-3 | Medium | Client address = first XFF hop | Fixed (code) | `lib/domain/loginThrottle.ts` takes the hop counted from the right (`TRUST_PROXY`). A cap per address stops password spraying. Left for the owner: check Traefik and `TRUST_PROXY` on the server. |
| SEC-4 | High | Public GHCR image carries factory data | Partly | `.dockerignore` keeps out the data snapshot, the tests, the docs and `.md` files. **Owner:** make the `production-control` package Private. |
| SEC-5 | Low | AI SQL reader reaches more than screens | Fixed | Migration `20261211110000_ai_reader_explicit_grants` (no default privilege). `TrackRowLive` only, closed when a TrackRow screen is hidden. Guarded by `lib/domain/aiSchema.test.ts`. |
| SEC-6 | Low | Open redirect on old Vercel host | Fixed | `proxy.ts` and the planning route strip leading slashes and check the origin. |
| SEC-7 | Low | `/planning/*` unbounded body | Fixed | `MAX_BODY` is 200 MB, checked on the length and counted while it streams (`app/planning/[[...path]]/route.ts`). |
| SEC-8 | Low | Sessions minimal; no second factor | Partly | Sessions end after 14 days idle or 30 days at most, a new sign-in ends the old session, and "Sign out everywhere" exists. **Left: TOTP for the owner and admins** (larger work). |
| SEC-9 | Low | No script-blocking CSP | Partly | `object-src 'none'; base-uri 'self'; form-action 'self'` are set (`next.config.ts`), and planner SVG/XML files are sandboxed. **Left: `script-src`**, which needs a nonce on every page. |
| SEC-10 | Low | Duplicate-file guard trusts client hash | Fixed | The server hashes the file and seals it for the person (`fileSeal` / `sealedFileRef`, `lib/server/importFiles.ts`, `app/report/intakeActions.ts`). |
| SEC-11 | Low | Material reads ignore hidden screens | Fixed | One check, `seesMaterial` (`lib/domain/tabs.ts`): the Material tab, or the 🧱 on a transformers' Plan Tracker the person sees; the 🧱's reads and writes and the assistant's material tools use it (#270). |
| SEC-12 | Low | Export turns link-prefixed text into formula | Fixed | `lib/tracking/excelReport.ts`: only text that matches `LINK_RE` exactly becomes a formula. Any other text stays text. |

## B. Logic (`B-logic.md`)

| ID | Severity | Title (short) | Status | Where / what is left |
|---|---|---|---|---|
| LOG-1 | High | Duplicate-paper check key wrong | Fixed | `LOG_LINE` adds Parts #, MO and BOM (`lib/tracking/intake.ts`). Same paper is found by its server hash. "Record anyway" is per row. |
| LOG-2 | High | Closing / Capacity / Material / Machine plan read deleted tables | Fixed | All four read the engine (D230: `closingFeed`, `capacityFeed`, `cutPlanFeed`, `moMaterial`). Machine plan's part match by name stays a heuristic. |
| LOG-3 | Medium | Attendance counted twice | Fixed | Fixed 10-12 by replacing the recorded row; open again from 16-12 (ADR 0120: each paper its own row, a second photo of one paper added up in silence); since #1277 (ADR 0133) a repeat is asked about (`attRepeat` in `lib/tracking/intake.ts`). |
| LOG-4 | Medium | Undated night paper on wrong day | Fixed | `shiftDay` / `shiftStarted` (`lib/tracking/intake.ts`). A shift that has not started is refused. |
| LOG-5 | Medium | Trace doesn't add up to Plan Tracker | Fixed | Trace lists the engine's own placement (`lib/tracking/placedLog.ts`, `traceFiguresOf`). It still reads emptied old tables (`planOrder`, `handoverEntry`, `masterOrder` in `lib/server/trace.ts` / `lvTrace.ts`), which is harmless. |
| LOG-6 | Medium | TX Delivered / Finished frozen without MTR | Fixed (label) | The Plan Tracker (TR) and the Dashboard name the MTR's last day. The status moves once the hourly MTR sync (D224, PR #182) is live. |
| LOG-7 | Medium | Shot blast estimate breaks the stage chain | Partly | Done: Trace lists each SHB paper on its order, and the Plan Tracker shows unplaced pieces (`txShotPlacement`). **Left: cap SHB at welded**, handed to H5 (`49028-004` Cable Box still weld 4 / SHB 6). |
| LOG-8 | Medium | Two Confirms both recorded | Fixed | The check runs again inside the transaction under `TRACK_LOCK`, one writer per process (`oneWriter`). |
| LOG-9 | Low | Impossible dates silently moved | Fixed | `serialOf` round-trips the calendar day (`lib/tracking/days.ts`, was `views.ts`). The intake refuses "not a day on the calendar". |
| LOG-10 | Low | Dashboard LV line counts USS/PSS only | Not done | Needs an owner ruling (count every LV family, or name the excluded ones). Handed to H5. |
| LOG-11 | Low | Engine mutates shared `PLAN` | Fixed (app side) | The app reads `out.PLAN` (`lib/tracking/plans.ts`). The engine still writes the module `PLAN`; H5 has it on its watch list. |
| LOG-12 | Low | Old recording actions still callable | Fixed | The worklist, lv, handover and photo actions are deleted (D231). |
| LOG-13 | Low | MO in two months: only newer row revised | Fixed | Plan rows are keyed by MO + month (`rowKey`, `lib/tracking/planUpload.ts`). |

## C. Data (`C-data.md`)

| ID | Severity | Title (short) | Status | Where / what is left |
|---|---|---|---|---|
| DATA-1 | High | Backups on the same VPS only | Not done | **Owner action:** turn on Coolify "Save to S3" for `atc-db`, back up `/app/uploads` off-site and test one restore. The steps are in DEPLOY.md. |
| DATA-2 | Medium | Concurrent Confirm recorded twice | Fixed | Same fix as LOG-8 (checked again under the lock). |
| DATA-3 | Medium | Paper Confirm leaves no audit row | Fixed | Every inserted or voided TrackRow gets an `AuditLog` row in the same transaction. The fix / void / put back path is the Log (H4, D223). |
| DATA-4 | Medium | Confirm times out, throws, loses review | Fixed | `CONFIRM_TX` (120 s timeout). `intakeActions.ts` catches the error and keeps the rows ("press Confirm again"). |
| DATA-5 | Medium | Silent fallback to legacy attendance form | Fixed | The `DeptAttendance` form and the weekly fallback are gone. Shifts says so when the engine cannot count the day. |
| DATA-6 | Medium | `db:reset` / seed in the image, no guard | Fixed | `scripts/local-db-only.mjs` refuses unless the database is local and the build is not production. `seed.ts` is deleted. |
| DATA-7 | Medium | Sheet sync / seed reverts app plan changes | Fixed | `saveInputs` takes the lock and refuses when app or edited sheet rows exist. The seed runs only on a truly empty database. |
| DATA-8 | Medium | Migrations in rolling update, no pre-backup | Partly | Only documented (DEPLOY.md: back up by hand before a deploy with a migration, expand/contract, no rollback past a migration). **Left: an automatic dump before `migrate deploy`.** |
| DATA-9 | Medium | Engine runs block the Node process | Partly | Done: what-if runs are cached and shared, and the reviews use the Plan Tracker's run. **Left: run the engine in a worker thread** (larger work). |
| DATA-10 | Low | Pool unconfigured; several clients | Fixed | `lib/db.ts`: `connection_limit` 10, one client per process on `globalThis`, and lock waiters queue in memory (`oneWriter`). |
| DATA-11 | Low | `importedAt` stamp non-monotonic | Fixed | `stampOf` / `nextStamp` take the stamp under the lock, and it always moves forward. |
| DATA-12 | Low | Attendance doubled / overwritten silently | Fixed | A paper's row beside a typed figure, or like another paper's, is asked about (ADR 0133, #1277). A typed save is refused as stale when the figures it saw changed (`saveTypedAttendance`). |
| DATA-13 | Low | Orphan tables and callable dead writers | Fixed (#239, #241) | The writers are gone and restore puts back only tables still in use. The dead modules that read them were removed in #239; 28 tables nothing uses are dropped by migration `20261212090000_drop_unused_tables` (#241). The old app's history tables the assistant still reads as RETIRED stay. |
| DATA-14 | Low | Post-commit side writes | Fixed | The `ImportFile` rows are written in the Confirm transaction. |
| DATA-15 | Low | `migrate-on-build` still migrates | Fixed | `npm run build` no longer migrates (the script is deleted). The container migrates when it starts. |

## D. UI (`D-ui.md`; there is no UI-6)

| ID | Severity | Title (short) | Status | Where / what is left |
|---|---|---|---|---|
| UI-1 | High | LV has no weekly Plan Tracker | Fixed | LV / MB have a Weekly view, and the switch keeps the view. The view stays empty until LV plans carry weeks (D233). |
| UI-2 | High | Texts point to removed pages | Fixed | The strings are swept, and the "recorded on the Floor" words are removed (D231). |
| UI-3 | Medium | AI / reminders link to removed pages | Fixed | The worklist and floor AI tools and the guide are deleted. |
| UI-4 | Medium | Dashboard figures don't open their rows | Fixed | Stage and component cells open the Plan Tracker on that line and stage. Pieces open the Log for the day. |
| UI-5 | Low | Menu ≠ stated menu | Partly | The stale `floor*` nav types are gone. Orders sits under Planning (admin only) and is not reconciled with CLAUDE.md's menu list. No decision row covers this. |
| UI-7 | Low | Material TR-only, never says so | Fixed | The page says LV has no material entries. |
| UI-8 | Medium | Machine plan Remove without confirm | Fixed | Remove asks first. |
| UI-9 | Medium | Invalid fields by red border only | Fixed | Read papers fields have `aria-invalid` and are described by the row's check. |
| UI-10 | Low | Inline errors not announced | Fixed | `role=alert` / `status` on Closing, shift hours and tab load. |
| UI-11 | Low | Closing notes save on blur | Fixed | A note saves on Enter or ✓ only. Leaving the field keeps the draft. |
| UI-12 | Low | No not-found page | Fixed | `app/not-found.tsx`. Optional per-segment `error.tsx` files were not added. |
| UI-13 | Low | Tab state by colour only | Fixed | `aria-pressed` on the Read papers tabs. |
| UI-14 | Medium | Filter announced wrongly | Fixed | `HoverSelect` is a select-only combobox with type-ahead. |
| UI-15 | Medium | Icon-only switches | Fixed | TR / LV, Monthly / Weekly and All / TR / LV show words. Department toggles show short names on touch screens. |
| UI-16 | Medium | Touch targets too small | Fixed | Targets are 24 px everywhere and 40 px on touch. |
| UI-17 | Medium | Control borders under 3:1 | Fixed | `--ctl-border` token at 3:1. |
| UI-18 | Low | One-off text colours under AA | Fixed | Readable ink for line names and links. |
| UI-19 | Medium | Row actions only by right-click | Partly | The TR and LV monthly trackers have a ⋯ button. **Left: the Weekly tracker** (`WeeklyPlanTrackerTable.tsx`) still opens its row menu by context menu only. |
| UI-20 | Medium | AI / inbox windows: no focus trap | Fixed | `trapTab`, and focus returns on close (`FloatDock.tsx`). |
| UI-21 | Low | Context menu keyboard model | Fixed | Arrows and Home / End move through the menu, and focus returns on close. |
| UI-22 | Medium | Information only in `title` tooltips | Partly | A few items moved to visible text (bottleneck legend, disabled reason on tap). About 626 `title=` remain. |
| UI-23 | Low | Dialog unnamed when title is JSX | Fixed | `aria-labelledby` (`Modal.tsx`). |
| UI-24 | Low | Slider, skip link, password toggle | Fixed | `aria-valuetext`, a "Skip to the page" link, and the password toggle is reachable by Tab. |
| UI-25 | High | Row identity lost on narrow screens | Fixed | The BOM column stays pinned below 1024 px (`app/globals.css`). |
| UI-26 | Low | Arabic in user-typed text | Partly | `dir="auto"` on notes. **Left: `lang="ar"`** on the assistant's Arabic answers. |
| UI-27 | Low | Two date formats | Fixed | One format (`formatDate`) on the Dashboard and the weekly registry. |
| UI-28 | Low | Near-duplicate building blocks | Not done | Larger work: fold each family into one component when it is next touched. No decision row. |
| UI-29 | Low | TR vs LV wording drift | Fixed | "BOM" everywhere, and the Delayed table says TR. |
| UI-30 | Medium | Hover prefetches whole pages | Fixed | Prefetch only on a real open or a rest on a choice, three pages at most. |
| UI-31 | Medium | Dead features in tracker bundles | Fixed | Dead editing and the photo reader are deleted (MasterTrackerTable 1560 → 1027 lines). |
| UI-32 | Medium | Trackers render every row | Not done | Row windowing is larger work. No decision row. |
| UI-33 | Low | Orphan files and three.js | Fixed | The files are deleted, and `three` / `@types/three` are removed. |

## E. Tech debt (`E-debt.md`)

| ID | Severity | Title (short) | Status | Where / what is left |
|---|---|---|---|---|
| DEBT-1 | High | Unimported files of removed features | Fixed | Deleted, with three.js. |
| DEBT-2 | High | Old recording chain callable | Fixed | The actions, the 3 API routes and the dead tracker props are deleted. Unused read-only modules remain (see DATA-13). |
| DEBT-3 | High | AI reads removed features / legacy tables | Fixed | The floor and worklist tools are deleted, the old tables are marked retired, and attendance comes from the engine. |
| DEBT-4 | High | Orders offers the removed monthly import | Fixed | Orders imports the weekly delivery plan only. |
| DEBT-5 | Medium | Permission model lists removed screens | Fixed | The keys are gone. Old stored keys are read as nothing. |
| DEBT-6 | Medium | Sheet sync path kept | Fixed | `tracking-sync` and the sheet reader are deleted. |
| DEBT-7 | Medium | Orphan scripts and stale seed | Fixed | The scripts, `seed.ts` and `computeTracker` are deleted. |
| DEBT-8 | Low | 13 Prisma models unused | Fixed (#241) | The unused models (28 with the ones the audit missed, `AiCheck`, `FloorLayout`, `NestRun`, `AutomationRun`…) are out of `schema.prisma` and dropped by `20261212090000_drop_unused_tables`, with the columns that pointed at them. |
| DEBT-9 | High | DEPLOY.md: AI_IMPORTS off | Fixed | DEPLOY.md: `AI_IMPORTS=1` is required. |
| DEBT-10 | Medium | CLAUDE.md contradictions | Fixed | CLAUDE.md rewritten (`ce0ab96`). |
| DEBT-11 | Medium | README / docs describe old app | Fixed | `docs/navigation.md` and the README are rewritten. The `02` / `04` / `18` feature docs are deleted. |
| DEBT-26 | Low | DEPLOY.md inconsistencies | Fixed | Node 22 everywhere and `engines` set. The stale CI and `prod-planner` lines are gone. No decision row. |
| DEBT-12 | Medium | Tests keep removed features alive | Fixed | Deleted with their code. |
| DEBT-13 | Medium | KPI logic outside the engine | Partly | The weekly fallback and `computeTracker` are gone. **Left: the `groupAchievement` fallback**, handed to H5. |
| DEBT-14 | Medium | Two attendance stores | Fixed | The engine is the only path. `DeptAttendance` / `saveDeptAttendance` are gone. |
| DEBT-15 | Low | Repeated helpers | Fixed | One cell-to-number helper and one Excel epoch (`01f165d`). |
| DEBT-16 | Medium | Oversized components | Partly | The trackers shrank (TR 1560 → 1027, LV 877 → 696 lines). There is no shared `TrackerSheet` split, and CloseoutClient, AiChat and aiChart are unchanged. |
| DEBT-17 | Medium | Three spreadsheet libs; exceljs advisories | Fixed | `xlsx` (SheetJS from its CDN) is removed (#240): ExcelJS reads the uploads (`lib/server/workbook.ts`, from a buffer through JSZip, never unzipper) and writes the exports; jszip stays for the report template. `npm ci` needs no CDN. exceljs's unzipper and uuid are moved by overrides, archiver's glob is 15, and zod is 4; 4 advisories wait for Prisma 7. |
| DEBT-18 | Low | Stale `allowScripts` | Fixed | `prisma@6.19.3`. |
| DEBT-19 | Low | Vercel-era build leftovers | Fixed | migrate-on-build is deleted. |
| DEBT-20 | Low | Duplicated Windows launchers | Fixed | Only `start-local.bat` / `stop-local.bat` remain. |
| DEBT-21 | Low | vitest config warning | Fixed | `vitest.config.mts`. |
| DEBT-22 | Medium | plannerApi hides timeouts, double POSTs | Fixed | A timeout has its own message, and accept carries an Idempotency-Key with one retry (`lib/server/plannerApi.ts`). |
| DEBT-23 | Medium | No app–planner version contract | Fixed | Ping names the contract and the build. The app checks it and warns admins on Planning. |
| DEBT-24 | Medium | Committed planner web build unchecked | Fixed | Owner's choice: `web/out` stays committed, and CI checks it against its source with a hash stamp. The v1 static page is gone. |
| DEBT-25 | Low | Planner smaller issues | Partly (#239) | A missing field is a 400, open-folder is refused on the server, Nestbolt is pinned to a commit, and the pools use forkserver. **Left:** `planner/deploy/seed_atc.db`, `planner/Setup.bat` and `Start_App.*` are still committed. `Setup.*` and `Start_App.*` removed in #239 (server only); the seed database stays: the server builds its first database from it. |

## F. AI (`F-ai.md`)

| ID | Severity | Title (short) | Status | Where / what is left |
|---|---|---|---|---|
| AI-1 | Medium | Stopped / failed calls not counted | Fixed | A stopped, timed-out or broken call is charged (`lib/server/ai/meter.ts`). |
| AI-2 | Medium | Paper reads without concurrency guard | Fixed | One read at a time per person, cost reserved first, 4 files at once, page caps. |
| AI-3 | Medium | `query_database` unbounded cells | Fixed | Rows are cut by the database (`left(row_to_json(...), 4001)`). |
| AI-4 | Low/Med | Paper text in later system prompts | Fixed | Earlier rows go in an `<earlier_rows>` data block, not in the system prompt. |
| AI-5 | Low | Confirm re-checks rows partly | Fixed | Confirm types every cell again and runs the checks under the lock (D226). |
| AI-6 | Low | Hidden-screen rule out of date | Fixed | TrackRow closes whole when any of its screens is hidden. `get_production_report` / `get_orders` follow the screens. |
| AI-7 | Low | One-connection AI reader | Fixed | A small reader pool, with a busy answer. |
| AI-8 | Low | Folding rewrites the prefix every question | Fixed | The fold moves four questions at a time. |
| AI-9 | Low | Price table issues | Fixed | Each call is priced at its own model, plus the Haiku long-prompt tier and the Sonnet cache-read price. |
| AI-10 | Low | Retired photo reader reachable | Fixed | The route, the action and the component are deleted. |
| AI-11 | Info | Chats kept forever | Fixed | `AiSettings.chatKeepDays`, set by the owner (0 = keep, the default). |

## Live check (`live-check.md`)

| ID | Severity | Title (short) | Status | Where / what is left |
|---|---|---|---|---|
| LIVE-1 | High | GHCR package public | Partly | Same as SEC-4: the image is clean now. **Owner:** make the package Private. |
| LIVE-2 | Medium | Hydration mismatch on `/` | Fixed | The splash script renders for every visit. |
| LIVE-3 | Medium | Collapsed sidebar links unnamed | Fixed | The links keep their names for screen readers. |
| LIVE-4 | Medium | New account sees everything | Fixed | New accounts start closed (D228). Existing accounts are unchanged, by the owner's choice. |
| LIVE-5 | Low | No "no access" message | Fixed | `/no-access` page. |
| LIVE-6 | Medium | Contrast on stage cells, strip, avatar | Fixed | Contrast tokens fixed. axe on the 22 main screens went from 518 / 445 issues to 0 / 0 (D233). |
| LIVE-7 | Low | Shifts aria / heading issues | Fixed | `aria-current` links, and the downtime view has its own heading. |
| LIVE-8 | Low | `/ai`, `/inbox` no h1; unlabeled textarea | Fixed | Both pages have an h1, and the textarea has a label. |
| LIVE-9 | Low | LV: no Weld card, "bended", empty Week | Fixed | A Weld card when the plans weld, "bent", and the Week column is hidden when empty. |
| LIVE-10 | Low | Bare Next 404 | Fixed | `app/not-found.tsx`. |
| LIVE-11 | Info | `/api/tracking/warm` open | Won't fix | Open by design and low risk: it only warms the cache. |

## Owner actions (code cannot do these)

- **GHCR:** make the `production-control` package Private (GitHub → Packages), then `docker login` on the server with a `read:packages` token (SEC-4, LIVE-1).
- **Off-site backup:** turn on Coolify "Save to S3" for `atc-db`, add an off-site copy of `/app/uploads`, and test one restore (DATA-1).
- **Proxy check:** on the server, confirm that `TRUST_PROXY=1` matches the proxies in front of the app, that Traefik does not set `forwardedHeaders.insecure`, and that port 3000 is not published (SEC-3).
- **Before each deploy that carries a migration:** take a manual backup (Coolify → `atc-db` → Backup now), as DEPLOY.md says (DATA-8).

## Handed to H5 (engine thread; `H5-engine-notes.md`)

- **LOG-7:** cap shot blasting at what the order welded (a RULE PR, a re-taken lock, and `txShotPlacement` changed with it).
- **LOG-10:** the LV line counts USS / PSS only. The owner must first rule: count every LV family, or name the excluded ones.
- **DEBT-13:** the `groupAchievement` fallback (complete / required when an MO has no engine figure). It goes once the engine gives a group figure itself.
- **Watch:** the module `PLAN` is still written by each run, so app code must read `out.PLAN` (LOG-11). `traceFiguresOf` must stay in step with `OrderStage`.

## Not done here, by choice or for size

- SEC-8 TOTP and SEC-9 `script-src` with a nonce.
- DATA-9 engine in a worker thread.
- DATA-8 automatic pre-migration dump.
- UI-22 the remaining `title` tooltips.
- UI-28 building blocks.
- UI-32 row windowing.
- Trace still reads the emptied `planOrder` / `handoverEntry` / `masterOrder` tables. This is harmless: it no longer falls back to the old registry when the engine run fails.
