# MTR sync — the MTR sheet into the app, every hour

The engine's MTR input (TrackRow tab `mtr`: the supply SF01 → PF01, by date, SOI, MSN, product, MTR# and quantity) comes from the sheet **Daily MTR Report SF01 To PF01**, tab **Daily Report MTRs** (row 1 a title, row 2 the header, the MTRs from row 3), read directly.
The old planning sheet's `MTR Delivery` tab was `=IMPORTRANGE` of that tab's `A2:L`; the sync does not use it or the planning sheet at all.
Since 09-12 the app's inputs came from a file (the planning sheet's last state), so nothing refreshed them; n8n now calls the app every hour and the app takes the MTR sheet's changes.

**The one rule (Codex's reviews of PR #182):** after every run taken, the MTR rows the engine counts are exactly the MTR sheet's rows, except the rows of a key the sheet has a row of that the engine cannot count (below: held). A row the sheet no longer has is kept in the database, never deleted, but no longer counted.

## Who calls it now (since 23-12-2026)
A scheduled task of the project's Claude, "مزامنة شيت MTR مع التطبيق", at 06:40, 11:40, 15:40 and 18:40 Riyadh, every day but Friday. Each run reads `'Daily Report MTRs'!A2:J` through Claude's Google Sheets connector (`effectiveValue`: unformatted, dates as serial numbers), notes the time just before the read (`readAt`), and sends the rows to `POST /api/v1/mtr` (below; the run log's source `api`). A run that is not taken tells Beda why; a run that never starts tells nobody.
n8n's workflow "MTR sync hourly" is being switched off, not deleted (still on 23-12 evening): it reads the sheet with a Google consent that lasts 7 days, the last one to 24-12 about 07:38 Riyadh. The app's own read (no body) needs `GOOGLE_SA_KEY`, which is not set on the server.
What follows says "n8n" where it was written for n8n's calls; the checks are the same for every caller.

## The call
`POST https://atc.bedaaps.tech/api/tracking/mtr-sync` (`app/api/tracking/mtr-sync/route.ts`), header `Authorization: Bearer <MTR_SYNC_TOKEN>`.
No sign-in: `proxy.ts` lets the address through, and the route checks the token (compared as hashes, in constant time; `bearerOk` in `lib/server/scheduler.ts`, as the clock's tick).
- **No body** (or `{}`), the normal way: the app reads `'Daily Report MTRs'!A2:J` (sheet id in `MTR_SHEET_ID`, else the MTR sheet's) itself with its Google service account (`GOOGLE_SA_KEY`, read-only), unformatted and formatted, and makes each cell as the planning sheet's reading did (`cellOf` in `lib/tracking/sheetInputs.ts`).
  The sheet must be shared with the service account's e-mail (Viewer); until it is, the answer is 502 with that e-mail in `serviceAccount` and in the message.
  Its read time is the moment the sync's lock is taken, just before the sheet is read.
- **`{ "readAt": "<ISO 8601>", "rows": [[...], ...] }`**, the fallback: the rows n8n read, `A2:L` (the header row first), **unformatted, dates as serial numbers** (Sheets API `valueRenderOption=UNFORMATTED_VALUE`, `dateTimeRenderOption=SERIAL_NUMBER`), and **when it read them** (`readAt`, **required**: a retry sends the first read's time).
  The app makes the same rows of them (column A a whole day serial, every other cell as sent, `null` = empty; checked 10-12: both ways gave the same 9,249 rows).
  `readAt` is read strictly (`isoTimeOf`): a full ISO 8601 time **with its zone**, `2026-12-10T05:00:03Z` or `2026-12-10T08:00:03+03:00` (up to 3 decimals of a second, as the watermark keeps milliseconds). No `readAt`, more than 3 decimals, a number (`0`, a serial), a date with no time, a time with no zone or no seconds, a day or time that does not exist (`2026-02-30`, `24:00`; checked by reading it back), or one more than 5 minutes after the server's clock: 400 `rejected:bad-body`.

**One run at a time, never an older read over a newer one:** a run takes the sync's own lock (`MTR_SYNC_LOCK`, `pg_try_advisory_xact_lock`) **before** it reads the sheet; a second call while one runs gets 409 `rejected:busy` (nothing read, nothing written; the next hour tries again).
Every run taken (written or `unchanged`) moves the watermark `TrackMeta.mtrReadAt` to its read time; a run whose rows were read **at or before** it is refused, 409 `rejected:stale`, nothing written. So a delayed snapshot can never come back over a newer one, even after hours of `unchanged`.

Empty rows are left out. Answer (200):
`{ ok: true, source: "sheet" | "body", result: "ok" | "unchanged", read, stored, added, changed, gone, revived, missing, badQty, textDates, textDatesConverted, datesCorrected, datesSkipped, details, written, tookMs }` (the run's log entry, below).
Not taken: `{ ok: false, result, source, error, tookMs, … }` — 401 no or wrong token, 503 `MTR_SYNC_TOKEN` or `GOOGLE_SA_KEY` not set, 400 a body that is not rows or has no good `readAt`, 413 a body over 20 MB, 422 a guard refused (with the counts known), 409 no inputs yet / a run already going (`busy`) / rows read at or before the last run taken (`stale`), 502 the sheet could not be read, 500 anything else. Nothing is written then.
Error messages (the answer, the run log, the server's log) never carry a raw exception's text: a `GOOGLE_SA_KEY` that is not JSON, or whose key cannot sign, gives a fixed message; Google's answers give their status code and a fixed reason; anything else gives only the error's name and code (`Error E_X (see the server's logs)`), the server's log adding only its stack frames.

## Through the API (ADR 0086, #632)
`POST https://atc.bedaaps.tech/api/v1/mtr` with an account's API token (`Authorization: Bearer atc_…`, the right `mtr.sync` and the Log screen): the same body as n8n's fallback above (`{ readAt, rows }`, or none for the app's own read), the same run (`runMtrSync`, `lib/server/mtrSyncRun.ts`), checks, locks, answer and log; the run is logged with source `api` and the account (`MtrSyncRun.by`), shown on Log › MTR as "the API (Hermes)" (an empty call: "the sheet, asked through the API (Hermes)"). `GET /api/v1/mtr` gives the last 20 runs. Hermes reads the MTR sheet and sends its rows this way; n8n's hourly call stays until Hermes's runs are seen to match it for some days, then n8n is turned off (an owner step).

## Dates typed as text (`mtrDates`, `lib/tracking/mtrSync.ts`; Beda 10-12, option 2)
The engine counts an MTR line only when column A is a date serial. 424 rows of the sheet (10-12) hold their date as text (`17-11-2025`, typed or pasted), 2 of them a blank; before this they were left out.
Each run now makes column A's text a day serial, stored in the row's cells, **before** the guards and the row key (`saveMtrRows`), so both ways in (the app's own read, n8n's rows) get it:
- **read as it is** (`textDatesConverted`): day first, as the factory writes it: `dd-mm-yyyy`, `d-m-yy`, `17-Nov-2025`, `17 November 2025`, `-` `/` `.` or a space between, a weekday before (`Mon 17-11-2025`) (`textDay`); a day that does not exist (`31-02-2026`) is not a date;
- a day read that way is **plausible** when it is not after today + 7 days (the factory day of the run) and not before the earliest plausible date serial of the sheet (03-11-2025 on 10-12), and never before 01-01-2020 (no date serial in that range = 01-01-2020);
- a **date serial is judged the same way**: a number in column A outside that range (e.g. `20261210` typed as a number, read as a serial in the year 57,000) is a typo, corrected or left out by the rules below, never taken as it is; left out, it stays as its text, listed in `skipped`. On 10-12 every date serial of the sheet is in range (03-11-2025 to 10-12-2026), so nothing changes there;
- an implausible one is a typo (e.g. `23-12-2028` dragged down from `23-12-2025`) and is **corrected** (`datesCorrected`) only when that is unambiguous: the other lines of its MTR# all carry one plausible date, or (no other line of its MTR# has one) the nearest dated rows above and below it agree. Only dates as the sheet has them are references, never another correction, so the result does not depend on the order;
- otherwise it is **left out** (`datesSkipped`): the row has no date the engine can count, so its key is **held** (below). A blank or unreadable date is left out too.

Only the sheet and the day decide (no stored state). **Idempotent: same sheet + same day = no writes**: a second run is `unchanged`; the corrections and the rows left out are logged again each run until someone fixes them in the sheet.
A later day can take a row with no change in the sheet, **on purpose** (Codex's third review: a state change as days pass, not drift): a row dated after today + 7 is held (below) while it is; on the first run of the day today + 7 reaches its date it is taken (inserted, revived, or its date changed in place), and that run lists it in `ahead` — `"taken, dated 2026-12-20 (after today, within today + 7)"`. Every row taken that is dated after the run's day is listed so; no run's holds are stored, so the log does not say an earlier run held it (Codex's 4th review: no "released" label without that state). The next run of that day is `unchanged` again.
The date is not in the row key, so a stored row whose text becomes a day is that row **changed in place** (column `A`): the first run after this change updates 418 rows on 10-12 and adds nothing for them (416 + 3 text dates read, less row 195, whose quantity is blank: its key is held, its date waits with it).
A typo that is plausible today stops being a typo on the day today + 7 reaches it: `23-12-2026` (sheet row 717, MTR SF01/INT/00456, really 23-12-2025) is corrected until 16-12-2026, then read as 23-12-2026 (that row changes in place). Fix such cells in the sheet.

On the real data (MTR sheet 10-12, the 09-12 inputs, the engine run locally): the supply per month in the MTR rows rises by 3,067 pieces (418 lines; Nov-25 +97, Dec-25 +678, Feb-26 +1,508, May-26 +784), all dated before tracking started (03-12-2026).
What the app shows does not move: the engine's whole output is the same for every report day since tracking started (03, 08, 09, 10-12; whole day, Day, Night) — Supplied to Area 2 and the MTR tab count the report day only, the weekly plan its own week, and the TX Delivery fill (before tracking: the opening) has no open MO these projects' lines fit (92 projects; the one in the plan, S01134-3, is fully supplied by other lines and these lines carry another model).

## What it writes (`saveMtrRows` in `lib/server/tracking.ts`, the plan in `mtrPlan`, `lib/tracking/mtrSync.ts`)
Only the `mtr` rows taken from a sheet (origin `sheet`, or `sheet-gone`: below), in one transaction, under the sync's lock (taken before the read, above) and, for the write, the tracking inputs' lock (`TRACK_LOCK`: a paper's Confirm, typed attendance, a plan upload and the full inputs import `saveInputs` wait for it, and the other way round; the sheet is read before it is taken, so a slow Google read never holds up a Confirm); no other tab and no app row is touched.

**The row key** (`mtrKeyOf`): `MTR# | SOI# | MSN# | Product Name | Product CODE` (columns G, C, D, E, F, trimmed).
Chosen on the 9,249 rows of 10-12: these five leave only 58 groups with more than one row (split quantities, the same MTR line on two days, 9 groups of fully identical rows), so rows never fold together nor double.
Date and quantity are left out on purpose: they are what gets corrected, and a corrected row is then updated in place (its rowNo kept) when that is unambiguous.
A correction of MTR#, SOI, MSN, product or code is one row gone and one added: the run log lists both.

**Within the rows of one key** (`mtrPlan`, `pairUp`), never a guess:
1. a row the sheet still has exactly is matched to its stored twin (a live one before a gone one): untouched, or revived;
2. the rows left are paired by their cells with the live stored rows left (none: the gone ones, so a row gone long ago never stops its key's live rows being corrected in place) **only when as many are left on each side**, and only a sheet row and a stored row that are each other's one closest (most equal cells; no other row ties) — updated in place, or revived with the new cells;
3. everything else is not paired: the sheet rows left are **inserted**, the live stored rows left are **gone**.

So the rows counted are always the sheet's: stored 10 and 20 under one key, the sheet dropping the 10 and correcting the 20 to 25 (same date or not), gives 25 inserted and both old rows gone: 25 counted (before: 55, then 45, then 35). The log lists the old rows with their cells. A key with more than 10,000 pairs to weigh (rows × rows) is not weighed: twins only, the rest inserted and gone.
In the log a row is named by its key and `#n`, its place among the stored rows of that key (rowNo order, live and gone; a new one: after them).

- a key that is not stored → **inserted**, after the last MTR row (new rows in sheet order);
- a stored row whose cells differ, paired as above → **updated in place** (its rowNo kept, the columns that changed listed);
- a live row the sheet no longer has → **gone**: its origin becomes `sheet-gone`. It stays in the database with its cells (never deleted), the engine no longer counts it, and the run log lists it with its cells. **One rule for every reader of `TrackRow`** (`lib/tracking/inputs.ts`): a Prisma read spreads `COUNTED` (`{ origin: { not: "sheet-gone" } }`), names its origins itself, or says `// every origin:` and why; rows read from a file (the number lock's export, `DEPLOY.md`, which now carries `origin` and `voidedAt`) go through `fromRows` / `counted()`, the same rule, a voided row blank in its place. `tests/trackRowReaders.test.ts` scans the code and fails on a reader that does neither. The assistant's SQL (`ai_reader`) cannot read `TrackRow` nor `MtrSyncRun`: it reads the view `"TrackRowLive"`, the counted rows only (no `sheet-gone`, no voided row; migration `20261211090000_ai_reader_counted_rows`, Codex's 4th review);
- a gone row the sheet has again (its twin, or the one row left of its key, as above) → **revived** in place: origin `sheet` again, its rowNo kept, logged with the cells it had;
- nothing inserted, updated, gone or revived → **no row written** (`unchanged`): only the watermark `mtrReadAt` moves; `importedAt`, the cache and the screens stay as they were.

**A row the engine cannot count is held** (Codex's re-review): a row read whose `MTR QTY` is not a number (`bad`, `8+2`, `20 Lit`, a blank) or that has no date the engine can count after the text dates are read never overwrites anything. Its whole key stays as stored (live rows live and unchanged, gone rows gone), nothing of that key is inserted or made gone, and the row is listed in `held` with its sheet row and why, every run until the sheet is set right. On 10-12: 18 rows held (13 quantities not numbers: `badQty`; 5 dates left out).

The engine reads the MTR rows in rowNo order, and only sums them, except the week plan's (MTR / W49 tab) which fills each MO's due in that order: a row the sheet gets at its bottom (the normal case) lands at the bottom, as before; a row put in between older rows in the sheet lands at the bottom too (its supply is spread after the rows above it).
A write moves TrackMeta: `importedAt`, `rows` (gone rows are still rows), `importedBy` = `mtr sync <factory day> <hh:mm>`, `mtrError` cleared, `mtrReadAt` = when its rows were read; `rd`, `shift` and `source` stay.
Both lines' rows are taken, none filtered (the engine reads the MTR rows for the transformers' Delivery; the LV line has nothing in them).

**After a write** the report follows at once: `saveMtrRows` calls `inputsChanged()` (as every in-app write of the inputs: a paper's Confirm, typed attendance, a plan upload), which drops the tracking cache and, in the server, starts `warmTracking()` straight away: the new rows are loaded and the newest day's run made before any screen asks.
So the Dashboard's **Supplied to Area 2**, the report's MTR tab and the Plan Tracker's TX delivery show the new rows on their next load (`tests/mtrSync.test.ts`, on the real inputs file): every one of these screens is rendered per request (`force-dynamic`) from that cache, and the app keeps no other server cache of them (a screen already open in a browser takes them on its next load, or within the router's 60 s).

**Guards** (`mtrRefusal`; refused = nothing written, 422, `rejected:<reason>`):
- `header`: row 2's header of a column read is not exactly (trimmed) A `Date`, C `SOI#`, D `MSN#`, E `Product Name`, F `Product CODE`, G `MTR#`, H `MTR QTY`, J `MO Number` — the engine reads the columns by place (B `Month` and I `MTR Status` are kept, not read);
- `empty`: no MTR rows at all;
- `below-98pct`: fewer rows than 98% of the **live** MTR rows stored (origin `sheet`; gone rows do not count): a filter, a cut range, rows deleted (the message says how many live rows are not in the sheet);
- `unreadable`: more than 10% of the rows read cannot be counted — no date the engine can count after the text dates are read, or a quantity that is not a number (formatted values sent, a column moved); the message gives both numbers (18 of 9,249 on 10-12);
- `too-many`: more than 100,000 rows.
Other refusals: `bad-body` (400), `too-big` (413), `no-inputs` (409), `busy` (409), `stale` (409), `sheet-moved` (503: the sheet changed between its two reads; the next hour tries again).

## The full inputs import (`saveInputs`)
Since H5 S1 its only caller is the app's first-start seed (the 09-12 file; `npm run tracking:sync` and the planning sheet's read are gone). The MTR rows belong to the sync: by default `saveInputs` **keeps them** (live and gone), the watermark `mtrReadAt` and the MTR flag `mtrError`, and does not take the inputs' own `mtr` rows (so an older snapshot can never wipe the sync's rows; the answer's `mtrKept` counts them).
`replaceMtr` takes the inputs' `mtr` rows instead: every stored sheet MTR row (gone ones too) is replaced by them, and the watermark becomes `mtrReadAt` (when those rows were read), so the next sync must have read the MTR sheet after that. The seed replaces them with no watermark (an empty database has no sync rows).

## The run log (`MtrSyncRun`)
Every run the token lets in is kept, ok, unchanged, refused or failed (a caller without the token is not logged): `logMtrRun` writes it after the sync, outside its transaction, and never throws (a log that cannot be written leaves a line in the server's logs, and the sync's answer as it was).
`GET https://atc.bedaaps.tech/api/tracking/mtr-sync` with the same header gives the last 20, newest first:
```json
{ "ok": true, "runs": [
  { "id": 2, "at": "2026-12-10T05:00:03.120Z", "source": "sheet", "result": "ok", "read": 9249, "stored": 9241, "added": 8, "changed": 418, "gone": 0, "revived": 0, "missing": 0, "badQty": 13, "textDates": 424, "textDatesConverted": 416, "datesCorrected": 3, "datesSkipped": 5, "tookMs": 2140, "message": null,
    "details": { "added": ["SF01/INT/01690 | S01408-1 | 12006E18M15 | Tank | FB-022-12006E18M15 #1", "…"], "changed": [{ "rowNo": 1234, "key": "SF01/INT/00248 | … #1", "cols": ["A"] }, "…"],
      "gone": [], "revived": [],
      "ahead": [],
      "held": [{ "row": 299, "key": "SF01/INT/00345 | S00652-2 & S00930-3 | 14003E11M11 | Core Frame | FB-058-14003E11M11", "why": "MTR QTY '8+2' is not a number" }, "…"],
      "corrected": [{ "row": 719, "mtr": "SF01/INT/00456", "text": "23-12-2028", "used": "2025-12-23", "why": "2028-12-23 is after 2026-12-17; the other lines of SF01/INT/00456 are dated 2025-12-23" }, "…"],
      "skipped": [{ "row": 721, "mtr": "SF01/INT/00457", "text": "23-12-2030", "used": null, "why": "2030-12-23 is after 2026-12-17; no other line of its MTR# is dated, and the rows above and below it differ (2025-12-23 / 2025-12-24)" }, "…"] } },
  { "id": 1, "at": "2026-12-10T04:00:02.877Z", "source": "sheet", "result": "rejected:header", "read": 9241, "stored": 9241, "added": null, "changed": null, "gone": null, "revived": null, "missing": 0, "badQty": 13, "textDates": 424, "textDatesConverted": 416, "datesCorrected": 3, "datesSkipped": 5, "tookMs": 910,
    "message": "The header changed in column G: 'MTR #', expected 'MTR#' (row 2 of the MTR sheet; the engine reads the columns by place).", "details": null }
] }
```
`result`: `ok` (written), `unchanged` (no row to write; the watermark moved), `rejected:<reason>` (a guard or a bad call), `error` (the sheet could not be read, or anything else).
Counts: `stored` the live rows before the run; `gone` live rows made `sheet-gone` by this run, `revived` gone rows live again; `missing` the gone rows after the run (kept, not counted); `badQty` rows read whose quantity is not a number. Lists (50 of each at most): `added`, `changed`, `gone`, `revived`, `held`, `ahead` (rows taken now dated after the run's day, above), `corrected`, `skipped`.
A refused run has `read`, `stored`, `missing`, `badQty` and the date counts when they were known (`added` / `changed` / `gone` / `revived` null: nothing was written); a run stopped before the rows were read has no counts.
`details` lists 50 of each kind at most, except the rows revived with other cells, all listed (their old cells are nowhere else) (`changed`: `{ rowNo, key, cols }`, `gone`: `{ rowNo, key, cells }`, `revived`: `{ rowNo, key, was, cols }` (`was` = the cells it had), `held`: `{ row, key, why }`; `corrected` / `skipped`: `{ row, mtr, text, used, why }`, `row` = the row in the MTR sheet, to fix it there, `used` = the day taken, null = left out); the counts are whole. Each run also leaves one line in the server's logs (Coolify).

## Setting it up
1. Coolify → `atc-app` → Environment Variables: `MTR_SYNC_TOKEN` = 32+ random letters, digits, `-` or `_` (e.g. `openssl rand -hex 32`) → Redeploy (the deploy applies the `MtrSyncRun` and `20261210140000_mtr_sync_gone` migrations).
2. Share the MTR sheet with the service account's e-mail (Viewer) — or let n8n read it and send the rows.
3. n8n: a Schedule Trigger (**every hour**) → HTTP Request `POST https://atc.bedaaps.tech/api/tracking/mtr-sync`, Authentication = Header Auth (name `Authorization`, value `Bearer <MTR_SYNC_TOKEN>`), timeout 5 minutes.
   To send the rows instead: before it, an HTTP Request with the Google Sheets credential to `GET https://sheets.googleapis.com/v4/spreadsheets/1X1Cj4IuhlEVdzdHcT8M-Aw9D_8mkijqrhwxCYbaUs4c/values/%27Daily%20Report%20MTRs%27!A2%3AL?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`, note the time just before it (`{{ $now.toISO() }}`), and send `{ "readAt": "<that time>", "rows": {{ $json.values }} }` as the JSON body.
   An answer that is not `ok` (any status but 200) should alert someone: nothing was written.

By hand:
```sh
curl -sS -X POST https://atc.bedaaps.tech/api/tracking/mtr-sync -H "Authorization: Bearer $MTR_SYNC_TOKEN"
curl -sS https://atc.bedaaps.tech/api/tracking/mtr-sync -H "Authorization: Bearer $MTR_SYNC_TOKEN"
```
