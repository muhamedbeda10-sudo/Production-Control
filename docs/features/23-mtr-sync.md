# MTR sync — the MTR sheet into the app, every hour

The engine's MTR input (TrackRow tab `mtr`: the supply SF01 → PF01, by date, SOI, MSN, product, MTR# and quantity) comes from the sheet **Daily MTR Report SF01 To PF01**, tab **Daily Report MTRs** (row 1 a title, row 2 the header, the MTRs from row 3), read directly.
The old planning sheet's `MTR Delivery` tab was `=IMPORTRANGE` of that tab's `A2:L`; the sync does not use it or the planning sheet at all.
Since 09-12 the app's inputs came from a file (the planning sheet's last state), so nothing refreshed them; n8n now calls the app every hour and the app takes the MTR sheet's changes.

## The call
`POST https://atc.bedaaps.tech/api/tracking/mtr-sync` (`app/api/tracking/mtr-sync/route.ts`), header `Authorization: Bearer <MTR_SYNC_TOKEN>`.
No sign-in: `proxy.ts` lets the address through, and the route checks the token (compared as hashes, in constant time; `bearerOk` in `lib/server/scheduler.ts`, as the clock's tick).
- **No body** (or `{}`), the normal way: the app reads `'Daily Report MTRs'!A2:J` (sheet id in `MTR_SHEET_ID`, else the MTR sheet's) itself with its Google service account (`GOOGLE_SA_KEY`, read-only), unformatted and formatted, and makes each cell as the planning sheet's reading did (`cellOf` in `lib/tracking/sheetInputs.ts`).
  The sheet must be shared with the service account's e-mail (Viewer); until it is, the answer is 502 with that e-mail in `serviceAccount` and in the message.
- **`{ "rows": [[...], ...] }`**, the fallback: the rows n8n read, `A2:L` (the header row first), **unformatted, dates as serial numbers** (Sheets API `valueRenderOption=UNFORMATTED_VALUE`, `dateTimeRenderOption=SERIAL_NUMBER`).
  The app makes the same rows of them (column A a whole day serial, every other cell as sent, `null` = empty; checked 10-12: both ways gave the same 9,249 rows).
  Optional `"readAt": "<ISO 8601>"`: when n8n read those rows (a retry sends the first read's time). Without it the rows count as read when the call arrives; a `readAt` that is not a date, or more than 5 minutes in the future, is a 400.

**One run at a time, never an older read over a newer one** (Codex review of PR #182): a run takes the sync's own lock (`MTR_SYNC_LOCK`, `pg_try_advisory_xact_lock`) **before** it reads the sheet; a second call while one runs gets 409 `rejected:busy` (nothing read, nothing written; the next hour tries again).
A run that writes stores when its rows were read (`TrackMeta.mtrReadAt`: the sheet's read = the call's start, the body's = its `readAt`); rows read before the last run that wrote are refused, 409 `rejected:stale`. A run that changes nothing does not move it.

Empty rows are left out. Answer (200):
`{ ok: true, source: "sheet" | "body", result: "ok" | "unchanged", read, stored, added, changed, missing, textDates, textDatesConverted, datesCorrected, datesSkipped, details, written, tookMs }` (the run's log entry, below).
Not taken: `{ ok: false, result, source, error, tookMs, … }` — 401 no or wrong token, 503 `MTR_SYNC_TOKEN` or `GOOGLE_SA_KEY` not set, 400 a body that is not rows (or a bad `readAt`), 413 a body over 20 MB, 422 a guard refused (with the counts known), 409 no inputs yet / a run already going (`busy`) / rows read before the last run that wrote (`stale`), 502 the sheet could not be read, 500 anything else. Nothing is written then.
Error messages (the answer, the run log, the server's log) never carry a raw exception's text: a `GOOGLE_SA_KEY` that is not JSON, or whose key cannot sign, gives a fixed message; Google's answers give their status code and a fixed reason; anything else gives only the error's name and code (`Error E_X (see the server's logs)`), the server's log adding only its stack frames.

## Dates typed as text (`mtrDates`, `lib/tracking/mtrSync.ts`; Beda 10-12, option 2)
The engine counts an MTR line only when column A is a date serial. 424 rows of the sheet (10-12) hold their date as text (`17-11-2025`, typed or pasted), 2 of them a blank; before this they were left out.
Each run now makes column A's text a day serial, stored in the row's cells, **before** the guards and the row key (`saveMtrRows`), so both ways in (the app's own read, n8n's rows) get it:
- **read as it is** (`textDatesConverted`): day first, as the factory writes it: `dd-mm-yyyy`, `d-m-yy`, `17-Nov-2025`, `17 November 2025`, `-` `/` `.` or a space between, a weekday before (`Mon 17-11-2025`) (`textDay`); a day that does not exist (`31-02-2026`) is not a date;
- a day read that way is **plausible** when it is not after today + 7 days (the factory day of the run) and not before the earliest plausible date serial of the sheet (03-11-2025 on 10-12), and never before 01-01-2020 (no date serial in that range = 01-01-2020);
- a **date serial is judged the same way** (Codex review): a number in column A outside that range (e.g. `20261210` typed as a number, read as a serial in the year 57,000) is a typo, corrected or left out by the rules below, never taken as it is; left out, it is stored as its text, so the engine skips the row, and it is listed in `skipped` (and counted by the `dates-unreadable` guard). On 10-12 every date serial of the sheet is in range (03-11-2025 to 10-12-2026), so nothing changes there;
- an implausible one is a typo (e.g. `23-12-2028` dragged down from `23-12-2025`) and is **corrected** (`datesCorrected`) only when that is unambiguous: the other lines of its MTR# all carry one plausible date, or (no other line of its MTR# has one) the nearest dated rows above and below it agree. Only dates as the sheet has them are references, never another correction, so the result does not depend on the order;
- otherwise it is **left out** (`datesSkipped`), exactly as before: the text stays in column A and the engine skips the row. A blank or unreadable date is left out too.

Only the sheet and the day decide (no stored state): the same sheet gives the same rows every hour, so a second run is `unchanged`; the corrections and the rows left out are logged again each run until someone fixes them in the sheet.
The date is not in the row key, so a stored row whose text becomes a day is that row **changed in place** (column `A`), never a new row beside a missing one: the first run after this change updates the 419 rows on 10-12 (416 + 3) and adds nothing for them.
A typo that is plausible today stops being a typo on the day today + 7 reaches it: `23-12-2026` (sheet row 717, MTR SF01/INT/00456, really 23-12-2025) is corrected until 16-12-2026, then read as 23-12-2026 (that row changes in place). Fix such cells in the sheet.

On the real data (MTR sheet 10-12, the 09-12 inputs, the engine run locally): the supply per month in the MTR rows rises by 3,067 pieces (418 lines; Nov-25 +97, Dec-25 +678, Feb-26 +1,508, May-26 +784), all dated before tracking started (03-12-2026).
What the app shows does not move: the engine's whole output is the same for every report day since tracking started (03, 08, 09, 10-12; whole day, Day, Night) — Supplied to Area 2 and the MTR tab count the report day only, the weekly plan its own week, and the TX Delivery fill (before tracking: the opening) has no open MO these projects' lines fit (92 projects; the one in the plan, S01134-3, is fully supplied by other lines and these lines carry another model).

## What it writes (`saveMtrRows` in `lib/server/tracking.ts`, the plan in `mtrPlan`, `lib/tracking/mtrSync.ts`)
Only the `mtr` rows taken from a sheet (origin `sheet`), in one transaction, under the sync's lock (taken before the read, above) and, for the write, the tracking inputs' lock (`TRACK_LOCK`: a paper's Confirm, typed attendance, a plan upload and the full inputs import `saveInputs` wait for it, and the other way round; the sheet is read before it is taken, so a slow Google read never holds up a Confirm); no other tab and no app row is touched.

**The row key** (`mtrKeyOf`): `MTR# | SOI# | MSN# | Product Name | Product CODE` (columns G, C, D, E, F, trimmed).
Chosen on the 9,249 rows of 10-12: these five leave only 58 groups with more than one row (split quantities, the same MTR line on two days, 9 groups of fully identical rows), so rows never fold together nor double.
Date and quantity are left out on purpose: they are what gets corrected, and with them in the key a corrected row would stay behind as "missing" (kept, so still counted by the engine) beside a new one counted again.
A correction of MTR#, SOI, MSN, product or code does show as one row missing and one added (the old one is kept): the run log lists both.

Within the rows of one key (`mtrPlan`, `pairUp`; Codex review): a row the sheet still has exactly is matched to its stored twin first (untouched). Of the rows left, a sheet row and a stored row are paired (updated) when each is the other's **closest** (most equal cells) and no other row ties with it; this repeats until no such pair is left.
Then, only if the sheet has at least as many rows left as are stored, the rest pair in order (every stored row is overwritten either way); otherwise **nothing more is paired by position**: the sheet rows left are new (inserted) and the stored rows left are missing (kept, counted).
So a stored row is overwritten only when the pairing is unambiguous: stored 10 and 20 under one key, the sheet dropping the 10 and correcting the 20 to 25, gives the 20 updated to 25 and the 10 missing (35 in all, before this 45: the 10 overwritten with 25 and the 20 left behind).
When it is a tie (stored 10 and 20 equal in every other cell, the sheet has one 25) neither is overwritten: the 25 is inserted and both kept as missing, so the key counts more than the sheet until someone looks (the run log lists them).
A key with more than 10,000 pairs to weigh (rows × rows) is not weighed: equal counts pair in order, otherwise none.
So a row removed from among others of its key is the one listed as missing, and a row put in among them is the one inserted, the others untouched.
In the log a row is named by its key and `#n`, its place among the stored rows of that key (rowNo order; a new one: after them).

- a key that is not stored → **inserted**, after the last MTR row (new rows in sheet order);
- a stored key whose cells differ → **updated in place** (its rowNo kept, the columns that changed listed);
- a stored key the sheet no longer has → **kept**, never deleted, counted and listed as **missing**;
- nothing inserted or updated → **nothing written at all** (`unchanged`; TrackMeta, the cache and the screens stay as they were).

The engine reads the MTR rows in rowNo order, and only sums them, except the week plan's (MTR / W49 tab) which fills each MO's due in that order: a row the sheet gets at its bottom (the normal case) lands at the bottom, as before; a row put in between older rows in the sheet lands at the bottom too (its supply is spread after the rows above it).
A write moves TrackMeta: `importedAt`, `rows`, `importedBy` = `mtr sync <factory day> <hh:mm>`, `mtrError` cleared, `mtrReadAt` = when its rows were read; `rd`, `shift` and `source` stay.
Both lines' rows are taken, none filtered (the engine reads the MTR rows for the transformers' Delivery; the LV line has nothing in them).

**After a write** the report follows at once: `saveMtrRows` calls `inputsChanged()` (as every in-app write of the inputs: a paper's Confirm, typed attendance, a plan upload), which drops the tracking cache and, in the server, starts `warmTracking()` straight away: the new rows are loaded and the newest day's run made before any screen asks.
So the Dashboard's **Supplied to Area 2**, the report's MTR tab and the Plan Tracker's TX delivery show the new rows on their next load (`tests/mtrSync.test.ts`, on the real inputs file): every one of these screens is rendered per request (`force-dynamic`) from that cache, and the app keeps no other server cache of them (a screen already open in a browser takes them on its next load, or within the router's 60 s).

**Guards** (`mtrRefusal`; refused = nothing written, 422, `rejected:<reason>`):
- `header`: row 2's header of a column read is not exactly (trimmed) A `Date`, C `SOI#`, D `MSN#`, E `Product Name`, F `Product CODE`, G `MTR#`, H `MTR QTY`, J `MO Number` — the engine reads the columns by place (B `Month` and I `MTR Status` are kept, not read);
- `empty`: no MTR rows at all;
- `below-98pct`: fewer rows than 98% of the MTR rows stored (a filter, a cut range, rows deleted). The stored rows include the ones kept as missing, so once 2% of them are gone from the sheet the sync stops until someone looks (the message says how many are missing);
- `formatted-values`: column H (`MTR QTY`) mostly text (fewer than half of its filled cells numbers): formatted values sent, so no quantity would count (13 text quantities on 10-12, `8+2`, `20 Lit`, …, are taken as they are);
- `dates-unreadable`: more than 10% of the rows still have no date the engine can count after the text dates are read (blank, not a date, an unsettled typo): column A changed (5 rows on 10-12);
- `too-many`: more than 100,000 rows.
Other refusals: `bad-body` (400), `too-big` (413), `no-inputs` (409), `busy` (409), `stale` (409), `sheet-moved` (503: the sheet changed between its two reads; the next hour tries again).

## The run log (`MtrSyncRun`)
Every run the token lets in is kept, ok, unchanged, refused or failed (a caller without the token is not logged): `logMtrRun` writes it after the sync, outside its transaction, and never throws (a log that cannot be written leaves a line in the server's logs, and the sync's answer as it was).
`GET https://atc.bedaaps.tech/api/tracking/mtr-sync` with the same header gives the last 20, newest first:
```json
{ "ok": true, "runs": [
  { "id": 2, "at": "2026-12-10T05:00:03.120Z", "source": "sheet", "result": "ok", "read": 9249, "stored": 9241, "added": 8, "changed": 0, "missing": 0, "textDates": 424, "textDatesConverted": 416, "datesCorrected": 3, "datesSkipped": 5, "tookMs": 2140, "message": null,
    "details": { "added": ["SF01/INT/01690 | S01408-1 | 12006E18M15 | Tank | FB-022-12006E18M15 #1", "…"], "changed": [{ "rowNo": 1234, "key": "SF01/INT/00248 | … #1", "cols": ["A"] }, "…"], "missing": [],
      "corrected": [{ "row": 719, "mtr": "SF01/INT/00456", "text": "23-12-2028", "used": "2025-12-23", "why": "2028-12-23 is after 2026-12-17; the other lines of SF01/INT/00456 are dated 2025-12-23" }, "…"],
      "skipped": [{ "row": 721, "mtr": "SF01/INT/00457", "text": "23-12-2030", "used": null, "why": "2030-12-23 is after 2026-12-17; no other line of its MTR# is dated, and the rows above and below it differ (2025-12-23 / 2025-12-24)" }, "…"] } },
  { "id": 1, "at": "2026-12-10T04:00:02.877Z", "source": "sheet", "result": "rejected:header", "read": 9241, "stored": 9241, "added": null, "changed": null, "missing": 0, "textDates": 424, "textDatesConverted": 416, "datesCorrected": 3, "datesSkipped": 5, "tookMs": 910,
    "message": "The header changed in column G: 'MTR #', expected 'MTR#' (row 2 of the MTR sheet; the engine reads the columns by place).", "details": null }
] }
```
`result`: `ok` (written), `unchanged` (nothing to write), `rejected:<reason>` (a guard or a bad call), `error` (the sheet could not be read, or anything else).
A refused run has `read`, `stored`, `missing` and the date counts when they were known (`added` / `changed` null: nothing was written); a run stopped before the rows were read has no counts.
`details` lists 50 of each kind at most (`changed`: `{ rowNo, key, cols }`, `missing`: `{ rowNo, key }`; `corrected` / `skipped`: `{ row, mtr, text, used, why }`, `row` = the row in the MTR sheet, to fix it there, `used` = the day taken, null = left out); the counts are whole. Each run also leaves one line in the server's logs (Coolify).

## Setting it up
1. Coolify → `atc-app` → Environment Variables: `MTR_SYNC_TOKEN` = 32+ random letters, digits, `-` or `_` (e.g. `openssl rand -hex 32`) → Redeploy (the deploy applies the `MtrSyncRun` and `TrackMeta.mtrReadAt` migrations).
2. Share the MTR sheet with the service account's e-mail (Viewer) — or let n8n read it and send the rows.
3. n8n: a Schedule Trigger (**every hour**) → HTTP Request `POST https://atc.bedaaps.tech/api/tracking/mtr-sync`, Authentication = Header Auth (name `Authorization`, value `Bearer <MTR_SYNC_TOKEN>`), timeout 5 minutes.
   To send the rows instead: before it, an HTTP Request with the Google Sheets credential to `GET https://sheets.googleapis.com/v4/spreadsheets/1X1Cj4IuhlEVdzdHcT8M-Aw9D_8mkijqrhwxCYbaUs4c/values/%27Daily%20Report%20MTRs%27!A2%3AL?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`, and send `{ "rows": {{ $json.values }} }` as the JSON body.
   An answer that is not `ok` (any status but 200) should alert someone: nothing was written.

By hand:
```sh
curl -sS -X POST https://atc.bedaaps.tech/api/tracking/mtr-sync -H "Authorization: Bearer $MTR_SYNC_TOKEN"
curl -sS https://atc.bedaaps.tech/api/tracking/mtr-sync -H "Authorization: Bearer $MTR_SYNC_TOKEN"
```
