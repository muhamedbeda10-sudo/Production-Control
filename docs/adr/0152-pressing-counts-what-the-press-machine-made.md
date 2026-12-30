# 0152 · Pressing counts what the press machine made

Date: 2026-12-30 · Status: accepted · the owner, 30-12: what the press produces is what is recorded at Pressing; what was bent has nothing to do with it (#1454).

The meter box Pressing figures were read off the component's route: every row of a pressed component (Box assy, Bottom cover assy) at the plan's one Bending slot, whichever machine made it. So top plates and bottom width members bent on a press brake (B5-..) stood under Pressing. Now a row is pressing when the press machine made it: its paper's stage is Pressing, or its machine is the press. One rule, `onPress` in `lib/tracking/engine/stages.ts`, the reading a row's department already had; asked by the Daily Report's Pressing cell, the rows behind it and the Machine Logs. The Fast Action Meeting sheet, Today, the panels and the Excel read those.

It holds on every recorded day, so earlier days move too. ADR 0127 stands otherwise: the word Box or pcs, brackets left out.

## Consequences

- An order's units do not move: a plate bent on a press brake still completes its box at the plan's one slot for pressing and bending, so no order waits for it.
- The Machine Logs show the press brakes' rows of these components under Bending.
- The Daily Report's Bending row still shows a dash for them, as it always did for the box's brackets. So a plate bent on a press brake, shown under Pressing before, is now in no department figure: its pieces are in the Machine Logs and Records.
