# The assistant plans with the person through the Manual plan session

Beda 12-12 (#504, on a card): he wants to plan the transformer cutting week by talking with the in-app assistant (priorities, suggestions, then a plan and its nesting), with the freedom to change anything he asks. The assistant could only compare the fixed plan methods, preview one with a what-if and propose building one automatic method.

## Decision

1. **The chat works on the Manual plan session (D190).** The assistant opens the planner's Manual plan session for the week's inputs (the same session, and the same saved **Day layout**, the Manual editor of New plan finds for those inputs), turns what the person asks into a short list of edits of the Day layout (move units of an **Order line** between days, set its units on a day, move a whole day, put a line first in its day; one pure module, `lib/domain/dayLayout.ts`), and the session's check on the planner judges the whole layout: its errors and warnings, its numbers and the comparison with the automatic methods. The layout is saved after every edit, so the person can go on in the editor. The assistant states no planning figure of its own.
2. **Free, then cards.** Opening, editing, checking and saving the Day layout write only the planner's own work folder, like a comparison or a what-if: no card. Building the plan from the saved Day layout (plan method Manual, without nesting by default, ADR 0046), rebuilding a built plan with the person's batch sizes (D211) and nesting chosen days of a built plan are approval cards, each made on a snapshot (the layout's save time and contents, the week's demand, the plan's build time) and refused once it changed. A layout the check finds errors in is not offered for a build. Accept stays its own card.
3. **This plan only.** Nothing from the chat changes the week sheet, the delivery dates in Orders, the planning library or a machine's settings; the assistant says where the person changes those. The new opt-in plan method's inputs (kit size dividing the order, laser-hours cap, date overrides per plan, nest checker) and the What-if laser down (#496) join the same tools when they land.

## Considered options

- **The assistant sends a whole layout.** Rejected: a week is tens of lines by up to 17 days by four assemblies; the model would retype every unit to move ten, and a slip moves units nobody asked for. Edits name only what changes, and an edit that cannot apply changes nothing.
- **A new planning session or method for the chat.** Rejected: the Manual plan already holds a hand-made layout, the engine's check and the editor; a second one would be two ways to plan by hand.
- **A card for every edit.** Rejected: an edit changes only a draft nobody cuts from; cards are kept for what becomes a plan.

## Consequences

- An edit made in the chat and one made in the Manual editor land on the same saved Day layout; an edit from the chat is saved on the stamp it read (the planner refuses a save over a newer one), so a layout the editor saved meanwhile is never lost, and the next edit starts from it.
- A build card is made on the layout's contents, not its save time: a check with no edit leaves it valid.
- The planner keeps its newest 20 Manual plan sessions (D190): opening one for other inputs (another first day, other models first) makes a new session and can retire an old one with its saved layout.
- Transformers only: LV and MB have no cutting planner (ADR 0026); the assistant discusses their priorities from the Plan Tracker.
