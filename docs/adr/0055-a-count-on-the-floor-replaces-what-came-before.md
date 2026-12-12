# A count on the floor replaces what came before it

Builds on ADR 0007 (never delete a recorded row) and ADR 0020 (where a paper lands); a meter box's pieces per box are #276's table (`lib/domain/rules/meterBoxPieces.ts`).

Beda 12-12 (#495): he counted the meter boxes (MB) and the LV panels on the floor, per MO × part × stage, as of the end of Wed 09-12, and wants the app to show exactly those figures, the papers from Thu 10-12 on added on top ("عايز الأرقام دى اللى تبقي عندى بالنص"). The app's figure is the opening typed before 03-12 plus the papers placed since; against his count it was off both ways (64 MB cells: 16637 hinge covers bent 6,000 pieces in the app, 720 counted; the SMB order with papers in the app, nothing counted; LV 16526, 16512-001, 16454 counted done, none in the app). No opening can be typed to reach a figure smaller than the papers alone, and voiding papers would rewrite what each shift recorded.

## Decision

1. **A count** is a stored row (`TrackRow` tab `count`, columns `COUNT_COLS`: as of, line, MO, stage, part, qty, note): what was done of one MO × component × stage by the end of a day, in plan units (a meter box's hinge covers and glass holders in boxes: pieces ÷ 3 and ÷ 2).
2. **From the next day on, the figure is the count plus the papers after it.** On a report day after the count's day, the stage's opening is the count; a paper on or before that day on a counted stage stays in the Log as it was recorded (its day, its shift, its machine, the day's output, Machine output, the Dashboard of that day) but is not added again: its check reads "in the count of DD-Mon" and Trace lists it so. A paper that names no MO is held by the count only when every MO of its FG at that stage and part is counted (it is spread over them; otherwise it is placed as before).
3. **A report day up to the count's own day reads as before** (the count is not yet in force); the latest count of a stage wins.
4. **The month's start** stays the opening typed before the count when the month began on or before the count's day, so the month's work holds what the count changed.
5. Trace shows a counted stage's opening as "Count of DD-Mon: done by the end of that day, counted on the floor".
6. All three lines can be counted; Beda's first count is MB and LV (TR has no count). It is written with its rows in the Change history (one `AuditLog` row each, the file named in the reason).

One place: `lib/tracking/engine/counts.ts` (`countsOf`: the counts in force, put on the stage rows), read by `logRecords.ts` (the papers a count holds) and `stageFigures.ts` (the month's start).

## Considered Options

- **Type a new opening:** the opening is what came before the papers; reaching 574 painted doors when the papers alone give 880 needs a negative opening, and every later fix of an old paper would move the counted figure. Rejected.
- **Void the papers that disagree and add the difference as a paper:** rewrites what the shifts recorded, and the difference would count as production of a day it was not made. Rejected (ADR 0007).
- **One count per line (every paper of the line up to the day held):** an order not in the count would lose its papers. Rejected for a count per MO × stage, the no-MO paper held only when its whole FG is counted.

## Consequences

The engine version becomes `2026-12-12 B19`. The fixture has no count, so no figure moves; the number lock moves only by the version stamp. Writing a count is, for now, a migration made from the counted file (Beda's 09-12 count: `prisma/migrations/20261217090000_count_mb_lv_09_12`); a Count file on the Plan Tracker, reviewed and confirmed like a plan file, is the next step (its own issue), so the next count needs no code.
