# Consumables

**Consumables** (`/consumables`, a place of the **Material** tab beside the nesting sheets and Physical Material — the Material tab's panel moves between the three, each keeping its own views; each is still switched on or off per account) — the store's log of what it hands out to the floor.
**The log keeps the hand-outs already on it, read-only**: no new hand-out is recorded any more.
The deliveries entered from the store's vouchers (`ConsumableIssue.source` not "app") stay as they were, with their delivery reference and the name it gave (`deliveryRef`, `deliveryRecipient`).
A recipient that was on no worker reads **Not linked** (stored as `NOT_LINKED`, shown by `departmentLabel`).
**Nothing on the log is typed, corrected or deleted** — there is no Edits view; an The tab opens on the **items** (`lib/domain/consumablesItems.ts`), **month by month** (◀ month ▶, the last 12; this month by default): a row per item — what went out of it in the period, its fullest limit and a bar of how much of it is used in the window holding the period's last day, over / close / within / no limit — under cards that count them (a card filters the rows).
A row opens the item's hand-outs in the period in a popup; the pencil opens its limits (there is no Limits view, and no hand-out log of its own).
Each row has a **Trend** (the month and the three before, and the month against them); the **Items | Departments** switch shows the month by department — its own limits (each department / per worker), how many over, the fullest — a row opening what went to it.
The assistant reads the limits too (`get_consumable_limits`: every limit with its id and where it stands now) and changes them as the pencil does (`save_consumable_limit` by the id, or by the item when it has one limit;
`delete_consumable_limit` by the id).
The assistant reads the hand-outs as the tab does (`get_consumables`: a period's items and hand-outs), with the hand-outs over a limit.
A hand-out from a voucher that took a limit over when it was made is flagged with the breach (no reason — the store gave none); the marks are worked out again when a limit or the item changes.
The app's own rows recorded from 6 Nov on are not counted anywhere (`LIVE_ISSUES`).
What follows describes the record form as it was — the rows recorded with it stay as they were (the corrections described are gone).
A hand-out was recorded on **one line above the log** (after a save the department and the person stay and the item box is ready for the next paste); a correction opens in a popup.
Item (typed freely, earlier items suggested) · Qty (up to 3 decimals) · Department · **Requested / collected by** (a worker of that section, anyone on the list for a typed department — the hand-out still counts under the department) · Notes.
The **department** is a dropdown of the worker sections, plus any department typed before; "➕ New department…" opens a box for one that is not there (Maintenance, Store …) — typed in any case it is filed under its first spelling, and a section typed by name is filed as the section.
The **worker** is a dropdown from Production Workers, narrowed to the section picked (a typed department offers every active worker).
**Hand-out for:
One worker · Several workers · Whole department** — one storekeeper often draws a section's week in one go: "Several workers" ticks names from the list; "Whole department" (worker sections only) is the section's active workers **at work that day** (not on vacation), and the form shows the count.
A group row keeps the workers it was for (`ConsumableIssueRecipient`, fixed at saving — its department and workers are never edited, only its item, qty and notes).
The limits give each of them an **equal share**: a **per-person** limit becomes the number × the workers (2 gloves each × 10 workers = 20), a shared limit counts the hand-out whole.
The date and time are the **server's clock at saving** — never typed, so a row cannot be back-dated.
Recording needs `consumables.edit`; viewing is free.
**A saved row is corrected by the person who recorded it, or by an admin** — a recorder cannot touch a colleague's rows; deleting is the admin's, and soft.
Every change keeps the row **before and after** (`ConsumableIssueRevision`).
The history is the admin's: the "edited" pill opens it under the row, and the **Log · Edits** switch lists every correction, delete and restore in the period (who, when, "Qty: 10 → 8"), with **↺ Restore this version** on each — it puts the row back the way it read before that change, brings a deleted row back onto the log, and is itself kept as a change.
A restore is checked against the item's limits like a correction: a version that would take a limit over asks for the reason first, and the row's over-limit flag is recomputed either way.
An edit made on a page older than the row is refused rather than overwriting someone else's.
A worker with hand-outs cannot be deleted from the workers list, only deactivated.
Likewise a user account that chat messages, assistant changes or automation runs name is deactivated, never deleted, so that history keeps its person.
Opens on today; the slicer reaches a year back; the log and the edits as Excel through the assistant.
**Powder** (the switch's Powder view) — the painting lines' **powder scrap**: the storekeeper records each weighing (day, Transformer Painting / USS Painting, kg, note — `PowderScrap`, corrected by its recorder or an admin with every change kept, deleted softly by the admin).
The month sets it against the **powder drawn**: the hand-outs to that section of items named "…Powder…" (catalogue or typed), in kg — a powder item counted in another unit is listed apart, not added in.
**Scrap rate = scrap ÷ drawn**, **net used = drawn − scrap**, per section and both together, the month before in points, six months of trend (bars + rate line), what was drawn by item; its Excel and printout through the assistant.
**Catalogue & limits** (an item's popup, the pencil on its row, `consumables.edit`): the store's list — code, name, unit, remark — loaded from its sheet (47 items), each with its limits: a number per **calendar month**, or every **2, 3, 4 or 6 months** or a **year** — nothing shorter: the store is tracked month by month and draws stock in bulk — for the departments it names, each its own, **shared** by them, or **per worker** (× each department's workers).
The sheet's weekly numbers became monthly ones of four weeks, and its "Every day" items six working days a week before that (every conversion is in the Limits history).
Items, limits and retirements are edited in place and every change is kept (who, when, before → after).
The item is typed or **pasted** (the catalogue suggested as you type, the department's items first): text naming a catalogue item by its name or code — case, spacing and a size's × / x aside — is linked to it; anything else is recorded as typed and has no limit, shows where the limit stands as the quantity is typed, and a hand-out that would take a limit over is refused until the recorder gives a **reason** — then saved flagged "over limit" with the reason and the breach.
The **Consumables dashboard** (`/dashboards/consumables`, in the Dashboards tab) reads as decisions — what went out, to which department, and is it over the limits that are set?
One period and four filters in the address (`dept`, `item`, `link` = in / not in the catalogue, `status` = over / close / within / no limit) set every card, chart and the table.
A **data-quality strip** says what the figures stand on (live hand-outs, how many are not in the catalogue, the limits as set now — "recomputed using current limits" for a window already over — and whose headcount a per-worker limit is times).
Six cards: hand-outs (against the same days before, only when the log covers them — no chip otherwise), items (or the quantity, when one item is picked — never across units), departments, limits over **now**, hand-outs **no limit counts** (typed items and departments a limit does not cover — never "within"), and the share in the catalogue.
The **Decisions** button at the end of the bar opens what needs someone in a popup (the limits over now, the coverage gaps, the months closed over, the hand-outs **recorded** over a limit when saved — kept apart from the recomputed standing — and, as notes, the powder scrap weighed, in kg as weighed).
Then the hand-outs per hour / day / week, use against each row's limit, the most handed-out items (by hand-outs, or by quantity in one unit), and the table: a row per item × department with its limit's basis, window, used, left, over, the recorded reason, the catalogue link (a typed name is only **suggested** a catalogue item, for review) and the last hand-out — each row opening onto its hand-outs and the log.
A click on a card or a chart opens its rows; its Excel is the assistant's (`consumables_dashboard`, the page's own address).
**Monthly review:
YYYY-MM** (the foot of the Dashboard — the period's last month, or the last finished one while that month is still running, or its own month picker; its Excel through the assistant) — the month-end review: every catalogue item's calendar month against its monthly limit (a limit of several months counted over its months so far against its whole number), graded **over / close (80–100%) / under / not issued** (an item handed out only outside its limits' departments: no limit), with the month before and the last six months (a sparkline per item and a chart of how many items fell in each grade), each item opening onto its departments.
Month picker; the assistant makes its Excel (item and limit lines).
