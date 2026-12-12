# An order has stopped when its line recorded papers and none were on it

Builds on ADR 0020 (where a paper lands: the engine's placements) and ADR 0062 (the morning alert).

Beda 12-12 (assistant ideas list, item 6, #523): "يقولك يومي إيه اللي واقف ومستني إيه". The Plan Tracker shows each order's progress, but not that a started order has not moved for days, nor at which stage it waits.

## Decision

1. **Stopped**: an order open, started (a making stage has something) and not finished, on which **no paper was placed** (the engine's placements of the valid Log rows, `logChecks[].placements`) on its **line's last 2 recorded days** (`STUCK_PAPER_DAYS`). A line's recorded days are the days its own papers were placed (TR, LV, MB each), never after today: a day off has no papers and a shop whose papers are not keyed in yet does not move the other line's window.
2. **Where it waits**: its first making stage not done, as the Plan Tracker's bottleneck reads it (`rowBottleneck`: TR by component, Cutting → Welding → Shot blasting → Painting; `lvBottleneck`: Punching → Bending → Painting). An order on hold is listed as held, with the stage and the planner's note.
3. An order not started is not stopped (it waits for its turn); a meter box row holding several MOs ("A + B") moved when any of them did.
4. Read by the assistant (`get_stuck_work`) and the 07:00 morning alert beside the orders at risk (ADR 0062), each alert on its own read.

One place: `lib/tracking/stuckWork.ts` (pure, over the Plan Tracker's run: its rows, Log and placements from one snapshot).

## Considered Options

- **Calendar days without a paper:** a Friday, a holiday or a day not keyed in yet would flag every order. Rejected for recorded days.
- **The factory's recorded days for every line:** the TR shop keyed in and the box shop not yet would flag every LV and MB order. Rejected for each line's own days.
- **In the engine, beside Delayed and at risk:** it reads only what the engine already gives (placements, the tracker rows) and moves no figure; putting it in the result would re-take the number lock for a view. Kept beside the reader instead.

## Consequences

On the fixture's 08-12, 13 TR orders, 1 LV and 1 MB have stopped, most started before the app records (no paper on them since). No figure, lock or screen moves.
