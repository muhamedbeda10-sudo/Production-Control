# The assistant beside the pages writes no figure of its own

Supersedes ADR 0077 (the app has no AI of its own: Claude works it through the API). What stands of it: papers, plan files and plan orders come in through the API's cards or typed, a plan file goes in by its layout, and the API's tools, `propose_*` cards and `runViaAi` stay as they are (ADR 0076, ADR 0061, ADR 0082); the API's gate is the token alone.
Formerly ADR 0028, ADR 0077.

Beda 27-12 (#1328): an assistant in the app "with exactly Nexus's idea", for his account, on Claude Sonnet, at most 50 dollars a month. On 13-12 he had taken the first one out: it cost much, read forty tools' long texts and could write any figure it liked.

## Decision

1. **The model writes no figure and no name.** A figure reaches it with a symbol (`a7=596`) and comes back as `[[a7]]` alone; an order number, a project, a model, a customer or a person reaches it as `O1`, `S1`, `B1`, `C1`, `U1` and nothing else. The app puts the real ones in (`lib/domain/assistant/ledger.ts`). An answer with a digit or a number word of its own, or a symbol nobody gave, is sent back twice and then not shown.
2. **It reads what the reports read.** One tool asks a set of rows, and the sets are the report sources with a list of the columns that may go out (`lib/domain/assistant/sets.ts`); the reports' runner counts and adds, so a figure of the assistant is a figure of the pages. A column that never adds up is refused. What no set answers is asked by one SELECT over a list of production tables (point 7).
3. **A small program alone holds the provider's key**: the relay (`lib/relay/relay.ts`, `scripts/assistant-relay.ts`), the app's image in a container of its own. The app knows its address and a secret they share. It asks one of two models, writes neither key nor question into a log, and sends nothing beside the words. Without it the assistant is "not connected" and the rest of the app does not notice.
4. **Every step is paid for in the app's own count** (`AssistantSpend`): the month's limit is looked at before each step, one question has a limit too, and the provider's own lock stands above both.
5. **A talk only grows, is kept letter for letter, and is its person's alone.** It begins anew after a release that changed the instructions, the tools or the model, or when it grew long. When the records moved, the figures of before are no figures any more, and the model is told so. A talk is gone 30 days after its last question unless pinned.
6. **It prepares, and the person's press saves.** A change is one of the API's own cards on a list (`CHANGES`, `APP_CHANGES`), made by the page's own review with the rights of whoever asked, and saved by their own press, a request of its own. Never: accounts, rights, shift hours, targets, routing, rules and calculations, anything sent outside the app.
7. **One open read (Beda 27-12, "اسمح": any production data, #1384).** One SELECT, worked out by the database. Two locks: the query runs as the role `assistant_reader`, which sees views of the open columns alone (schema `look`, migration `assistant_look`; `LOOK_COLUMNS`), and is read word by word before (`lookCheck.ts`), which refuses what the database cannot know of: a number of the model's own among the columns, a name given back as something else. The same symbols and the same check of the answer stand after it. A new table or column is closed until it stands in a view and in the list.
8. **Files and drawings are described, never coded.** An Excel file is a description of blocks and formulas over names of columns (`madeBook.ts`); the app writes it, works its formulas out for every value of its lists, and links to nothing outside it. A drawing is HTML and SVG on a list of tags, in a frame that runs nothing and fetches nothing (`drawing.ts`). A number in them is a symbol, or one the person said.

## Considered Options

- **The API's forty tools as they are.** Rejected: made for a reader without a limit of money, their answers are long texts with the figures and names in them.
- **The key in the app.** Rejected: every page's code would stand beside it.
- **Check the figures of an answer against what was read, in place of symbols.** Rejected: a right number at the wrong thing passes such a check, and the names would still go out.
- **No AI in the app (ADR 0077).** The way until 27-12. Beda wants to ask where he works.

## Consequences

- A new column or set reaches the model only when it is added to `ASK_SETS`; a name in it is added to `HIDDEN`.
- A name spelt otherwise than in the app, or a person the app does not know, goes out as it was typed. A code that looks like an order number does not.
- A step that was cut off is counted by what the provider said until then, or by a guess that is rather high. A count that the database did not take is lost to the app and stands only at the provider, whose own lock holds.
- Before a release that changes its rules, tools or model: `npm run trial:assistant`, about sixty questions with known answers. One wrong figure stops the release.
- The relay is redeployed by hand when `lib/relay` changes (DEPLOY.md).
