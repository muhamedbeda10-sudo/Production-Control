# C — Data layer audit (Production-Control, dev head 7491bd0)

Scope: `prisma/schema.prisma`, `prisma/migrations/*` (27), `lib/db.ts`, `lib/server/{tracking,audit,auditActor,auditRestore,errors,importFiles}.ts`,
`app/**/actions.ts` on the live paths (Read papers Confirm, typed attendance, TX plan upload, Shifts, Closing, admin deletes),
`scripts/*`, `package.json`, `Dockerfile`, `scripts/docker-start.sh`, DEPLOY.md / CLAUDE.md / README.md.
Method: finecomb questions 2.1-2.4, facets "Concurrency and interleaving", "Uniqueness and single use", "Conservation and invariants",
"Fallbacks and rarely taken paths", dimensions 18, 20, 23, 25, 26, 29, 31; lang-sql (isolation, transaction state).
Read-only: nothing in the repo was changed. No database was reached (cloud session); live state claims are marked as such.

Context that shapes severity: since 09-12 the app is the only system of record. The live data is `TrackRow` / `TrackMeta`
(plans, log, attendance, MTR as JSON rows), written by three paths only: paper Confirm (`appendAppRows`), typed attendance
(`saveTypedAttendance`), TX plan upload / typed order (`saveTxPlan`); plus the CLI sync `saveInputs`. Most other tables are legacy.

Evidence levels used: **Confirmed (code)** = follows directly from the cited lines; **Reasoned** = interleaving or runtime behaviour
argued from the code, not reproduced; **Documented / unverified** = taken from repo docs, live server state not checked.

---

## DATA-1 — High — Backups live on the same VPS only; the app is now the single source of truth
- **Where:** `DEPLOY.md:162-166` (daily Coolify backup at 02:00 UTC, last 14 kept "on the same server"; S3 is described as an optional
  step), `DEPLOY.md:173` (`/app/uploads` is not in any backup). CLAUDE.md: "The app is the system ... nothing syncs from [the sheet]".
- **What is wrong:** every recorded paper, typed attendance and plan change since 09-12 exists only in `atc-db` on `srv2184387`
  and in dumps on that same disk. The sheet is a sandbox and will not be re-synced (and `tracking-sync` refuses once app rows exist).
- **Failure scenario:** disk failure, a Hostinger incident, a wrong `docker volume rm`, or ransomware on the VPS loses the DB and every
  backup together; up to all production history since 09-12 is gone, with no other copy. Even with the box alive, a bad write at 14:00
  can only be restored to 02:00 that day (RPO up to 24 h; papers recorded since then must be re-read).
- **Recommendation:** enable Coolify "Save to S3" (off-site) now, test one restore; consider WAL archiving / more frequent dumps
  given the 24 h RPO; keep a copy of `/app/uploads` too once H4 starts keeping paper files.
- **Evidence:** Documented / unverified (whether S3 was enabled after the doc was written was not checked; check Coolify → atc-db → Backups).

## DATA-2 — Medium — Same paper confirmed twice concurrently is recorded twice (duplicate check outside the lock)
- **Where:** `app/report/intakeActions.ts:54` (`trackingInputs()` = cached inputs), `:68-72` (`alreadyIn` duplicate check),
  `:75` (`appendAppRows`); `lib/server/tracking.ts:59-69` (the advisory lock only serialises row numbering, it does not re-check).
  No DB constraint can catch it: `TrackRow` is unique only on `(tab, rowNo)` (`schema.prisma:2327-2342`).
- **What is wrong:** classic check-then-act. The "already recorded" test runs on a snapshot before the transaction; the lock taken
  inside `appendAppRows` does not repeat the test on the rows committed meanwhile.
- **Failure scenario:** a supervisor's photo of the day's paper is sent to two clerks (or the same clerk confirms in two tabs). Both
  open Read papers, both press Confirm within the same few seconds. Both `alreadyIn` calls see the pre-write inputs → both pass →
  both append the same Log rows → every figure of that day/shift (achievement, done vs plan, delays) is double-counted. Nobody is
  warned, and there is no in-app way to remove the extra rows (see DATA-3).
- **Recommendation:** inside the `appendAppRows` transaction, after `pg_advisory_xact_lock`, read the `log`/`att` rows of the
  affected days (`tab` + date) and run `alreadyIn` again; abort with the dup indexes (respecting `recordDuplicates`). Optionally key a
  Confirm by the file sha256 set + day + shift as an idempotency key.
- **Evidence:** Reasoned (interleaving follows from the code; not reproduced).

## DATA-3 — Medium — The main recording path leaves no audit row and has no correction path
- **Where:** `lib/db.ts:29` (trigger-audited tables: HandoverEntry, MasterOrder, CloseoutEntry, ... — not `TrackRow`/`TrackMeta`);
  `prisma/migrations/0_init/migration.sql:7195-7315` (triggers only on those tables); `lib/server/tracking.ts:59-70` (paper Confirm:
  `createMany`, no `auditLog` write); `:40-49` (`saveInputs`: deletes and replaces thousands of rows, no audit); compare
  `:104,109,270,279` where typed attendance and plan uploads do write `AuditLog` by hand. Also not audited: `MachineDowntime`
  (`app/shifts/downtimeActions.ts:144` delete), `DeptDayHours`, `ShiftEntry`, `Worker`, `CutPlan*`.
- **What is wrong:** the largest data stream (papers) has provenance columns on the row (`recordedBy/recordedAt/fromFile`) but no
  change history; there is no edit/void path at all (H4 is still "in progress"), so the only correction is hand SQL on the server,
  which would also bypass any history. Restore (`auditRestore.ts`) cannot cover TrackRow.
- **Failure scenario:** a wrong Confirm (wrong day, wrong shift, AI misread) must be fixed by someone in the ATC Server session with
  `DELETE FROM "TrackRow" ...`; afterwards nothing in the app shows that rows existed, who removed them, or what they were. A sync
  run with `--force` (DATA-7) replaces the plan list with no trace.
- **Recommendation:** ship H4 with an AuditLog row per inserted/voided TrackRow (same shape as `saveTypedAttendance`), written in the
  same transaction; add `TrackRow` to the trigger set or keep hand-written audit but make it cover `appendAppRows` and `saveInputs`
  (one summary row with counts at least). Never hard-delete paper rows; void with a flag so `rowNo` citations stay stable.
- **Evidence:** Confirmed (code).

## DATA-4 — Medium — Confirm can time out behind the lock and then throws unhandled; the reviewed rows are lost
- **Where:** `lib/server/tracking.ts:59` (`prisma.$transaction(async ...)` with no options → Prisma defaults maxWait 2 s,
  timeout 5 s), `:61` (`pg_advisory_xact_lock` wait counts against that 5 s); holders of the same lock run up to 60 s
  (`:113` typed attendance, `:286` plan upload); `app/report/intakeActions.ts:42-90` (no try/catch around `trackingInputs`,
  `appendAppRows`); `components/report/ReportIntake.tsx:212-227` (`start(async () => { const res = await recordIntake(...) ...})`,
  no catch).
- **What is wrong:** under contention (a plan upload with many orders, a typed-attendance save of many departments — each row is a
  sequential delete + create + audit insert — or a 2000-row Confirm) a waiting Confirm exceeds 5 s → P2028; also any DB error. The
  server action throws instead of returning `{ ok:false }`, so the error escapes the transition to the route error boundary.
- **Failure scenario:** two clerks confirm large papers at the same time; the second gets a crashed page; the AI read and the manual
  review of maybe hundreds of rows are discarded and must be redone (the AI read costs money and minutes). `userMessage` exists for
  exactly this but is not used here.
- **Recommendation:** give `appendAppRows` explicit `{ timeout: 60_000, maxWait: 10_000 }` like its siblings; wrap the action body in
  try/catch → `{ ok:false, error: userMessage(e, "record the papers") }`; keep the review state on failure.
- **Evidence:** Confirmed (code) for the missing options/catch; Reasoned for the contention timing.

## DATA-5 — Medium — Silent fallback to legacy tables: attendance typed into a table the engine never reads
- **Where:** `app/shifts/page.tsx:51` (`engineShifts(day).catch(() => null)` swallows the error), `:56-60` (engGroups filtered by
  line/section), `:98-99` (`engGroups.length === 0` → old `DeptAttendance` form), `app/shifts/actions.ts:169-210`
  (`saveDeptAttendance` → `writeDeptDay` → `DeptDayHours` / `ShiftEntry`). Same pattern: `app/tracker/page.tsx:118`
  (`engineWeekly(...) ?? getWeeklyPlanTracker(...)` reads the legacy `PlanSchedule`/`HandoverEntry`).
- **What is wrong:** the engine (TrackRow) is the one count, but when the engine run fails (or a section filter leaves no engine rows
  for the line), the page silently shows the pre-09-12 editable form. Saves succeed ("saved") into `DeptDayHours`, which no report
  reads.
- **Failure scenario:** an engine exception on a day (bad input row, OOM) → the Shifts page shows the old form, a supervisor types the
  day's attendance, gets a success, and the Daily Report / manpower figures still show the day as missing; the data sits in a dead
  table. On the weekly view, a tab without the week shows old plans with old numbers as if current.
- **Recommendation:** remove the legacy fallbacks (show an error state instead), or at least make the fallback read-only and say
  "engine unavailable"; log the swallowed error.
- **Evidence:** Confirmed (code) for the fallback and the write target; Reasoned for how often engGroups is empty.

## DATA-6 — Medium — One-command production wipes are shipped in the runtime image with no production guard
- **Where:** `package.json:25` (`"db:reset": "prisma migrate reset --force"`); `scripts/seed.ts:179-185` (one transaction deletes all
  `HandoverEntry`, `PlanSchedule`, `PlanOrder`, `Plan` and **`Settings`**, then recreates Settings from a 2025 workbook);
  `Dockerfile:19-21,29` (`npm prune --omit=dev` keeps `prisma` because it is `devOptional` in `package-lock.json`, and the whole
  `/app` incl. `package.json` is copied into the runtime image, `DATABASE_URL` is the production DB there).
  README.md:17 and DEPLOY.md:70 still tell people to run `npm run seed`.
- **What is wrong:** `docker exec <atc-app> npm run db:reset` (or the same from the ATC Server session, which works next to the
  production DB) drops every table without a prompt (`--force`). Nothing checks `NODE_ENV`, the DB host, or an explicit
  `I_KNOW_THIS_IS_PRODUCTION` flag. Prisma 6.x's AI-agent consent check only covers agent-run invocations, not a human.
- **Failure scenario:** someone following README "Setup" in the server shell, or an agent debugging migrations, runs `db:reset` →
  entire production DB dropped; recovery = last nightly dump (DATA-1).
- **Recommendation:** delete `db:reset` from package.json (or point it at a script that refuses unless the URL host is
  localhost/127.0.0.1 and `NODE_ENV !== "production"`); same guard in `seed.ts`, `setup-balances.mjs`, `import-plan-cli.mjs`;
  drop `package.json` scripts from the runtime image or set `npm_config_ignore_scripts`; fix README/DEPLOY wording.
- **Evidence:** Confirmed (code/config). (Whether anyone would run it is behavioural.)

## DATA-7 — Medium — Sheet sync / first-start seed silently wipes or reverts app-made plan changes; not under the lock, not audited
- **Where:** `lib/server/tracking.ts:37-52` (`saveInputs`: `deleteMany({ OR: [{ origin: "sheet" }, { rowNo: { lt: APP_ROW0 } }] })`
  then `createMany` — no `pg_advisory_xact_lock(TRACK_LOCK)`); `:269` (`saveTxPlan` edits sheet rows **in place**, so their `origin`
  stays `"sheet"` although their content is now the app's); `:277` (new plan orders are app rows *below* `APP_ROW0`);
  `:152-168` (`seedFromSheetFinal`: runs `saveInputs` from the 09-12 file automatically whenever `TrackMeta` id 1 is missing);
  `scripts/tracking-sync.ts:26-30` (`--force` bypasses the app-row guard).
- **What is wrong:** (a) D214/D216/D219/D220 plan orders and every changed quantity live in rows a sync treats as the sheet's; any
  sync (`--force`) or an automatic first-start seed replaces them with the sheet's/09-12 values. (b) `origin` no longer tells which
  rows the app changed. (c) `saveInputs` runs concurrently with Confirm/plan upload without the lock; only the unique index
  `(tab,rowNo)` stops a collision (the sync then fails after up to 120 s). (d) No audit (DATA-3).
- **Failure scenario:** `TrackMeta` row lost (partial restore, someone "resets the meta") → next request auto-seeds the 09-12 sheet:
  all TX plan orders added in the app and all quantity changes since 09-12 revert, papers stay → achievement and "done vs plan"
  silently change for every order, with no history.
- **Recommendation:** make `saveInputs` take `TRACK_LOCK`; mark in-place edits (`origin = "app"` or an `editedAt` column) and have the
  sync refuse when such rows exist; make `seedFromSheetFinal` refuse when `TrackRow` is non-empty (seed only an empty DB); remove or
  hard-gate `--force`.
- **Evidence:** Confirmed (code) for the deletion predicate and the in-place update; Reasoned for the trigger conditions.

## DATA-8 — Medium — Migrations run inside a rolling update, with no pre-migration backup and no schema rollback
- **Where:** `scripts/docker-start.sh:13` (`npx prisma migrate deploy` at container start); `DEPLOY.md:126-129` and
  `.github/workflows/deploy.yml:9-10` (rolling update: the old container keeps serving until the new one is healthy);
  `DEPLOY.md:150-151` (rollback = older image; migrations are not reverted). Backup is nightly only (DATA-1).
- **What is wrong:** the new container migrates the shared DB while the old container (old Prisma client, old column set) is still
  answering; a rollback runs old code on the new schema. Today's migrations are additive, but the announced cleanup of orphan tables
  (DATA-13) and any column drop/rename will be destructive. There is no automatic dump right before `migrate deploy`.
- **Failure scenario:** a migration drops `HandoverEntry.shift` (or a legacy table); during the 1-2 minute overlap the old container
  throws on every page that still selects it; if the new image is then rolled back, the old code fails permanently and the dropped
  data can only come from the 02:00 dump.
- **Recommendation:** expand/contract only (never drop in the same release that stops reading); run `pg_dump` (or a Coolify backup
  via its API) before `migrate deploy` when `prisma migrate status` reports pending migrations; document that rollback past a
  migration is not supported.
- **Evidence:** Confirmed (config); impact Reasoned.

## DATA-9 — Medium — Engine runs block the single Node process; several request paths run it uncached
- **Where:** `lib/server/tracking.ts:303` (`ENG.computeAll` synchronously on the event loop, ~0.5 s per run per the file's own
  comments, `:136-137`, `:447`); uncached runs per request: `:237` (`reviewTxPlan`, every review), `:464-469` (`intakeStageWarnings`:
  up to 3 cached + 3 uncached runs per call, called from the review screen), `:511` (report workbook: 3 runs per day of the month,
  yielding between runs), plus a full reload of all ~20k `TrackRow` JSON rows and a new run on every write (`:77-81`).
  Server: 2 vCPU shared with PostgreSQL, n8n and the planner (DEPLOY.md).
- **What is wrong:** while a run executes, every other request of every user waits (no worker thread). Stage checks on a 3-day review
  block ~1.5 s; each Confirm triggers a reload + run; the report file holds the process for up to 240 s of interleaved work.
- **Failure scenario:** during the morning recording window, a clerk reviewing papers (stage checks), another confirming, and a
  manager opening the Dashboard: pages stall for seconds in bursts; Coolify's 5 s health check (`Dockerfile:43`) can fail under a
  long burst and the container gets restarted mid-write (transactions roll back, but the user sees failures).
- **Recommendation:** move `computeAll` into a `worker_threads` pool (inputs are plain JSON); cache stage-check "before" runs (already
  done) and debounce the "after" runs; keep the report book off the request path (queue + download when ready).
- **Evidence:** Reasoned (timings from the code's own comments; not measured).

## DATA-10 — Low — Connection pool unconfigured; lock waits hold pooled connections; possibly several clients per process
- **Where:** `lib/db.ts:65-68` (no `connection_limit` / `pool_timeout`; Prisma default = 2·CPU+1 = 5 on this VPS unless the
  env URL sets it), `lib/db.ts:110-112` (the client is put on `globalThis` only outside production), while `lib/server/tracking.ts:142-145`
  states that "Next builds the pages, the API routes and the start-up hook as separate bundles, each with its own copy of this file";
  `tracking.ts:113,286` (interactive transactions that may sit in `pg_advisory_xact_lock` up to 60 s, each holding a connection);
  `lib/server/ai/reader.ts:22` (a second client with its own pool).
- **What is wrong:** a few concurrent saves waiting on the lock can take the whole pool; meanwhile every page's `TrackMeta` read waits
  for a connection (P2024 after 10 s). If the comment in tracking.ts is right for db.ts too, production has one pool per bundle,
  multiplying connections against PostgreSQL's limit (shared with n8n/planner).
- **Recommendation:** store the client on `globalThis` in production too (as tracking.ts does for its state); set
  `connection_limit` explicitly in `DATABASE_URL`; acquire the advisory lock with `pg_try_advisory_xact_lock` + retry or keep lock
  holders short.
- **Evidence:** Reasoned / unverified (env URL params and bundle duplication not checked on the server).

## DATA-11 — Low — `TrackMeta.importedAt` is a version stamp taken before the lock (non-monotonic, ms-granular)
- **Where:** `lib/server/tracking.ts:58,90,260` (`const now = new Date()` before `$transaction`; actor lookup, pool wait and lock wait
  happen after), `:69,112,284` (written as `importedAt`), `:176-181` (cache keyed by equality, and a load is cached only if
  `S.cache.at <= h.at`), `:256,263-264` (plan upload's stale check by equality).
- **What is wrong:** two writes can commit in the opposite order of their stamps, or share one millisecond. In one process the cache is
  nulled after each write so it self-heals; across processes (rolling-update overlap, `tracking-sync` script, the hand SQL in
  `scripts/data-changes/*.sql` which use DB `now()`) a container can see a stamp older than its cache and then never cache again
  (each request reloads 20k rows + recomputes) until the next write; equal stamps would make a changed state look unchanged.
- **Recommendation:** use a monotonic `version Int` incremented in the same UPDATE (`version: { increment: 1 }`) as the cache key and
  stale token; keep `importedAt` for display.
- **Evidence:** Reasoned.

## DATA-12 — Low — Attendance can be counted twice / overwritten without notice
- **Where:** `app/report/intakeActions.ts:70` (`recordDuplicates` also lets a second attendance row for the same day+shift+department
  in, although `lib/tracking/intake.ts:347-349` says one row each is counted); `app/shifts/actions.ts:213-231` and
  `components/AttendanceTyping.tsx` (`at={typed.at}` is passed to the form but `saveTypedAtt` takes only `rows`, no stale check) →
  `tracking.ts:99-107` replaces whatever is there.
- **Failure scenario:** a clerk ticks "record them anyway" to push through a re-read production paper that also carries the attendance
  block → that department's manpower is doubled for the day. Two supervisors typing the same department: the later save silently
  replaces the earlier figures (audited, but nobody is told).
- **Recommendation:** never accept duplicate attendance keys (separate the "record anyway" switch to Log rows only); send `at` and refuse
  when `TrackMeta` moved and that department's row changed.
- **Evidence:** Confirmed (code).

## DATA-13 — Low — Orphan tables and still-callable writers to tables nothing reads
- **Where:** schema comment `schema.prisma:703-713` (`FloorLayout`: "nothing reads or writes this table any more"); no app reference to
  `NestRun`, `CutPlanRecord` (grep); legacy-only: `WorklistDateOverride`, `WorklistLineHide`, `WorklistPush`, `WorklistMachine`,
  `RunOrderEntry`, `FloorReminder`, `ProductionLogLine`, `PartRecord`, `HandoverEntry`, `ReturnEntry`, `QueueNote`, `Plan*`,
  `MasterOrder`, `DeptDayHours`/`ShiftEntry`. Server actions still exported and referenced from client bundles:
  `app/worklist/actions.ts` (`recordTrackerTotal`, `recordGroupOutput` via `components/MasterTrackerTable.tsx:18`),
  `components/PhotoOutputReader.tsx` → `app/tracker/photoActions.ts`, `app/lv/actions.ts`, `app/orders/actions.ts`.
  `lib/server/auditRestore.ts:146-185` can still "put back" `HandoverEntry`/`MasterOrder` rows deleted on 09-12.
- **What is wrong:** the UI hides these (e.g. `editableDepts={[]}`, `app/tracker/page.tsx:163-167`), but each exported action is a
  public POST endpoint for anyone with the old permission; writes land in tables the engine ignores, and an admin restore resurrects
  pre-cutover rows into screens that may still read them (Orders page, Trace, AI SQL).
- **Recommendation:** delete the dead actions/components, then drop the tables with an expand/contract migration (DATA-8) after a dump;
  remove HandoverEntry/MasterOrder from `RESTORE_TABLES`.
- **Evidence:** Confirmed (code) for references; reachability of each action by a crafted POST Reasoned.

## DATA-14 — Low — Post-commit side writes outside the transaction
- **Where:** `app/report/intakeActions.ts:79-88` (`noteImport` after `appendAppRows` committed; errors only logged,
  `lib/server/importFiles.ts:62-64`).
- **What is wrong:** if the ImportFile note fails, the rows are recorded but the file is not marked as read, so the "same file read
  twice" warning will not fire next time (the row-level `alreadyIn` check still applies, unless DATA-2's race).
- **Recommendation:** write the ImportFile rows in the same transaction as the TrackRows.
- **Evidence:** Confirmed (code).

## DATA-15 — Low — Vercel-era `migrate-on-build` still migrates whatever DATABASE_URL points at
- **Where:** `package.json:8` (`build` runs `tsx scripts/migrate-on-build.ts`), `lib/domain/buildMigrate.ts:8-10` (VERCEL_ENV unset →
  migrate). The Docker build bypasses it (`Dockerfile:19` uses `npx next build`), so only a local `npm run build` is affected.
- **Failure scenario:** a developer whose `.env` points at a tunnel to the production DB runs `npm run build` on a feature branch →
  that branch's unreviewed migrations are applied to production.
- **Recommendation:** remove migrate-on-build from `build` (migrations belong to container start only).
- **Evidence:** Confirmed (code); exposure limited because atc-db is not published to the internet (DEPLOY.md).

---

## Checked and OK
- `TrackRow (tab,rowNo)` unique index + `pg_advisory_xact_lock(7381001)` serialise row numbering for Confirm, typed attendance and plan
  upload (`tracking.ts:61,92,262`); plan-row renumbering goes through a parking range inside one transaction (`:275-276`).
- TX plan upload has proper optimistic concurrency: the review's `at` is re-checked inside the lock (`tracking.ts:256,263-264`); the
  file reader refuses the same MO twice (`lib/tracking/planUpload.ts:50-62`).
- Typed attendance: replaces every same-key row (paper or typed) in one transaction with a before/after AuditLog row (`tracking.ts:93-112`).
- Hand SQL data changes (`scripts/data-changes/*.sql`) are single transactions with the same advisory lock, precondition checks that
  abort on drift, AuditLog rows and an `importedAt` bump.
- `tracking-sync` refuses when app rows exist unless `--force` (`scripts/tracking-sync.ts:26-30`).
- Hot TrackRow queries are covered by the `(tab,rowNo)` index; AuditLog / AiUsage / search queries are bounded (`take`) and indexed
  (`audit.ts:73-156`, `globalSearch.ts:48-65`).
- No `unstable_cache`/`revalidateTag`; the in-memory engine cache is keyed by `TrackMeta.importedAt`, read on every request and nulled on
  every write, so screens do not show stale numbers after a write in the same process (caveat DATA-11).
- Cascades that would wipe history are guarded: user delete refuses when AiAction/AutomationRun rows exist
  (`app/admin/users/actions.ts:119-128`); worker delete refuses with ShiftEntry rows (`app/admin/workers/actions.ts:150-156`); machines
  are only deactivated (no `machine.delete` in the code).
- Audit actor plumbing (`lib/db.ts`): writes in `$transaction` are stamped via `set_config('app.actor', ..., true)` on the tx connection;
  restore runs under the order lock and re-checks the chain (`auditRestore.ts:93-104`).
- `ai_reader` is a separate read-only role with a per-transaction 15 s statement timeout; Session/User/PushKeys/AiSettings/AuditLog are not
  granted (`0_init` grants), new tables get SELECT through default privileges and none of them is private.
- `userMessage` never passes Prisma/driver text to the user and logs the full error (`lib/server/errors.ts:57-64`).
- All 27 migrations are applied history; destructive ones (drop_team_chat, drop_consumables, clear_ai_chats, ...) were intentional
  feature removals with `IF EXISTS`; nothing pending is destructive.
- Quantities: live data are JSON numbers in `TrackRow.cells`; Float quantity columns (`HandoverEntry.qty`, `MasterOrder.planQty`, ...)
  are legacy-only; no money columns besides informational `costUsd`.
