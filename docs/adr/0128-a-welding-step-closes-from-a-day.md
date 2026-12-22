# A welding step may close its part's welding from a day

Beda (22-12): the meter box main door's (M. D.) final output is its grinding, no longer its stud bolts, from 21-12; the days before keep their stud figures. ADR 0116 reads the closing step off the route's order, which has no date, so changing it would move past days. A Routing step now has a day it closes the welding from (`closesFrom`; blank = not marked): a paper row's welding closes at the step marked with the latest day up to the row's own, else at the last welding step on the route, as ADR 0116 says. The main door's Grinding is marked 2026-12-21.

## Considered Options
- Moving Grinding last on the route: every past day changes, and 13, 14 and 19-12 have no grinding on their papers.
- From / To days on every route step: the other readings of a route (off route, finish, stages) would need a day too, for no case the plant has.

## Consequences
- Doors ground before 21-12 with no stud paper yet are not counted (Beda chose it).
- The next change of the closing step is a cell on Factory settings › Routing, with no release.
- No door is counted twice at the change: on the papers from the 09-12 count to 20-12 the doors ground (DMB 2,412, SMB 114) are more than the doors studded (DMB 1,744, SMB 64), so none studded was still waiting for its grinding.
