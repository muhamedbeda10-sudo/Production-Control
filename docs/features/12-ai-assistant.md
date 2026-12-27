# The assistant beside the pages

On its way since 27-12 (ADR 0142, #1328), in four releases; the first answers questions. The one before it (`/ai`, its window, Ask AI) left the app on 13-12 (#589): `git log -- docs/features/12-ai-assistant.md`.

**From a question to its answer** (`lib/server/assistant/`): `ask` takes it and answers behind the page's back; the page reads how far it is (`GET /api/assistant?ask=`). `asker.ts` asks the model up to ten times. The model asks for rows (`ask_rows`, over `ASK_SETS`), one order (`look_at_order`), a sum or a share (`work_out`), a name (`find`), what the app says of itself (`explain`) or a page's button (`open_page`). What it writes is shown only when `Ledger.faults` finds nothing.

**What it knows of the app** (#1337): `explain` reads the documents of `KNOWN_FILES` (`lib/domain/assistant/known.ts`: the glossary, the rules, the pages, the figures' definitions), the cards over the pages' words (`lib/tracking/explains.ts`), the reports, the paper forms and Setup's tables. There is no second text: what is wrong in an answer is mended in the document it came from.

**Where it is asked**: the address goes with the question (`placeSaid`): the page, its line, day or period, shift and filters, the open order, and each row picked on it as `picked=` in the page's words. The questions that stand ready are `lib/domain/assistant/ready.ts`.

**The panel** (#1330, `components/pages/assistant/`): Hadi's `Assistant` beside every page, its button in the corner; both are loaded apart from the pages and stand only once the relay is set (`connected()`) and the account may ask. `conversation.ts` keeps the open conversation outside the pages, so an answer goes on over a change of page and while the panel is closed. The ticked rows are read off the page's table (`pickedRows.ts`: a table's rows, a phone's cards), so no page hands them over. An answer's orders become links by the names the server gives (`lib/domain/assistant/links.ts`). Under an answer: its sources, the rest of it (`more`), two or three questions that follow. What it cost this month and the limit: Setup, Factory settings, Assistant.

**The Orders and Plans pages' own answers** (#1332): the sets `workedOrders`, `orderWork`, `finishedOrders`, `monthPlans`, `planChanges` and `weekPlan` are the feeds of those pages laid flat (`lib/server/reports/sources.ts`), so the assistant says the figure the page shows. A report may read them too.  An empty cell of a set says what it means there (`none` in `sets.ts`), and "not known" only where nobody knows. The old and the new value of a plan's correction stay inside: an old name stands in no plan to be known by. "Finished, not on the MTR" (`notSupplied`) is no set of the assistant's: it counts otherwise than the Finished page.

**What goes out**: the question with its names behind symbols, the rows of the sets with the columns listed, the page it is asked on. Quantities and days go out as they are.

**What it prepares and the person saves** (#1359, release 2): `CHANGES` (`lib/domain/assistant/changes.ts`) names each change it may prepare and the API's card behind it: a late order's reason, a shift with no production, a machine stop. The model's symbols become the real names (`prepared`, `lib/server/assistant/cards.ts`), the page's own review makes the card with the rights of whoever asked, and it stands under the answer with every field that will be saved. Only the person's press saves it (`decideCard`), by the page's own write, into Change history. Up to five under one answer; a card is offered with its answer or not at all; one made by the API is not pressed here. Each question tells the model what became of the last ten of its talk. What is not in `CHANGES` it cannot do: accounts, rights, rules, targets.

**When it does not answer**, the reason is in `WHY_SAID` (`lib/domain/assistant/answer.ts`). The limit of a month is `AssistantSetup.monthMost`, what was spent `AssistantSpend`.

**The API is not this**: the project's Claude works the app through [the API](api.md) with its own tools and `propose_*` cards (ADR 0076, ADR 0061), and none of it counts on the limit.

**The trial**, before a release that changes its rules, tools or model, on a trial copy: `npm run trial:assistant -- --most 5` asks over a hundred questions, those with a known figure `--times` over; `--dry` costs nothing and compares the sets with the pages.
