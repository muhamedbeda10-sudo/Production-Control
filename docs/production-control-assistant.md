# Production-control assistant

The assistant supports decisions by reading the app's live data through its read-only tools — and the cutting planner's comparisons and what-ifs, which save nothing — and answering in the chat (feature 12, `docs/features/12-ai-assistant.md`).
It can review the plan, read output, holds, worklists, shifts, machine stops and material, and explain what it finds.
It changes nothing itself. For the cutting planner it can prepare an approval card — build the week plan with a plan and nesting method, or accept a plan whose release check passes in full — and the change runs only when the person taps Approve, as them, under the app's own permissions. Every other change the person makes on the screen it belongs to.
Recommendations depend on the freshness and completeness of the underlying records.

## Practical daily use

| When | Example request | Review before acting |
| --- | --- | --- |
| Start of shift | «اعملي مراجعة بداية اليوم للخط المختار واقترح أهم 3 أولويات بالأسباب» | Actual output, remaining quantities, holds and the worklists; any missing data |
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

## Reference benchmark

`npm run ai:eval` (`vitest.ai-eval.config.ts`, `evals/**/*.eval.ts`) runs two suites on synthetic data, with no database and no API key; CI runs it on every update.
`evals/planning/planning.eval.ts` checks `get_tracker_summary` on 18 reference cases: TR/LV defaults, months and carryover, search, holds, completion, urgency, LV product/family filters, OSP, excluded components and empty results.
Expected totals are fixed reference values, not calculated by the implementation being tested.
`evals/agent/agent.eval.ts` scripts the model's calls, so it measures everything around the model: the figures the tools hand it, a remaining quantity, two months read apart, one BOM's MOs kept apart, a missing order answered as missing, two disagreeing reads both kept, and that a person without a screen cannot read its table through SQL — and that no tool can change anything.
The offline reports leave model accuracy and cost unset: calculation tests do not measure a language model's answers.

An optional live run uses the actual agent, prompt, input validation and read-only summary tool, with synthetic loaders and no database:

```sh
AI_EVAL_LIVE=1 npm run ai:eval
```

Supply `ANTHROPIC_API_KEY` securely in the process environment; never commit it.
Optional settings: `AI_EVAL_MODEL` (an app-supported model), `AI_EVAL_LIMIT` (1–6, default 3), `AI_EVAL_BUDGET_USD` (default 1), and `AI_EVAL_REPORT` (default `/tmp/prod-planner-ai-evaluation.json`).
The budget stops later questions once the estimate reaches it; it is not a hard provider spending cap.
Each question permits up to three model calls and a 60-second deadline.
The live score checks the reference totals and that the read tool was used, and records question latency and estimated token cost from the app's price table, not a provider invoice.
It does not benchmark production database latency, every tool, or unrestricted natural-language quality.

## Useful next capabilities

1. **Material and readiness exceptions:** combine missing nesting, holds and aging queues into one reviewed read the person acts on. Reliable material and hold records come first.
2. **Broader evaluation:** add anonymized, reviewed shop-floor questions about the worklists, shifts, material and holds, with expected figures and clear acceptance criteria.

The assistant cannot replace missing factory measurements or engineering judgement.
