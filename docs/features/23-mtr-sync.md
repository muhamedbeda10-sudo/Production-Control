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

Empty rows are left out. Answer (200):
`{ ok: true, source: "sheet" | "body", result: "ok" | "unchanged", read, stored, added, changed, missing, textDates, details, written, tookMs }` (the run's log entry, below).
Not taken: `{ ok: false, result, source, error, tookMs, … }` — 401 no or wrong token, 503 `MTR_SYNC_TOKEN` or `GOOGLE_SA_KEY` not set, 400 a body that is not rows, 413 a body over 20 MB, 422 a guard refused (with the counts known), 409 no inputs yet, 502 the sheet could not be read, 500 anything else (details in the server's logs). Nothing is written then.

## What it writes (`saveMtrRows` in `lib/server/tracking.ts`, the plan in `mtrPlan`, `lib/tracking/mtrSync.ts`)
Only the `mtr` rows taken from a sheet (origin `sheet`), in one transaction, under the tracking inputs' lock (a paper's Confirm waits for it, and the other way round); no other tab and no app row is touched.

**The row key** (`mtrKeyOf`): `MTR# | SOI# | MSN# | Product Name | Product CODE` (columns G, C, D, E, F, trimmed).
Chosen on the 9,249 rows of 10-12: these five leave only 58 groups with more than one row (split quantities, the same MTR line on two days, 9 groups of fully identical rows), so rows never fold together nor double.
Date and quantity are left out on purpose: they are what gets corrected, and with them in the key a corrected row would stay behind as "missing" (kept, so still counted by the engine) beside a new one counted again.
A correction of MTR#, SOI, MSN, product or code does show as one row missing and one added (the old one is kept): the run log lists both.

Within the rows of one key (`mtrPlan`): a row the sheet still has exactly is matched to its stored twin first (untouched); the rows left pair up in order (sheet order with rowNo order: updated); what is left over is new (read) or missing (stored).
So a row removed from among others of its key is the one listed as missing, and a row put in among them is the one inserted, the others untouched.
In the log a row is named by its key and `#n`, its place among the stored rows of that key (rowNo order; a new one: after them).

- a key that is not stored → **inserted**, after the last MTR row (new rows in sheet order);
- a stored key whose cells differ → **updated in place** (its rowNo kept, the columns that changed listed);
- a stored key the sheet no longer has → **kept**, never deleted, counted and listed as **missing**;
- nothing inserted or updated → **nothing written at all** (`unchanged`; TrackMeta, the cache and the screens stay as they were).

The engine reads the MTR rows in rowNo order, and only sums them, except the week plan's (MTR / W49 tab) which fills each MO's due in that order: a row the sheet gets at its bottom (the normal case) lands at the bottom, as before; a row put in between older rows in the sheet lands at the bottom too (its supply is spread after the rows above it).
A write moves TrackMeta: `importedAt`, `rows`, `importedBy` = `mtr sync <factory day> <hh:mm>`, `mtrError` cleared; `rd`, `shift` and `source` stay.
Both lines' rows are taken, none filtered (the engine reads the MTR rows for the transformers' Delivery; the LV line has nothing in them).

**After a write** the report follows at once: `saveMtrRows` calls `inputsChanged()` (as every in-app write of the inputs: a paper's Confirm, typed attendance, a plan upload), which drops the tracking cache and, in the server, starts `warmTracking()` straight away: the new rows are loaded and the newest day's run made before any screen asks.
So the Dashboard's **Supplied to Area 2**, the report's MTR tab and the Plan Tracker's TX delivery show the new rows on their next load (`tests/mtrSync.test.ts`, on the real inputs file): every one of these screens is rendered per request (`force-dynamic`) from that cache, and the app keeps no other server cache of them (a screen already open in a browser takes them on its next load, or within the router's 60 s).

**Guards** (`mtrRefusal`; refused = nothing written, 422, `rejected:<reason>`):
- `header`: row 2's header of a column read is not exactly (trimmed) A `Date`, C `SOI#`, D `MSN#`, E `Product Name`, F `Product CODE`, G `MTR#`, H `MTR QTY`, J `MO Number` — the engine reads the columns by place (B `Month` and I `MTR Status` are kept, not read);
- `empty`: no MTR rows at all;
- `below-98pct`: fewer rows than 98% of the MTR rows stored (a filter, a cut range, rows deleted). The stored rows include the ones kept as missing, so once 2% of them are gone from the sheet the sync stops until someone looks (the message says how many are missing);
- `dates-as-text`: column A mostly text (formatted values: the engine counts a supply only on a date serial);
- `too-many`: more than 100,000 rows.
Other refusals: `bad-body` (400), `too-big` (413), `no-inputs` (409), `sheet-moved` (503: the sheet changed between its two reads; the next hour tries again).

A date typed as text in the MTR sheet (424 rows on 10-12, e.g. `17-11-2025`, 2 of them a blank) is kept as it is, and the engine leaves that row out, as it always did (Beda's decision on these rows is open); each run counts them in `textDates`.

## The run log (`MtrSyncRun`)
Every run the token lets in is kept, ok, unchanged, refused or failed (a caller without the token is not logged): `logMtrRun` writes it after the sync, outside its transaction, and never throws (a log that cannot be written leaves a line in the server's logs, and the sync's answer as it was).
`GET https://atc.bedaaps.tech/api/tracking/mtr-sync` with the same header gives the last 20, newest first:
```json
{ "ok": true, "runs": [
  { "id": 2, "at": "2026-12-10T05:00:03.120Z", "source": "sheet", "result": "ok", "read": 9249, "stored": 9241, "added": 8, "changed": 0, "missing": 0, "textDates": 424, "tookMs": 2140, "message": null,
    "details": { "added": ["SF01/INT/01690 | S01408-1 | 12006E18M15 | Tank | FB-022-12006E18M15 #1", "…"], "changed": [], "missing": [] } },
  { "id": 1, "at": "2026-12-10T04:00:02.877Z", "source": "sheet", "result": "rejected:header", "read": 9241, "stored": 9241, "added": null, "changed": null, "missing": 0, "textDates": 424, "tookMs": 910,
    "message": "The header changed in column G: 'MTR #', expected 'MTR#' (row 2 of the MTR sheet; the engine reads the columns by place).", "details": null }
] }
```
`result`: `ok` (written), `unchanged` (nothing to write), `rejected:<reason>` (a guard or a bad call), `error` (the sheet could not be read, or anything else).
A refused run has `read`, `stored`, `missing` and `textDates` when they were known (`added` / `changed` null: nothing was written); a run stopped before the rows were read has no counts.
`details` lists 50 keys of each kind at most (`changed`: `{ rowNo, key, cols }`, `missing`: `{ rowNo, key }`); the counts are whole. Each run also leaves one line in the server's logs (Coolify).

## Setting it up
1. Coolify → `atc-app` → Environment Variables: `MTR_SYNC_TOKEN` = 32+ random letters, digits, `-` or `_` (e.g. `openssl rand -hex 32`) → Redeploy (the deploy applies the `MtrSyncRun` migration).
2. Share the MTR sheet with the service account's e-mail (Viewer) — or let n8n read it and send the rows.
3. n8n: a Schedule Trigger (**every hour**) → HTTP Request `POST https://atc.bedaaps.tech/api/tracking/mtr-sync`, Authentication = Header Auth (name `Authorization`, value `Bearer <MTR_SYNC_TOKEN>`), timeout 5 minutes.
   To send the rows instead: before it, an HTTP Request with the Google Sheets credential to `GET https://sheets.googleapis.com/v4/spreadsheets/1X1Cj4IuhlEVdzdHcT8M-Aw9D_8mkijqrhwxCYbaUs4c/values/%27Daily%20Report%20MTRs%27!A2%3AL?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`, and send `{ "rows": {{ $json.values }} }` as the JSON body.
   An answer that is not `ok` (any status but 200) should alert someone: nothing was written.

By hand:
```sh
curl -sS -X POST https://atc.bedaaps.tech/api/tracking/mtr-sync -H "Authorization: Bearer $MTR_SYNC_TOKEN"
curl -sS https://atc.bedaaps.tech/api/tracking/mtr-sync -H "Authorization: Bearer $MTR_SYNC_TOKEN"
```
