# 0127 · The meter box press cell = the pieces pressed on the day

Date: 2026-12-21 · Status: accepted · Beda 21-12 ("انا عايزك تكتب هنا 751 بوكس بس")

The Daily Report's MB Pressing cell showed whole units made (with earlier days' pieces of the box's other parts) plus the
loose pieces ("111 units + 640 pcs") for a day that pressed 751 boxes. It now shows the pieces the day's papers pressed,
a BODY one box for each piece of its key part, the DM box itself ("751 Box"; its brackets and members pressed on
other presses are no box, 21-12 later: the first cut summed them too and read 1,260), BOTT "N pcs", and its Achieved reads those pieces against the target. The units the
press moved on each MO are unchanged (Plan Tracker, Trace, the drill's MO rows). Rule: the engine's
`lineDeptSection` (`lib/tracking/engine/report/dashboard.ts`), beside the hinge cover / glass pieces (D119). Number and
screen locks re-taken: only the report's MB Pressing cells moved.

24-12 (#1305): the word follows what was pressed. "N Box" only when every piece is the box itself (Parts #1, or a row
with no Parts #); the top plate (Parts #2) is a key part too, so a day that pressed plates read "740 Box" and now reads
"740 pcs". Label only: the pieces counted and Achieved are as before.

30-12 (ADR 0152): only what the press machine made; a part bent on a press brake is not in the cell.

_The word: lib/tracking/productionFigures.test.ts. No other rule test: the number and screen locks pin the cell (lib/tracking/numberLock.test.ts, screenLock.test.ts)._
