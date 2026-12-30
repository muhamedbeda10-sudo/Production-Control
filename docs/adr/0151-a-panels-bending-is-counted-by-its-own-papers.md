# 0151 · A panel's bending is counted by its own papers

Date: 2026-12-30 · Status: accepted · the owner, 30-12: from now on LV bending no longer follows the cutting, it stands by itself.

From the report day 2026-12-29 on, the reports read the USS panels' Bending off the bending papers, as PSS, LSS and SLP always were. One rule and one date, `lvBendingIsCutting` in `lib/domain/rules/lvBending.ts`; the engine's `reportStageOf` (the Daily Report's Bending row, the USS orders' BEND columns, the Sources behind them), Today's departments, the rows a figure opens and the Fast Action Meeting sheet's bending row all ask it. The days before keep the figures already sent (ADR 0104), so no order reopens. The engine's own stages never followed the cutting: Orders, Plans and one order's page do not move.

## Consequences

- A day with cutting and no bending paper shows 0 at LV Bending and its paper as missing, where it showed the cutting.
- A later stage still closes the bending before it (ADR 0025): a bending paper of an order whose welding is ahead of its recorded bending adds to the day, and to the order only past what the welding closed.
- The Fast Action Meeting sheet's channels go on following the cutting.
- A panel's paper row reads as LV by the engine's own word for it (USS, PSS), no longer as a transformer's where its FG code is not known by its shape: without it, Today would have found no bending paper of a PSS order.
