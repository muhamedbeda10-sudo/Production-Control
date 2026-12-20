# A day source over a period adds up its days

Beda 20-12 (#1212): the Production report reads a period in the app, and its Excel file picks one day of it. The engine figures one day (whole units, loose pieces, the day's target); a period is never a rule of its own. So a day source declares how its rows of several days add up (`SourceDef.days`, `sumDays` in `lib/domain/reports/days.ts`): `sum` = grouped by its key, what adds (units, pieces, heads, a target a day, what an MO stage made) added, a state (done to date, left, a link's key) the latest day's, and what derives from them (a total, Achieved, "21 units + 54 pcs") made again; `stack` = each day's rows with their day. A day source without it is a state and reads the period's last recorded day. The file over a period holds each recorded day's views and a Day cell picks them, as the Shift cell picks a shift (#1099): one CHOOSE over day x shift.

**Considered Options:** a period run of the engine (no such rule: the engine's day is its unit); the Excel period cells of #948 over stacked Data rows (the Daily Report's cells are the engine's words, not sums Excel can redo).

**Consequences:** a period's "+ N pcs" is the days' loose pieces added (a piece loose one day may be in a unit the next); tiles and charts do not follow the Day cell (tables do).
