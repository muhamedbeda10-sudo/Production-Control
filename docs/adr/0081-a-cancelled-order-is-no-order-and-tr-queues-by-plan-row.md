# A cancelled order is no order, and a TR order's queue is its plan row (as the sheet reads them)

Supersedes ADR 0049 item 3 (oldest week first). Amends ADR 0021 (MTR supply) and #400 (a quantity of 0 cancels an order). ADR 0049 items 1 and 2 (the weekly plan in force, the forgotten carry-over) stay.

Beda 13-12 (#617): «خلى اللى ع الشيت يبقي هو اللى ع الابلكيشن»: the app's December plan status must equal the Google Sheet "Planning", the reference for TR. Measured on the live inputs of 12-12 (the engine run on a copy of `TrackRowLive`): the sheet 614 planned / 54 MOs / 183 done / 431 left / 46 % / 18 delayed, the app 589 / 53 / 154 / 435 / 44 % / 20. Two of the causes were data (MO 49412 cancelled in the app, 25 in the sheet; 14 papers of 12-12 typed "Tank pcs (part # not written)" where the sheet has Tank), fixed on cards. Two were rules where the app's engine and the sheet's differ:

- **A cancelled order was still an order of the engine.** Its plan row (quantity 0, #400) kept its BoM among its project's BoMs for the MTR rule (ADR 0021, RULE 3), so the MTR lines of that BoM stopped on it (it needs nothing) instead of going to the project's other MO; and a paper naming it landed on it. The sheet does not have those rows. 45406-003: the sheet 21 done, the app 1 (S01372-1's lines of 44001E12M12 stopped on the cancelled 45406-001).
- **ADR 0049 item 3**: a TR record with no MO filled the MO of the oldest weekly sheet first; the sheet fills in plan order. 45407-003 (1) and 45407-008 (2).

## Decision

1. **A cancelled order is no order of the engine** (all three lines): a plan row whose quantity is 0 (`isCancelledOrder`, `lib/domain/rules/cancelledOrder.ts`, read by `lib/tracking/engine/orders.ts` and the Plan Tracker) stays in the plan and on the Plan Tracker as Cancelled, but the engine reads it as a row that is not in the plan: no paper and no MTR line is put on it, its BoM is not a BoM of its project for the MTR rule, it takes no place in any queue, and its stage rows drop out like a deleted row's. A paper that names it goes where a paper naming an MO not in the plan goes.
2. **A TR order's queue is its plan row**, as before ADR 0049 and as the sheet: records with no MO (BoM or FG only), the MTR supply over a project's MOs, the pieces each MO waits behind and the Expected day's queue walk the TX orders in plan order. LV and MB keep their plan week, then the plan row.

With both, the engine on the live inputs of 12-12 gives 614 / 54 / 183 / 431 / 46 % / 18, every TR MO's done equal to the sheet's; LV and MB do not move. On the repo fixture (08-12) the TX done goes back to the sheet's 796 (ADR 0049 item 3 had made it 804); the delayed count stays ADR 0049's.

## Considered Options

- **Change the sheet's script to the app's rules instead:** rejected; the sheet is the reference (Beda 13-12).
- **Keep cancelled orders as orders and only leave their BoM out of the MTR rule:** tried; it did not give the sheet's figures (a cancelled row still took a queue place and the papers naming it), so the whole row is out.
- **Delete the cancelled rows:** rejected; a recorded thing is never deleted, and the Plan Tracker shows the order as Cancelled with its reason in Change history.

## Consequences

The number, screen and Excel locks are re-taken with this change. `firstSheetDayOf` (the MO's first weekly sheet) is gone with item 3. The weekly sheet in force still decides Delayed: the sheet "Planning" reads W49 on 12-12 while the app has W50, so the two Delayed lists differ by that sheet alone (18 each, one MO apart) until the sheet gets W50.
