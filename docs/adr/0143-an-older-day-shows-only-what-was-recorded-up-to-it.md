# An older day shows only what was recorded up to it

A run of the engine for a recorded day that is not the newest gave two kinds of figure: Done, the day's production and the MTR read through that day, but the "to date" cells (a stage's units and pieces in the plans, in one order's parts and in the stored `FactStage` / `FactPart`, and the plan's Finished / In Progress) read every paper of the Log, the later ones too. So an older day showed work made after it, and a forecast checked against that day was checked against today's work (found 27-12 while testing a plan made from past weeks).

**"To date" is through the report day.** `pcsToDate` of an MO stage is what it had at the end of the report day (`pcsDayEnd`, its bending papers and its loose pieces with it); with no report day it is every paper, as before. Where a paper is placed, and what is left over of it, still reads the whole Log.

## Consequences

- The newest recorded day, and the run to date every page opens on, give the same figures as before: nothing is recorded after them.
- On an older day the stage cells, the parts, the next units, the shot blasting painting closes and the plan's own Finished / In Progress / Not Started (`planStatus`) go down to what they were. An order's Done, its status (Completed, Delayed), late, at risk, the day's production, the department figures and the targets move on no day.
- One order on an older day lists the papers up to that day, and its opening, papers and carried units still make its Done. A paper stands on the order the whole Log gives it, so where a later paper that names the order took its place, the rows listed can pass the figure by a unit or two.
- **A figure of today that reads older days moves: on-time internal delivery** (`lib/tracking/deliveryKpis.ts`; the KPIs' and the overview's sources and `get_executive_overview`). It asks what was painted or delivered by each oven day and was answered with what is painted by now, so it was too high. The forecast accuracy (`forecastChecks`) is checked against what was really made by the day. No page shows the first; the Production flow report shows the second.
- The pace (ADR 0125) reads the day a component finished off the day before, so it moves a little with it. It also counted that day twice where the facts keep the day's own rows beside it (#1141): counted once now (`madeOf`), so a pace is what the papers made. The queues in days and the finish at the pace of today move by that.
- The number lock and the screen lock are re-taken: only runs of older days differ. The engine's version moves, so the stored days are written again by themselves.

## Considered Options

- Correcting the stored facts alone: the pages of an older day would still show later work, and the two would differ.
- Running an older day on a Log cut at that day: a paper would be placed another way than on the newest run, and rows would lose their numbers.
