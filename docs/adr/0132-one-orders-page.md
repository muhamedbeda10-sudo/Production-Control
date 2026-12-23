# One Orders page

Changes ADR 0130 on Orders. Beda 23-12, after trying the five pages: Orders, Weekly plan, Delay notes and BoMs are one page.

## Decision

1. **`/orders` is the only address.** It opens on the board. `?view=week` is one week's promises on the same page, `?view=delays` the kept record of every delay note, finished orders too. `/orders/weekly`, `/orders/delays` and a `/trace` with no order redirect there.
2. **The reason of a late order is a column of its row** ("Why late"), and is written from the row in the side panel. "N late with no reason" narrows the board to them. The record stays because a finished order's notes are on no open row.
3. **A BoM is a way to group** (`?by=bom`): one line a BoM with its open orders added up, the parts short for its next unit, and the orders unfolding under it.
4. **What is late comes first**: the stations with late orders, then the rest, then the orders nothing is made of, each on one low line.

## Considered Options

- **Leave the weekly plan out of the page.** Rejected: it answers the same question, by day in place of by station.
- **Drop the delay record.** Rejected: it is the only place of a closed order's reasons.

## Consequences

- No figure, rule or right changed: every view reads what it read. The weekly plan stays for the transformers only.
- The kept views (`ViewSetting`) of the old BoMs list are read by nothing.
