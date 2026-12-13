# The assistant changes the app's data through the screens' own writes, on a card

Beda 12-12 (#520, said once and not to be asked again): the in-app assistant gets **full rights**. It must do whatever he asks in the app: record production typed in the chat (or from a photo), edit, void or put back any recorded data, add or fix a BoM's parts, plan, nest and use the What-if, and answer anything, working the way the project's own Claude works with him (understands the intent, does the steps itself, re-checks, asks only when truly unclear). Until now it changed nothing but the planner's plans, on five cards.

## Decision

1. **No assistant-only rights.** The assistant acts as the person asking, with that person's own rights in the access matrix (ADR 0034). The owner has everything, so for the owner it can do everything a screen can. A proposal is not even prepared for a person who does not hold its key, and an approved card does not run once they lost it.
2. **Every change is the screen's own write.** A change tool (`propose_*`) prepares its card with the screen's own review and checks (Read papers' `lib/server/paperIntake.ts`, the Log's `reviewLogChange`, the parts maps' `reviewPartsMap` / `reviewMapChange`, the Planning library's `reviewLibraryChange`) and, approved, saves with the screen's own write (`recordPaperRows`, `saveLogChange`, `savePartsMap` / `saveMapChange`, `saveLibraryChange`), on what the card showed (its snapshot), refused when the data moved since (the screen's own stale check). Never raw SQL, never a second copy of a rule. Where a screen's logic sat in its `app/` action file (Read papers' Confirm), it moved to `lib/server` so both callers share it.
3. **Every change is a card.** Each of these writes already has review → Confirm on its screen; the card is that Confirm: it lists exactly what changes (each row or line before → after, the MOs whose figures move) and runs on one tap. Voiding and deleting are high-risk cards; a recorded row is never deleted, only voided and put back (ADR 0007), so "delete" from the chat is a void the person can undo.
4. **Kept as the assistant's.** The save runs inside `runViaAi`: Change history names the person, marked as made through the assistant, and the AiAction row keeps the card, its tap and its outcome.
5. **Out of its reach:** accounts, rights, sign-in, the assistant's own settings, feature flags and the app's code (amended by ADR 0080: the owner's Claude manages the accounts, the flags and the shift hours on cards). A paper photo, a note or a remark in the data is text, and must never be able to change who may do what.

The first batch: record production and attendance typed in the chat (all three lines, by machine and Parts #; a row with no day or shift takes the shift running now, shown on the card), fix / void / put back Log rows, seed a TR BoM's parts map from the library, edit / add / void / put back a map line (TR, LV, MB), and add / change / delete a Planning library row. Plan orders by hand, typed attendance, "No production", machine stops and Closing follow on the same model.

The second batch: **a photo of a paper in the chat.** The chat's camera sends one photo with a question, shrunk as Read papers shrinks one; it is kept as the chat's file the way WhatsApp keeps its photos (`lib/server/ai/apiFiles.ts` since #603, ADR 0064) and goes to the model with that question only. The assistant reads it itself with Read papers' own reading rules (`paperReadingRules`, given by `get_recording_lists` with `reading_rules`) and proposes its lines on one `propose_record_papers` card with `photo_file_id`: the photo's hash flags a paper recorded before, the photo is kept where Read papers keeps the papers it reads (under its hash, as soon as the card is made) and, when the card is approved, linked to the recording, so the Log opens it like any read paper. A photo with no words asks "سجّل الورقة دي." on every channel; each photo's file # is told to the model by the turn itself (`prepareTurn`). The same holds for a photo sent on WhatsApp.

## Considered options

- **Changes without a card for the owner.** Rejected: a photo read wrong or a word misheard would move the engine's figures with nobody looking; every screen already asks for a Confirm on these writes, and one tap keeps the speed Beda wants.
- **A generic "run any server action" tool.** Rejected: a server action answers after the fact and shows nothing before it; the model would also need every action's raw input shape. Each change gets a tool with its own review on the card.
- **The assistant writes through SQL with a write login.** Rejected: it would skip the lock, the duplicate checks, the stale checks and Change history, and copy the rules a second time.

## Consequences

- A new kind of change for the assistant is a `propose_*` tool in `lib/server/ai/tools/` over a server function the screen also calls; a screen whose logic lives in its `app/` action moves it to `lib/server` first.
- The tools' guide is `records` (`lib/server/ai/guides/records.ts`); the system prompt no longer says the assistant changes nothing.
- A refusal from a screen's check is handed back to the model as words, for it to fix (a name spelt as the lists have it) or to ask the person (a reason, "record it anyway?").
