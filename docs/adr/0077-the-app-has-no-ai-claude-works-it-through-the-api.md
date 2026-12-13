# The app has no AI of its own: Claude works it through the API

Supersedes ADR 0028 (the AI finds a changed plan file's columns). Builds on ADR 0076 (API tokens) and ADR 0061 (changes on cards through the screens' own writes).

Beda 13-12: only he used the assistant inside the app. "شيل ال AI من الابلكيشن وانت تبقى مكانه": the project's Claude, working the app through the API (ADR 0076), takes its place. His cards the same day: no AI at all in the app, the paper photo reader and the plan-file reader included; WhatsApp stays as the way paper photos come in; Claude records the clear rows at once and asks about the rest.

## Decision

1. **No call to a model from the app.** Every place that asked Claude from the server goes: the chat (`/ai`, the side panel, Ask AI), its settings, limits and usage; Read papers' reader; the weekly plan's AI read on Orders; the plan-file column map (ADR 0028); the WhatsApp chat turn.
2. **Record papers is typed.** The papers of the day are kept as before (`uploads/papers`, H4) and shown beside the review; the person types the rows off them, and Confirm records them through the same checks (`lib/server/paperIntake.ts`). A row typed while a paper is open belongs to that paper. A plan file goes in by its layout only; one in another layout is refused with what the reader expected (TX by columns A..Q, LV and MB by their headers). The weekly plan file is imported by its sheet, plan number and first oven day picked by hand.
3. **What the assistant could do, Claude does through the API**: the tools, the `propose_*` cards and their decisions, `runViaAi` and the AI mark in Change history stay, because they are the API (ADR 0076). The factory's paper-reading rules stay with them (`paperReadingRules`, served by `get_recording_lists`).
4. **WhatsApp brings papers, not a chat**: a registered number's photo is kept as a waiting paper and answered at once; Claude picks the waiting papers up on a schedule through the API, records the clear rows and leaves a question on the rest (#592).

## Considered Options

- **Keep the readers on their screens, remove only the chat**: a person could record a photo with no Claude session open. Rejected by Beda: he is the only one recording, and Claude does it through the API.
- **Keep the chat beside the API**: two assistants, two sets of guides and costs, one used by nobody. Rejected.

## Consequences

Recording a paper in the app without Claude means typing it. The AI flag `aiImports` is gone (migration `20261221093000_no_ai_imports_flag`). The chat's tables are dropped once nothing reads them (#593; no manual backup, Beda 13-12 10:04, the nightly backup stands); `AiSettings` keeps the app's own state as `AppState`.
