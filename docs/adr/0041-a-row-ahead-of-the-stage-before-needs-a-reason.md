# A production row ahead of the stage before it is recorded only with a reason

#401 (Beda 11-12, "fix these problems" on the review of 11-12): on Read papers, a production row that takes its stage past the stage before it on the same MO and part (welding ahead of cutting) was a warning only (Beda 09-12 15:25), and Confirm recorded it. A paper read wrong, or a stage typed on the wrong row, then went straight into the count.

Now such a row is **recorded only with a reason typed on it**:

- The live check of the review (the engine's Paper gaps `below` list, a whole-day run with and without the rows, `stageWarnings`) marks the row; a reason box sits in its Check cell and Confirm stays closed until it is filled.
- Confirm asks the same check again on the server (`recordReview`, `app/report/intakeActions.ts`) and refuses rows ahead with no reason, naming them (detail `{ ahead }`, ADR 0035), since the live check may not have answered. A reason on a row that is not ahead is dropped.
- The reason is kept in the row's note (`ahead of the stage before: …`, `logCells`), so the Log shows it and the row's Change history holds it. The note is not part of a row's key, so the duplicate checks are unchanged.
- More than the plan still needs stays a warning.
- Nothing raises the stage before: cutting is never lifted to match welding by this check. (The engine's own floor of ADR 0025 is a separate question, put to Beda on 11-12.)

All three lines: the engine's `below` list covers TR, LV and MB.

_Rule test: `tests/recordIntakeLines.test.ts` (refused without a reason, the reason in the note, a stray reason dropped), `lib/tracking/intake.test.ts`._

## Considered Options

- **Keep the warning only:** the review of 11-12 found rows recorded ahead with nothing saying why.
- **Block with no way through:** a stage can truly run ahead (cut on a paper not recorded yet, a part cut on another MO); the floor would stop until the paper is found.
- **Raise the stage before to match:** invents cutting nobody recorded.

## Consequences

- The check runs at Confirm too (a whole-day run per day of the rows, three days at most; the review's run is reused when the rows did not change). Rows dated more than three days apart are checked for the last three days only, as the live check already did.
- The check runs before the tracking lock: a Confirm from another tab in between can still make a row ahead; it is then visible on Delayed MOs' "recorded below a later stage" list, as before.
- A Log fix / void that takes a stage ahead is not asked for a reason (the Log's own review lists the MOs that move).
