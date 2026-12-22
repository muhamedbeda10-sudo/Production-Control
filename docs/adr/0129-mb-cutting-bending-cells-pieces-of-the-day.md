# 0129 · The meter box cutting and bending cells = the day's own pieces

Date: 2026-12-22 · Status: accepted · Beda 22-12 ("بالنسبه للميتر بوكس يبقى الديلي ريبورت باين بالقطعه مش ب الكومبليت يونيتس من بيسيز معموله قبل كده")

The Daily Report's MB Cutting and Bending cells show the pieces on the day's papers ("3,046 pcs"), every Parts # of the
component, never units completed with pieces of earlier days. It extends ADR 0127 (the press) and D119 (hinge covers,
glass). The target counts boxes, so Achieved reads the whole units the day's own pieces make by themselves (`dayUnits`),
not the pieces. TR and LV keep D106 (a unit counts on the day its last piece is made: Beda's card, 22-12); the Plan
Tracker, Trace and the orders keep their units on every line. A click opens the pieces behind the cell, by paper row.
Rule: the engine's `lineDeptSection` (`lib/tracking/engine/report/dashboard.ts`). Number and screen locks re-taken.

_No rule test: the number and screen locks pin the cell (lib/tracking/numberLock.test.ts, screenLock.test.ts)._
