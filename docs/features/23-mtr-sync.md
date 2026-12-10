# MTR sync — the MTR sheet into the app, every day

The engine's MTR input (TrackRow tab `mtr`: the supply SF01 → PF01, by date, SOI, MSN, product, MTR# and quantity) comes from the sheet **Daily MTR Report SF01 To PF01**, tab **Daily Report MTRs**.
The old planning sheet's `MTR Delivery` tab was `=IMPORTRANGE` of that tab's `A2:L` (row 2 = the header, the MTRs from row 3), and the app read its columns A:J.
Since 09-12 the app's inputs came from a file (the planning sheet's last state), so nothing refreshed them; n8n now calls the app once a day and the app takes the MTR rows again.

## The call
`POST https://atc.bedaaps.tech/api/tracking/mtr-sync` (`app/api/tracking/mtr-sync/route.ts`), header `Authorization: Bearer <MTR_SYNC_TOKEN>`.
No sign-in: `proxy.ts` lets the address through, and the route checks the token (compared as hashes, in constant time; `bearerOk` in `lib/server/scheduler.ts`, as the clock's tick).
- **No body** (or `{}`): the app reads `'Daily Report MTRs'!A2:J` (sheet id in `MTR_SHEET_ID`, else the MTR sheet's) itself with its Google service account (`GOOGLE_SA_KEY`, read-only), unformatted and formatted, and makes each cell as the planning sheet's reading did (`cellOf` in `lib/tracking/sheetInputs.ts`).
  The sheet must be shared with the service account's e-mail (Viewer); until it is, the answer is 502 with that e-mail in `serviceAccount` and in the message.
- **`{ "rows": [[...], ...] }`**: the rows n8n read, `A2:L` (the header row first), **unformatted, dates as serial numbers** (Sheets API `valueRenderOption=UNFORMATTED_VALUE`, `dateTimeRenderOption=SERIAL_NUMBER`).
  The app makes the same rows of them (column A a whole day serial, every other cell as sent, `null` = empty; checked 10-12: both ways gave the same 9,249 rows).

Answer (200): `{ ok: true, source: "sheet" | "body", read, stored, added, changed, removed, written, tookMs }`.
`read` = MTR rows taken, `stored` = the MTR rows held before; `added` / `changed` / `removed` compare row by row (a row's place in the sheet); `written: false` = nothing changed, nothing written.
Errors: `{ ok: false, error, tookMs }` — 401 no or wrong token, 503 `MTR_SYNC_TOKEN` or `GOOGLE_SA_KEY` not set, 400 a body that is not rows, 413 a body over 20 MB, 422 a guard refused, 409 no inputs yet (or an app row among the MTR rows), 502 the sheet could not be read, 500 anything else (details in the server's logs).

## What it writes (`saveMtrRows` in `lib/server/tracking.ts`)
Only the `mtr` rows taken from a sheet (origin `sheet`) are replaced, in one transaction, under the tracking inputs' lock (a paper's Confirm waits for it, and the other way round); no other tab and no app row is touched.
TrackMeta moves: `importedAt` (the report and its cache follow it, and the newest day's run is made again at once), `rows`, `importedBy` = `mtr sync <factory day> <hh:mm>`, `mtrError` cleared; `rd`, `shift` and `source` stay.
Rows equal to the ones held write nothing, so a second run in a row changes nothing.
Both lines' rows are taken, none filtered (the engine reads the MTR rows for the transformers' Delivery; the LV line has nothing in them).

**Guards** (`mtrRefusal` in `lib/tracking/mtrSync.ts`; refused = nothing written, 422):
- the first row must be the MTR sheet's row 2: A:J = Date, Month, SOI#, MSN#, Product Name, Product CODE, MTR#, MTR QTY, MTR Status, MO Number (spacing and case aside), since the engine reads the columns by place;
- no MTR rows at all, or fewer than 80% of the rows held (a filter or a cut range on the sheet);
- column A mostly text (formatted values: the engine counts a supply only on a date serial);
- more than 100,000 rows.

As the planning sheet's reading, a date typed as text in the MTR sheet (424 rows on 10-12, e.g. `17-11-2025`) is kept as text, and the engine leaves that row out.

## Setting it up
1. Coolify → `atc-app` → Environment Variables: `MTR_SYNC_TOKEN` = 32+ random letters, digits, `-` or `_` (e.g. `openssl rand -hex 32`) → Redeploy.
2. Share the MTR sheet with the service account's e-mail (Viewer) — or let n8n read it and send the rows.
3. n8n: a Schedule Trigger (once a day) → HTTP Request `POST https://atc.bedaaps.tech/api/tracking/mtr-sync`, Authentication = Header Auth (name `Authorization`, value `Bearer <MTR_SYNC_TOKEN>`), timeout 5 minutes.
   To send the rows: before it, an HTTP Request with the Google Sheets credential to `GET https://sheets.googleapis.com/v4/spreadsheets/1X1Cj4IuhlEVdzdHcT8M-Aw9D_8mkijqrhwxCYbaUs4c/values/%27Daily%20Report%20MTRs%27!A2%3AL?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`, and send `{ "rows": {{ $json.values }} }` as the JSON body.
   An answer that is not `ok` (any status but 200) should alert someone: nothing was written.

By hand:
```sh
curl -sS -X POST https://atc.bedaaps.tech/api/tracking/mtr-sync -H "Authorization: Bearer $MTR_SYNC_TOKEN"
```
