# Production-control assistant

Since 13-12 the app has no chat (ADR 0077): these read tools and cards are what the project's Claude and Hermes reach through the API (`docs/features/api.md`); "the chat" below is the API's caller.

The assistant supports decisions by reading the app's live data through its read-only tools — and the cutting planner's comparisons and what-ifs, which save nothing — and answering in the chat (feature 12, `docs/features/12-ai-assistant.md`).
It can review the plan, read output, holds, shifts, machine stops and material, and explain what it finds.
It changes nothing itself. For the cutting planner it can prepare an approval card — build the week plan with a plan method (the nesting is Repeat + fill, the one way), or accept a plan whose release check passes in full — and the change runs only when the person taps Approve, as them, under the app's own permissions. Every other change the person makes on the screen it belongs to.
Recommendations depend on the freshness and completeness of the underlying records.

## Practical daily use

| When | Example request | Review before acting |
| --- | --- | --- |
| Start of shift | «اعملي مراجعة بداية اليوم للخط المختار واقترح أهم 3 أولويات بالأسباب» | Actual output, remaining quantities and holds; any missing data |
| On the monthly tracker | «لخص الخطة حسب الفلاتر اللي قدامي، بالإنجاز والمتبقي» | The scope (line, month, filters) and units the answer states |
| Something looks wrong | «إيه اللي شكله غلط في تسجيلات النهارده؟» | The data guard's findings (`get_data_guard`); correct them on their screens |
| End of day | «قارن الفعلي بالخطة، ووضح المتبقي وأولويات بكرة ونواقص البيانات» | Matching periods, units and recorded production |
| Weekly review | «قارن إنتاج آخر 7 أيام بالفترة اللي قبلها، ورتب أسباب الوقت الضايع» | Comparable workdays, product mix and the delay Pareto (`get_delay_pareto`) |
| Follow-up | «راجع آخر الإجراءات اللي اتفقنا عليها على البيانات الحالية» | Refreshed facts; conversation history alone is not a task register |

These are on-demand reviews in the chat.
An answer can be printed or saved as a PDF from the chat (Print / PDF), and a table block exports to Excel.

## Monthly tracker calculations

`get_tracker_summary` (`lib/server/ai/tools/planning.ts`) shares filtering and card calculations with the screen.
`usePageFilters=true` reads the open monthly tracker's captured filters; explicit tool filters override them.
Another page, the weekly view, or a page of the other line cannot silently supply the monthly scope — the tool refuses and asks for an explicit scope.
The selected line is the default; an explicit line and filters support a broader question.
The tool is closed to a person who does not see that line's Plan Tracker.

TR totals count complete transformer sets; component cards count pieces, reduce in-house targets by OSP, ignore excluded parts, and finish CF at shot blast.
LV totals finish at painting, with the Punching, Bending and Painting stage cards.
TR defaults to all statuses, LV to open, matching the screens.
Totals cover all matching orders; the attention list is bounded (12 by default, `detailLimit` up to 30) and ordered by hold, urgency, then remaining quantity.
A scope with no orders is said to be empty, never finished work.
A progress bottleneck is not evidence of lateness or a root cause; the tool includes no due-date forecast.

## Links to the screens

A read may come back as `{data, links}`: the app's own addresses of the screens behind it (the Plan Tracker, an order on the tracker), filtered to those the person may open.
The model uses them when it links to a screen; it is told not to add source lists or citation anchors to an answer, and never to invent a link or a record id.
When two reads disagree, the answer explains the difference in scope or time rather than picking a convenient number.

## Reference cases

`tests/aiPlanningReference.test.ts` (the unit suite) checks `get_tracker_summary` on 18 reference cases of synthetic data (`tests/fixtures/planning.ts`): TR/LV defaults, months and carryover, search, holds, completion, urgency, LV product/family filters, OSP, excluded components and empty results. Expected totals are fixed reference values, not calculated by the implementation being tested. The model-side evaluations (`npm run ai:eval`, `evals/`) left with the chat (#593): the app calls no model.

## Useful next capabilities

1. **Material and readiness exceptions:** combine missing nesting, holds and aging queues into one reviewed read the person acts on. Reliable material and hold records come first.
2. **Broader evaluation:** add anonymized, reviewed shop-floor questions about the output, shifts, material and holds, with expected figures and clear acceptance criteria.

The assistant cannot replace missing factory measurements or engineering judgement.
