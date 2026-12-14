# No FG Transfer or Remarks input: finished goods are the MTR's

Phase 1 of the one-source-of-truth programme (#628, Beda 13-12). Issue #631. A RULE change in name only (no figure moves).

## Context

The engine still read two tabs of the planning sheet: **FG Transfer** (`fgt`: finished units of an MO handed over on a day) and **Remarks** (`rem`, read by nothing). FG transfer stopped being a step of the factory (Beda 10-12, #293, #295): nothing writes either tab, they had no row in the sheet's last state (the fixture and the seed of 09-12) and have none live (checked 14-12). Yet each order still carried `fgTransferred` (always 0) and `fgToTransfer` (always its planned quantity), and its status asked whether the transfer was complete, a second answer to "is this order finished?" beside the MTR's.

## Decision

1. `fgt` and `rem` leave the engine's inputs (`INPUT_TABS`, `TrackInputs`, the sheet reader, the input records), with the FG Transfer checks (the Daily Report's warning count) and its "active on the day".
2. An order's `fgTransferred` / `fgToTransfer` leave the result. An order is Completed when it is finished by the one rule already there: TR = its units supplied by the MTR's Delivery reach its planned quantity, LV / MB = made in full. With no transfer row ever, that was already the only way an order became Completed, so no status, figure, screen or report changes.
3. The number lock is re-taken: the 19 runs' `orders` and `result` change only by the two fields gone (the engine's whole output on the fixture compared before and after with those two fields left out: identical). The screen and Excel locks do not move. The fixture and the seed file lose their two empty tabs.
4. Stored rows of those tabs, should any be found (voided ones), are no longer read; the cleanup of Phase 4 deletes them after a backup.

## Consequences

- Finished goods have one source, the MTR (TR) and the papers (LV, MB). A future FG handover, if the factory brings one back, is a new input with its own ADR, not this tab.
