# A transformer unit waits for its core frame's blasting, from a day

Beda (23-12): a transformer whose core frame is welded and not yet blasted is not finished, from 23-12; the reports of the days before stay as they are. Until now a unit was done at each component's finish step, and the core frame's is Welding, though its route has Shot Blasting after it.

The day is a cell, as in ADR 0128: `closesFrom` on the component's Shot Blasting step (Factory settings › Routing; blank = no wait). In a run of that day or later an order's units done are held to its core frames blasted, by the blasting papers as `placeShots` puts them on the orders. A frame that went on to Area 2 was blasted. The core frame's own figures (stages, achievement) still end at Welding.

## Considered Options
- Making Shot Blasting the core frame's finish step: the plan has no shot-blast column, and every past day changes.
- A date written in the code: it would reach the factory with any other release. With the cell the code is still until the cell is filled, which is a yes of its own.

## Consequences
- With the cell blank no figure moves. Filled with 2026-12-23, no figure of any day up to 22-12 moves.
- Fewer units done moves the expected finish of the orders behind it in the line's queue, and a unit waiting for blasting leaves the "supplied with no painting record" list until it is blasted.
- A blasting row that names no FG is on no order, as before, so it frees no unit.
- An order that waits only for the blasting is named so: the kit readiness and the Missing parts list show the core frame at Shot Blasting (`withShotWait`).
- Known limit: a blasting paper that names no MO is placed anew in each run, on the oldest order of its FG not yet Finished. When that order finishes, its papers move to the next one, whose frames then read as blasted: the wait is loose there, never too strict. Naming the MO on the row pins it. An order's opening units (before tracking) count as blasted only once supplied; on 22-12 no open order had one held by this.
