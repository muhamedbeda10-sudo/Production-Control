# Every new thing, the assistant can do too

Beda, 27-12: whatever is added to the app, the assistant must be able to do. So a feature hands over the five things below
when it is built, not later. It is short work: most of it is what `docs/architecture.md` asks for anyway. What the
assistant is: `docs/features/12-ai-assistant.md`.

## What the feature hands over

1. **What it shows is a plain read.** One `lib/server` function: typed values in (a day, a line, an order), plain rows
   out, no words made for one screen, no JSX. The page and the assistant call the same one. If its figures are new, it
   is also a report source (`lib/domain/reports/sources.ts` + its loader in `lib/server/reports/sources.ts`): title, one
   line of what it holds, each column with its kind. A column with a name of an order, a customer or a person is written
   as one (`mo`, `customer`, ...), since names leave the app as symbols.
2. **What it changes is one write.** One `lib/server` function: typed values in, checked by a schema in `lib/schemas/`,
   rights through the access matrix (`lib/domain/access.ts`), written through `audited()` with its reason. The screen's
   server action calls it and does nothing else. No rule stays in a component or in `app/`.
3. **A look before it is saved.** Where the screen reviews a change (what it was, what it will be, what moves), that
   review is a function of its own beside the write.
4. **A way back.** A recorded row is voided, never deleted. A kept choice (a list, a look, a macro) goes back by saving
   the older one again through the same write. Say in the issue how it is undone.

5. **Its few words.** The person asks the assistant about anything on a page and gets it explained. It reads that from
   three places, so a new thing is said there and nowhere else: a column or a state in `lib/tracking/explains.ts` (what it
   counts, by which rule, from where, what its colour says), a page or a view in `docs/product.md` (what question it
   answers, how a thing is done on it), a new term in `GLOSSARY.md`. Plain words, no names of files or code. One changed
   or taken out has its words changed or taken out in the same commit.

What the feature keeps for a person (macros, card lists, table looks) has one store and one check, and it leaves out what
it does not know instead of failing.

## How it becomes a tool

- **A read:** a report source is enough. Add it to the sets in `lib/domain/assistant/sets.ts` (its columns, when to read
  it, what an empty cell means) and to `OPENS` in `places.ts` (the page a figure opens). A test holds that every set
  names real columns.
- **A change:** a card in `lib/server/ai/tools/` (`ActionDef`: `parse` with the feature's schema, `prepare` with its
  review, `execute` with its write), which the API gets with it. Then one entry in `CHANGES`
  (`lib/domain/assistant/changes.ts`): what it is for in plain words, its fields, the words on the button. The person's
  press saves it.
- **A question to try it with** goes into `scripts/assistant-trial.ts`, with its answer read from the page's own function.
- **A line** in `CHANGELOG.md` says that the assistant can do it.

The thread that builds the feature does 1 to 5 and may add the card. `sets.ts`, `changes.ts` and the trial are done by it
too when the assistant's own thread is closed; while it is open, tell it the function's name and it adds them.

## What stays out

Accounts and rights, rules and calculations (routing, shift hours, targets), and anything sent outside the app. A thing
the app has no piece for is said plainly and kept on the list for Claude to build.

## Before you close the issue

- [ ] The page and the assistant read through the same function
- [ ] The write takes typed values, checks them, asks for the right, and is in Change history
- [ ] The way back was tried
- [ ] Its words are said, and none of an older shape is left
- [ ] The assistant's set or change is added, or its thread was told the function's name
