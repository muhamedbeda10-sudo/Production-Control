# 0093 · A meter box's pieces a box by its kind: a Single box takes one glass holder

- Status: accepted (Beda 14-12, card "أيوه، SMB = 1"; #733)
- Changes: the MB pieces table of #276 (`lib/domain/rules/meterBoxPieces.ts`), an engine RULE

## Decision
The 2.3 drawings: a Double meter box (400-00-MB-00006) takes two door glass holders (402-07-MB-00013), a Single (400-00-MB-00005) one; both take three hinge covers. The one table `MB_PIECES` keeps a part's pieces a box and, per box kind (`perKind`), another number: Glass S = 1. A box's kind is its plan product (`mbKindOfProduct`: DMB / SMB, moved into the rule file so the engine reads it); no kind = the default.

- Engine (`logRecords.ts`): a Glass / HNG COV paper row with no Parts # takes the pieces a box of its MO's kind, else its FG's.
- Plan Tracker (`oldTracker.ts`, `mbBoxState` / `mbBoxAverage`), the part's ×n tag (a column of every box names the exception), the assistant's tracker tool: the same by the row's kind.

## Consequences
Number lock re-taken: on the 09-12 fixture only SMB 21020 + 21022 Glass moves (240 -> 480 boxes from 480 pieces); MB achievement 29.4 -> 29.7 %. Rows with a Parts # take the map line's pieces (a design's own map, #731).
