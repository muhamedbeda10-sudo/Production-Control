# The app's API (ADR 0076, #585)

A program outside the browser (a Claude session, a script) works the app as one account, with that account's rights.

## The owner, once

1. **Users** → the account's plug button → *Make a token* (a name, valid 30 / 90 / 365 days) → copy it (shown once). For "all the rights", use an account ticked with all of them (the owner's own works; a separate account, e.g. "Claude", keeps its changes apart in Change history).
2. **Claude's cloud environment** (claude.ai → Project settings → Cloud environment, e.g. "Production-Control (app access)"): its network must allow `atc.bedaaps.tech`; add a **network secret**: host `atc.bedaaps.tech`, header `Authorization`, value `Bearer atc_…`. The session's proxy adds it to every request to the app; the token is never in the repository, a file or a chat.
3. Revoke on the same popup when a token is lost or no longer needed.

## Calls

All answers are JSON; a refusal is `{ error, code }` with its status (401 token, 403 a right or a screen the account lacks, 404 unknown, 400 input, 409 a card that cannot run now (stale, a screen gone), 413 too large, 415 not a photo, 429 over 120 calls a minute, 422 a tool that could not answer). The API is the assistant's tools; the token is the only gate (ADR 0142: no assistant switch, allowance or pause), and the account's screens and rights decide which tools are open to it.

| Call | What |
|---|---|
| `GET /api/v1/me` | the account, its rights, hidden screens, how many tools |
| `GET /api/v1/tools` | the tools open to it: `name`, `kind` (`read` / `propose`), `description`, `input` (JSON Schema) |
| `POST /api/v1/tools/<name>[?line=TR\|LV\|MB]` | run one; body = its input. A read answers `{ ok, text, data, links }` (`data` = `text` read as JSON when it is) |
| `POST /api/v1/files[?name=<file name>]` | a file of the account (body = its bytes): a paper's photo (JPEG, PNG, WebP, GIF; at most 3.9 MB) or the Excel file / PDF a department sent (#684), which `propose_record_papers` / `propose_recording_paper` take as `photo_file_id` and keep as the recording's paper, or a plan's Excel file (.xlsx, #603), which `propose_plan_file` / `propose_weekly_plan` take as `file_id`; answers `fileId`, `kind` (`image` / `excel` / `pdf`), `type`, `bytes`. `name` is the file's name as the card and Change history show it |
| `POST /api/v1/cards/<id>` | `{ "approve": true }` runs a card a `propose_*` call made (only while its data still reads the same); `false` closes it |
| `GET /api/v1/uploads/papers/<name>` | a kept paper (a recording's `files[].url`, `/uploads/papers/<name>`) as the Log opens it: the photo Hermes or a card recorded from (#651). Needs `log.read` or `papers.record` |
| `POST /api/v1/tools/get_day_papers` `{day}` | a day's production with its papers (#673): each recording with who and when, the words it was read from (`text`, sent as `source_text` on `propose_record_papers`), its photos (`photo` = the address above) and its rows |
| card `propose_recording_paper` `{recording_id, photo_file_id?, source_text?}` | keeps a paper's photo and / or words on a recording made before (#677), its rows unchanged; in Change history |
| card `propose_paper_turn` `{recording_id, file_name, turn}` | how far right (0 / 90 / 180 / 270°) a kept photo is turned to read upright (#930); every viewer opens it so; its rows unchanged; in Change history |
| `GET /api/v1/reports/<slug>.xlsx[?day=…&from=…&to=…&shift=…&month=…&line=…]` | a report's Excel file as Reports exports it (ADR 0107, #802): a sheet per page, Excel's own charts, logged in Change history; the old sheet-shaped file `daily.xlsx` is gone (#806, ADR 0113): ask for `production.xlsx?day=` |
| tools `get_report_catalog`, `get_reports {slug?}`, `run_report {slug \| spec, page?, day?, from?, to?, shift?, month?, line?}`; cards `propose_report {slug, spec, title?, position?}`, `propose_report_remove {slug}` | Reports with no release (ADR 0107): the catalogue (guide, sources and columns, link screens, chart forms), the stored reports, a report or a draft run as the screen shows it, then a card to add / change / move / remove a tab. `spec` = the definition as JSON text. Cards need `report.define` (owner) |
| `POST /api/v1/mtr` | the MTR sheet's rows (ADR 0086, #632): `{ "readAt": "<ISO 8601 with zone>", "rows": [[...], ...] }` = `'Daily Report MTRs'!A2:L`, the header row first, unformatted, dates as serial numbers (at most 20 MB); no body = the app reads the sheet itself. The very run n8n's hourly call makes (same checks, same answer, logged on Log › MTR as the API's with the account). Needs `mtr.sync` |
| `GET /api/v1/mtr` | the MTR sync's last 20 runs. Needs `mtr.sync` |

```bash
# a paper photo, then the rows read off it (the card keeps the photo as the recording's paper):
curl -s -X POST https://atc.bedaaps.tech/api/v1/files --data-binary @paper.jpg   # → {"fileId": 42, ...}
# from a Claude session on an environment with the network secret (no token typed):
curl -s https://atc.bedaaps.tech/api/v1/me
curl -s https://atc.bedaaps.tech/api/v1/tools | jq '.tools[].name'
curl -s -X POST https://atc.bedaaps.tech/api/v1/tools/get_log_rows -H 'content-type: application/json' -d '{"from":"2026-12-12"}'
curl -s -X POST https://atc.bedaaps.tech/api/v1/cards/123 -H 'content-type: application/json' -d '{"approve":true}'
```

**A plan's Excel file (#603):** send it to `files` (`?name=` its name), then `propose_plan_file` `{file_id, plan: "TX" | "LV" | "MB", fix?}` = the monthly plan file reviewed and saved into the line's plan (orders added / changed / cancelled; `fix` = the MOs whose model differences are applied; right: that line's plan import key), or `propose_weekly_plan` `{file_id, plan_no, first_oven_day, sheet?, again?}` = the transformers' weekly delivery plan as the Orders Registry imports it (the card is the importer's dry run, Approve imports; an admin with `plans.import`; a file already imported goes in again only with `again`).

**One plan order by hand (#625):** `propose_plan_order` `{plan, mo, qty, month?, reason?, bom?, fg?, soi?, kva?, kv?, type?, remark?, product?, design?, sec?}`: a new order (month like `Dec-2026`, MO, quantity, its model: `bom` for TX, `product` + `fg` for LV / MB), or an order of the list by its MO: its quantity (0 = cancelled), a TX remark, or its model corrected; a cancel or a model corrected needs `reason`. Right: that line's plan import key.

**The plan of the machines (#1465, ADR 0153):** `get_machine_plan` `{machine?, line?, approved_day?}` (with neither, the machines and their load; each job has its `work`, the id the changes take), `propose_machine_queue` `{machine, first: [work…]}` (an empty list = back to the app's order), `propose_machine_move` `{work, from, to}`, `propose_machine_crew` `{machine, day?, night?}`, `propose_machine_day` `{day, as: approve | take_back}`. A card whose machine or day moved since is refused at the press.

**What is asked of the departments (#1345, ADR 0146):** `get_asks` `{line?, mo?, all?}` (each with its id, how it stands and `message`, the words to pass on), `propose_ask` `{line, by, qty?, mo?, component?, department?, words?, again_of?}` (no qty = a plain sentence), `propose_ask_end` `{id, as: done | cancelled | open, reason?}`.

**The Fast Action Meeting sheet (#1443):** read it as the report source `fastAction` (or `reports/fast-action.xlsx?day=`), type on it with `propose_fast_action` `{day, cells: [{row, field, value}]}` (`value` null = back to what the app has; `report.delays`).

**The floor's records (#633, ADR 0087):** `propose_no_production` `{day, shift, dept, line?, on}` (`line` = LV or MB: that line's paper of a department that hands in both; Shifts' tick; the department's shift key), `propose_delay_note` `{day, mo, reason, action?, expected?}` (a Delayed MO on the Management report; `report.delays`), `get_machine_stops` `{day}` then `propose_machine_stop` `{day, machine, start?, end?, end_day?, hours?, shift?, reason_code, note?}` (no clock time on the paper: `hours` + `shift`, no start, Beda 16-12; a stop on the same machine, day and shift as a recorded one, either with no clock time, is answered with the question: send `record_anyway: true` once the person said it is another stop, ADR 0133; the same on the fix and the end) / `propose_stop_end` `{stop_id, end, end_day?}` / `propose_stop_fix` `{stop_id, start?, end?, end_day?, hours?, shift?, reason_code?, note?}` / `propose_stop_delete` `{stop_id, why}` (Shifts' stops; the department's shift key), `propose_closing_rows` `{ids, closeout_mo?, status?, note?}` (Closing; the rows' line Closing key; Cancelled needs a note).

A change is always a card first: call the `propose_*` tool, read its `card` (title, changes, risk), then decide it. Only cards made through the API are decided here. A paper Hermes gets on WhatsApp is recorded like any other: its photo by `POST /api/v1/files`, then `propose_record_papers` with `photo_file_id` (the app has no WhatsApp door, ADR 0113). Every change is in Change history under the account, marked AI.

**The app's own setup (ADR 0080, owner's token only):** `get_accounts` (accounts with their keys, screens, tokens in use, and the catalogue of keys and screens), `get_shift_hours`; cards `propose_account_create`, `propose_account_access` (admin, keys, screens), `propose_account_active`, `propose_account_delete`, `propose_account_password`, `propose_shift_hours` (an admin's token too). The owner's account is never closed, deleted, made no admin or given a password on a card; nobody closes their own; no card makes an owner or an API token. A password sent to a card is hashed as the card is read and never kept as typed: tell it to the person yourself.

```bash
curl -s -X POST https://atc.bedaaps.tech/api/v1/tools/propose_account_create -H 'content-type: application/json' \
  -d '{"email":"sara@example.com","name":"Sara","password":"…","keys":["report.record"],"screens":["tracker","log"]}'
```

**The day's alerts (#628 phase 5; the app has no inbox, Beda 14-12: Hermes sends them on WhatsApp):** `get_alerts` `{}` at 07:00 Riyadh = `{ day, dayOff, alerts: [{tag, title, kind: "alert" | "report", markdown}] }` for the account's lines and screens: the watches (orders at risk, work that stopped, finished not on the MTR), Saturday's summary of last week and Thursday's week so far (the lasers' use and plate left with the planner, ADR 0110). At 10:00, `get_missing_papers` `{}` = the last working day's papers not recorded yet. The app sends nothing and keeps no record of what was sent: the sender sends once a day.
