# AI assistant

**AI assistant** (`/ai`, and the window on every page) — a chat that answers questions from the live data, in Arabic or English, with tables and charts.
It reads, and runs the cutting planner's comparisons and previews (they save nothing in the planner's plans or library, nor in this app): it changes nothing itself — no record, setting, plan, file, message or permission. The one way a change happens is an **approval card** (see below) (`lib/server/ai/tools/types.ts`, `CORE_RULES` in `lib/server/ai/guides/core.ts`).
Asked for a change, it says so and names the screen where the person makes it themselves.
Its SQL runs through `ai_reader`, a read-only database login that cannot see the private tables, nor the tables of a screen hidden from the person.

## Who may use it

**The owner decides** (AI assistant settings, `/admin/ai`, `app/admin/ai/actions.ts`, the owner's alone).
The Claude API key is the server's `ANTHROPIC_API_KEY` setting (`apiKeyOf` in `lib/server/ai/access.ts`), never stored in the database and never sent to a browser.
Without a key the assistant shows to the owner alone; **Test** checks the key with Claude (a free model list) and the read-only login (`testReader`).
A switch opens it to the team (`AiSettings.enabled`); each person is then ticked on their own (`AiAccess`), on the settings page's People tab or on Users & Permissions.
The owner always has it.
`aiDecision` / `aiVisible` in `lib/domain/ai.ts` (pure and tested) decide who may ask now and who sees the button at all; a cap reached still shows the button, and the chat says why it cannot answer (`AI_DENY_TEXT`).

**Caps, in US dollars** (0 = none): the plant's per factory day and per month (`AiSettings.dailyUsd` / `monthlyUsd`), and each person's own (`AiAccess.dailyUsd` / `monthlyUsd`).
The plant's caps hold for the owner too; a person's own do not apply to the owner.
The day counts from the factory day's start (the factory clock), the month from the calendar month's first instant in UTC, as the API bills.
Spend is read off `AiUsage` on every question, so a cap the owner changes holds at once.

## Models and effort

The chat's model and effort are the owner's, the same for everyone (Models tab; `AiSettings.chatModel` / `chatEffort`, `setAiModel`).
The models are Claude Opus 5.5, Sonnet 5.5 and Haiku 5.5 (`AI_MODELS` in `lib/domain/ai.ts`, with their prices); Opus at medium effort until set (`chatPlan` in `lib/domain/aiAnswer.ts`).
Effort is the API's `output_config.effort`: Low, Medium, High, Extra high, Max.
**Steps per question** (`AiSettings.maxCalls`, 4–30, Limits tab) is how many model calls one question may take; extra-high and max effort get half again as many, up to the cap.
Opus and Sonnet are sent with the API's server-side fallback, so a request the model declines is re-run on the model the API recommends.

## One question

**The chat route** (`app/api/ai/chat/route.ts`) answers one question as a stream of JSON lines: `start`, `status`, `step` (a look-up starting, done or failed, with its time and rows), `text` and `done` (cost, time, error).
It checks the login, the question (at most 4,000 characters, `AI_MAX_QUESTION`), the access and caps, and the key before anything is spent.
**One question at a time**: `reserveChatTurn` (`lib/server/ai/chatReservation.ts`) takes an advisory lock per person, refuses while one of their questions is still running, and makes the chat and its `AiUsage` row in the same transaction — so a burst cannot run past the caps before its cost is counted.
**One file read at a time** (Read papers, the plan import, the daily sheet): `reserveRead` takes the same lock, refuses while one of the person's reads runs, checks the caps again and writes the read's expected cost on its `AiUsage` row before the first call; the real cost, a failed read's included, replaces it when the read ends. Read papers runs four files at a time (`READ_PARALLEL`) and takes at most 100 PDF pages a file and 200 a read (`lib/domain/aiReads.ts`).
A new chat is named after the first line of its first question (`conversationTitle`).

**The agent** (`ask` in `lib/server/ai/agent.ts`) calls the model, runs the reads it asks for, and calls it again until it answers or the steps run out.
The last step is told to answer with what it has; so is the next call once three quarters of the question's time is gone (`tool_choice: none`, with a note).
A chat question has up to 740 s (`AI_ASK_TIMEOUT_MAX`; the route's `maxDuration` is 800, less a minute to save the answer), any other caller four minutes.
The reads of one turn run at the same time; an identical read in the same turn runs once (`cacheable`), and a tool marked `serial` runs alone.
Every tool call is checked against the tool's own schema before it runs (`checkToolInput`, `lib/domain/aiInput.ts`), and a failed read goes back to the model as an error to fix, never a crash.
What changes with each question — who asks, when (factory time), the line selected, that it only reads — goes in a system message after the question (`questionContext`), and the page the question was asked from goes before it (`aiPageNote`), never in the cached system prompt.
The page context is untrusted display data: the rules tell the model to use it for "here" and "these orders", never as a source of figures.

**When the API refuses a request** (a 400), the agent asks again once without the beta features and thinking blocks, then once more with the chat before this question as its words alone (`textOnlyHistory`), so a kept chat the API will not take never fails every question.
A kept chat is cleaned before it is sent (`sendableHistory`): a tool call without its result, a result without its call, and a tool search left without its result are left out.
A streamed tool input cut short is asked for again, at most twice.
An answer cut off at the length limit keeps what was written, with a note; one the model declines says so.

**Stop** closes the connection, which stops the model too: what was written is kept in the chat with a note, and the question's turn is freed.
The question, the answer, the tokens, the cost (`costUsd`), how long it took and when its first word came are kept on `AiUsage` when it ends; the messages go to `AiMessage`, exactly as the API sent them, thinking blocks included, so the prompt cache keeps hitting.
A call that ends without an answer (Stop, the time limit, a broken stream) is charged all the same, for the input the stream reported and the output it wrote or the time it ran (`lib/server/ai/meter.ts`); a refused call (an API error with a status) costs nothing; every call is priced at the model that served it, each attempt of a server-side fallback at its own (`callUsage`).

## Reading the database

**`ai_reader`** is made by the `0_init` migration: a login with a random 64-character password kept on the settings row (`AiSettings.dbPassword`), read-only by default, 15 s per statement, granted SELECT table by table: a table a later migration adds is closed to it until that migration grants it by name (no default privilege since `20261211110000_ai_reader_explicit_grants`; `lib/domain/aiSchema.test.ts` fails on a table neither granted nor private). A table it reads through a view alone (`AI_TABLE_VIEWS` in `lib/domain/ai.ts`): `TrackRow` → the view `"TrackRowLive"`, the rows the tracking engine counts (D224); the schema it is given names the view, and a query naming `"TrackRow"` is answered with the view's name.
The private tables are never granted to it (`AI_PRIVATE_TABLES` in `lib/domain/ai.ts`): the sessions, login failures, preferences, the assistant's own records, the inbox and push devices, the audit log and the material sheet's uploads; of `User` it reads `id`, `name` and `active` alone.
`lib/server/ai/reader.ts` keeps a second Prisma client logged in as `ai_reader` (four connections; a query that waits ten seconds for one is told the reader is busy) and runs each query in its own transaction with `SET LOCAL statement_timeout`, so a query cannot lift the limit for the next one.
`prepareSql` takes one SELECT (or WITH … SELECT) only, refuses semicolons, Unicode-escaped names and the functions that hold or change the session (`pg_sleep`, `set_config`, advisory locks, `dblink` …), and wraps it to at most 200 rows (`AI_ROW_LIMIT`), each row its JSON cut by the database at 4,000 characters (`AI_ROW_CHARS`).
The rows go back as `{columns, rowCount, rows}`, cut to 30,000 characters (`formatRows`), with a note when cut.

**A screen hidden from the person closes its tables too** (`AI_TAB_TABLES`, `aiClosedTables` in `lib/server/aiClosedTables.ts`): Close-out, Shifts (with the machine stops and, since attendance lives there, `TrackRow`), the Machine plan and Capacity. `TrackRow` holds every recorded input, so it is closed whole when any screen whose data is in it is hidden (Shifts, Log, either Plan Tracker, the Dashboard); `get_production_report` then leaves the attendance out for someone without Shifts, and `get_orders` reads only the Plan Tracker lines the person sees. A right can close its tables too (`AI_PERM_TABLES`); none does at present (the material history's left with Material, #397).
A query naming a closed table is refused before it runs (`blockedTableIn`), as is any query reaching the catalog, the planner's statistics or the XML and text-search functions that run a query given as text, while anything is closed.
A dedicated tool on a hidden screen is not given to the person at all (`toolsFor`).

## Tools

**One manifest** (`AI_TOOL_GROUPS` in `lib/server/ai/tools/index.ts`): every tool sits in one part of the app — core, planning, planner, floor, material (`AI_DOMAINS` in `lib/domain/aiGuides.ts`) — and every one is a read (the planner's runs included: they write only the planner's own work folders), but for the proposals (`kind: "propose"`), which only prepare an approval card.
`tests/aiToolManifest.test.ts` holds it to its rules: one part a tool, a valid schema, only reads, a short list loaded from the start, and every tool the rules and guides name being one the assistant has.

- **Core**: `query_database` (one SELECT through `ai_reader`), `describe_tables` (up to twelve tables' whole definitions, never a closed one) and `load_guide`.
- **Planning**: `get_tracker_summary` (the monthly Plan Tracker's totals, stage cards and bottlenecks with the screen's own filters and calculations — see `docs/production-control-assistant.md`) and `get_orders` (orders as the tracker computes them, per component and stage, an LV order part by part).
- **Planner** (transformers' cutting planner, over its HTTP API — `lib/server/plannerApi.ts`; on the Planning screen only; LV has no cutting planner yet): `compare_plan_methods` (both plan methods, Batch by model and Fit the nesting (ADR 0067, ADR 0073), × the four nesting methods on the week's demand from Orders, ranked in code by the plant's rules — `lib/domain/plannerAdvice.ts`), `get_compare_result`, `preview_plan` (one method's week or one day of it, with a what-if: urgent order, a day's capacity, a material shortage; with Fit the nesting its sheets a day, `fit`, when the person names a figure, and the plan's own inputs in the same `fit` (ADR 0069): `orders_first` and `oven_days`, an order named by its MO and found among the planner's own order lines, `fitBody`; the preview's `own_inputs` gives their price), `get_plan_preview_result`, `get_planner_plans`, `get_planner_plan` (a built plan, or one day of it), `get_plan_capacity`, `get_plan_nesting`, `get_plan_actuals`, `get_plan_replan` (ADR 0072: whether an accepted Fit-the-nesting plan can be planned again, and what a re-plan moved), `get_planner_backlog`. A run waits for its result until the question's time (`ToolCtx.deadline`) and otherwise returns its id.
- **Capacity** (`lib/server/ai/tools/capacity.ts`, Capacity screen only, both lines): `get_capacity_day` (each stage's day against the daily targets or a what-if mix, the bottleneck, expected output) and `simulate_order_load` (open and what-if orders loaded over N working days: finish days, late, past the horizon). The Capacity screen's own loaders (`lib/server/capacity.ts`); nothing saved.
- **Proposals** (`lib/server/ai/tools/plannerActions.ts`, Planning screen only): `propose_build_plan` (the week plan with one plan method and one nesting method, nested in the same run; Fit the nesting's sheets a day is on the card, and so are its orders first and the oven days typed for the plan, ADR 0069) and `propose_accept_plan` (only a plan the app built whose release check passes in full; the days of a Fit-the-nesting plan that would nest badly are named on the card, and a re-plan's card says the day the plan it re-planned keeps and what moved) and `propose_replan_plan` (ADR 0072: an accepted Fit-the-nesting plan planned again from the recorded production, as the plan page's Re-plan). Each prepares an approval card and changes nothing. TR only: LV panels and meter boxes have no cutting planner yet, so there is nothing to propose for them.

**Approval cards** (`lib/server/ai/actions.ts`, `AiAction` rows, `components/AiActionCard.tsx`): a proposal saves a card (status `proposed`) under the model's call; the chat shows it under the answer with what it changes, and Approve / Reject. A card is valid until the end of the factory day it was made on and only while the data it was made on reads the same (the week's plan in Orders for a build, the plan file for an accept) — else it is `expired` or `stale` and runs nothing. Approved, the app runs the change as the person who taps (their own card only, once; their screens decide; nothing runs while the owner's `actionsPaused` is on). Every card and decision is a line of Change history ("AI action"); what the person decided is told to the assistant once, at their next question in that chat. Production recording from the chat is not here yet: it waits for the app's main workflow (recording per machine card).
- **Shifts & closing**: `get_shift_day` (the day's attendance as the Shifts tab counts it, from the tracking engine) and `get_shift_history` (the Shifts tab); `get_delay_pareto` (lost time by cause); `get_closeout_open_rows`. The worklist, 3D Floor, data-guard and floor-reminder tools went with their screens (D210, D213).

Each dedicated tool reads through the screen's own loader, so its figures are the screen's; a read may come back as `{data, links}`, the links being the app's own addresses of the screens behind it, filtered to those the person may open (`readLinks`).

**Tools on demand**: the model starts each question with the core tools alone (`loaded`) and finds every other one with the API's tool search (BM25; the rest sent with `defer_loading`), so a question carries only the definitions it uses and the cached prefix stays the same.
A chat from before keeps the tools it called loaded, a find of a tool the person no longer has is left out of what is sent, and a turn the API pauses is sent back to carry on.

## Rules, guides and the database index

**The system prompt** holds only what every question needs (`CORE_RULES`, `lib/server/ai/guides/core.ts`): how the assistant works, that it changes nothing itself (a change is a card the person approves), the database, the plant's words, how it answers, sheets and charts.
The detailed rules of each part are in that part's guide (`planning.ts`, `planner.ts`, `floor.ts` in `lib/server/ai/guides/`; the Closing page's rules are in `floor.ts` since the material guide left, #397).
The model reads a guide with `load_guide` before it works in a part, and the first result of a part's tool in a chat brings its guide back with it as well (`contextAfter`).
A guide comes into a chat once and stays; only what the app itself sent counts as read (`appTexts`), never a tag typed in a question or found in the data.

**The database's index** (`lib/server/ai/schema.ts`, `lib/domain/aiSchema.ts`): the system prompt carries each table the assistant may read with what it is in a few words and its columns with their types, built from `prisma/schema.prisma` by `scripts/gen-ai-schema.ts` (`schemaText.generated.ts`, not committed).
A table's whole definition, with the comments that carry the plant's rules and its enums, comes with `describe_tables` or with the first `query_database` that reads it in a chat (up to six tables a round).

**Long chats** (`trimHistory` in `lib/domain/aiHistory.ts`): before a chat is sent back, the big results of the older questions are folded to a note, four questions at a time (`AI_HISTORY_FOLD.foldStep`; the last two at least go in full): a fold edits the history, which loses the cache and the thinking after it, so between two steps the history goes back unchanged; past `AI_HISTORY_FOLD.maxChars` the older turns are squeezed to their question and final answer, and only then the oldest dropped behind a note.
What is kept in the database is never touched, so a chat never has to be left for its length.

## The chat

**The window** (`components/AiPanel.tsx`, `components/AiWorkspace.tsx`): the bar's button opens it docked down the right of the screen, the app moved left of it and its edge dragged to resize; Expand fills the screen with the chats in a sidebar beside it (`components/AiSidebar.tsx`, `lib/domain/aiSidebar.ts`, kept on the browser), and on a phone it is always the whole screen.
It stays open, and an answer keeps coming, while the person moves between pages; the `/ai` page shows the same at full size, with the open chat in its address (`?c=`).
The window's head carries New chat, the chats, and AI settings for the owner; the inbox is a window of its own.
The first time the app is opened on a browser it opens on the assistant's robot for a moment (`components/AiSplash.tsx`).

**Asking** (`components/AiChat.tsx`): an empty chat offers questions for the screen open beside it (`AI_PAGE_SUGGESTIONS`, `suggestionsFor`).
↑ in the empty box brings the last question back.
The microphone dictates through the browser's own speech recognition (`lib/speechInput.ts`, `lib/domain/speech.ts`), in Egyptian Arabic unless the box holds English alone; the button is not shown where the browser has none, and the audio never reaches the app (`microphone=(self)` in `next.config.ts`'s `Permissions-Policy`).

**While it answers**: each look-up shows as a step with its purpose, time and rows, folded once the answer is in; a seconds counter runs while it thinks; Stop keeps what was written.
**Under the answer**: the model, the time, the cost (the owner only), Copy, **Print / PDF**, and Try again after a failure or a stop.
Up to three follow-up questions come in a ```` ```followups ```` block, drawn as chips; what the assistant must ask before it goes on comes in a ```` ```questions ```` block (up to 4 questions, each with up to 6 options, single or multi pick), opened as a pop-up (`components/AiQuestions.tsx`) whose answers go back as the next message.

**The chats** (`components/AiChatList.tsx`, `app/ai/actions.ts`): searched, grouped by when they were last used, pinned ones first; renamed, pinned and deleted by their owner alone — "Select" (or Ctrl/⌘ + click, Shift + click for a run) ticks several at once.
A reopened chat shows each answer with the model that wrote it (`chatTurnsOf`, read off `AiUsage`).

## How it answers

The rules ask for the answer first, then the detail, the cause and up to three actions when asked why or what to do; a self-check before writing (every figure from a tool result, totals that add up, the scope said); and the language of the question — Egyptian Arabic when asked in Arabic.
What the person says about how to answer (the columns, the language, the length) holds for the whole chat; any shape of report or table is made as asked, and a written report is laid out as a document with a `#` title.

**Drawn** by `components/AiMarkdown.tsx` (`lib/domain/aiAnswer.ts`, `lib/domain/aiTable.ts`): a blockquote opening with ⚠️ / ✅ / ❌ / 💡 is a coloured callout; a Markdown table groups its figures' thousands and folds past 15 rows; in an Arabic answer a run of codes is kept as one left-to-right unit (`ltrRuns`).
A ```` ```table ```` block (`lib/domain/aiTableBlock.ts`, `components/AiTableBlock.tsx`) is a sheet as the app's screens draw them — columns grouped under bands in the product colours, a pinned first column, tones and pills on cells, a Total row — with its own Excel export as it prints (`tableSheet`).
A ```` ```chart ```` block (`lib/domain/aiChart.ts`, `components/AiChart.tsx`, `components/AiChartForms.tsx`) draws bar, line, area and combo, pie, KPI cards, Pareto, histogram, scatter, heatmap, progress, funnel, waterfall, Gantt, dumbbell, radar, treemap, gauge, box plot, Sankey, calendar and control chart, each with its numbers as a table and their export.

**Print / PDF** (`components/AiPrint.tsx`, `components/PrintHeader.tsx`, `@page report` in `app/globals.css`) asks for the report's title, then prints the answer alone under the company header with the company art along the foot of every page.
It prints the report itself (`printableOf`): the callouts, notes, scope line and follow-ups stay on screen, and suggestions print only when the question asked for them — the dialog's "What to print" can choose otherwise.
The page is chosen from the tables measured off screen (`lib/domain/aiPrintFit.ts`): a sheet too wide for a portrait page turns it landscape (`@page report-wide`) and is scaled just enough to fit; the dialog's **Page** field (Automatic, Portrait, Landscape) overrides it, except on Safari and iPhone or iPad, which ignore a page's direction.

## Ask AI anywhere

**Right-click** (long-press on a phone) a card, a chart, a figure, a table row or a column header and **Ask AI** opens a new chat with what was clicked as a chip over an empty box (`components/AskAi.tsx`, `lib/aiTarget.ts`, `lib/aiAsk.ts`, `lib/domain/aiExplain.ts`).
The person types what they want to know about it; sent with nothing typed, it asks to have it explained — what it is, what it says now and how it is worked out.
What the screen showed (a row's cells, a chart's numbers, a card's note on how it is counted — `data-ai-title` / `data-ai-about` on a server-rendered card) rides with the question as a hint for the assistant to check with its tools, never as a source of figures.
A row with a menu of its own carries the entry at its foot (`components/ContextMenu.tsx`); the browser's own menu stays in a field, on selected text and on Shift + right-click, and for someone without the assistant.
**A chart's title** (`components/ChartAbout.tsx`) opens a card with the chart's note and **Ask AI about these numbers** on hover, tap or Tab.

## AI assistant settings

`/admin/ai` (`components/AiAdmin.tsx`), the owner's alone: the day's and month's spend across the top, then General (the key's state, **Test**, the switch that opens it to the team, how long chats are kept), Models, Limits (the plant's caps and steps per question), People (who may use it, each one's caps, spend and last question) and Activity (the last 60 questions — who, model, look-ups, tokens, cost, time to the first word and in all, errors, still running).

## Reading a production sheet off a photo

The Plan Tracker's **Read papers** (feature 3, `app/api/report/read/route.ts`, `lib/tracking/intake.ts`) uses the same key, access and caps: up to four photos are read on Claude Opus whatever the chat runs on (`PHOTO_READ_MODEL`), kept on `AiUsage` with their cost ("📷 Production photo read").
The model may not be forced to call a tool (a forced `tool_choice` is a 400 on Opus 5.5), so the read comes back as JSON in the shape `output_config.format` gives (`photoReadFormat` in `lib/domain/photoOutput.ts`).
It only reads; the person checks every row and records them.

## Inbox and push

**The inbox** (`/inbox`, the bell's window `components/InboxPanel.tsx`, `lib/server/inbox.ts`, `lib/server/ai/panel.ts`): what the app sent a person, in two tabs — Alerts (messages) and Reports (the reports written before the assistant became a chat alone).
Nothing delivers to it now: its only sender, the Floor's reminders, went with the Floor (10-12); the bell and the page stay for the next alert.
The lists (`components/InboxView.tsx`) are cut into factory days — Today, Yesterday, then each day by name (`groupByFactoryDay` in `lib/domain/inbox.ts`) — and an item opens on its own with its Markdown and charts, Print / PDF and Remove.
The bell polls the unread count with the newest unread id (`pollInbox`); a new item but a person's own pops up under the bell on any page (`components/InboxAlerts.tsx`, the newest three, one on a phone) with a chime, once, and goes away by itself after a few seconds unless the pointer or the keyboard is on it.

**Web Push** (`lib/server/push.ts`): each device a person turns notifications on for is a `PushSubscription`; the VAPID key pair is made on first use, its private half encrypted at rest (`lib/server/ai/secret.ts`, under `AI_SECRET` or else the database's connection string).
Only the real push services (Google, Mozilla, Apple, Microsoft) are posted to; a device the service says is gone, or that fails ten times in a row, is dropped.
The push is a courtesy on top of the inbox row: a person with no device still finds everything there.

## The app's clock

**What runs on its own** is the hourly housekeeping (`runClock` in `lib/server/clock.ts`, on the ticks of minute 7): read inbox items go after half a year and the rest after a year, the assistant's old files after 14 days, expired sessions, and — only when the owner set "Keep chats for N days" (AI assistant settings → General, `AiSettings.chatKeepDays`, 0 = keep every chat, the default) — the chats nobody used for that long, pinned ones kept, their cost left on `AiUsage`.
On the Hostinger VPS the container's own clock (`scripts/server-clock.mjs`, started by `scripts/docker-start.sh`) posts to `/api/automations/tick` once an hour, at minute 7, with `AUTOMATIONS_TICK_SECRET` as a bearer token (32+ letters, digits, `-` or `_`; checked in constant time by `lib/server/scheduler.ts`).
Without the secret, open pages tick instead (`components/AppClockTicker.tsx`), at most once a minute for the whole plant (`AiSettings.lastTickAt`); once the server's clock runs, the route tells pages they are no longer needed.
The address keeps its old name; the work runs after the answer, signed "The app's clock" (`runAsSystem`).
