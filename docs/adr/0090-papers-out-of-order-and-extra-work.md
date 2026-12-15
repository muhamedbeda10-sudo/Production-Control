# Papers out of stage order are recorded as they are; work on no plan is kept as extra work

Supersedes ADR 0041. #689, Beda 14-12 (thread "Record off-plan work and out-of-order papers", card 05:12).

## Context

Papers reach the office out of stage order: a welding paper before its cutting or bending paper, the TR laser and bending papers often days late. Since ADR 0041 such a row was refused unless a reason was typed: 21 rows of 14-12 waited on a reason nobody has. And lines that are on no plan (a logo plate, a part cut again, a repair, a repaint, a part made beyond the plan) were not recorded at all: they have no part in the maps or plans, so the work was lost.

## Decision

1. **A row ahead of the stage before is recorded with no reason asked.** The card marks it ("ahead: …, the later stage closes the earlier one", ADR 0106); a reason, when given, is still kept in its note. The engine's floor (ADR 0025) already counts the earlier stage up to the later one, and when the earlier paper comes it adds nothing on top (a floor, never added). The later stage closes the earlier one with all its parts and Data quality lists nothing (ADR 0106). A Log fix / void was never asked a reason; nothing changes there.
2. **Extra work** is its own record: TrackRow tab `extra` (`lib/tracking/extraWork.ts`): day, shift, line (TR / LV / MB), stage, machine, item as the paper writes it, pieces, kind (Recut, Repair, Repaint, Extra part, Other), the MO when named, note. It comes in on the paper's own card (`propose_record_papers` `extra`), one recording with the paper's other rows and its photo; the same line twice is flagged as Confirm flags a production row.
3. Extra work is **never an engine input** (not in `INPUT_TABS`): no plan progress, no KPI, no number lock change. It shows where the machine's work shows: the Log's Extra work view (void / put back by the Log's change, kept in Change history), the Day summary under its department and machine marked "Extra", Machine output as its own part line marked with its kind, `get_log_rows` / `get_day_papers`, and the last sheet of the Dashboard's Excel file (the month to the report day).

## Considered options

- **Record extra work as production rows with no MO:** the engine counts them as loose pieces and Data quality flags them every day as gaps; they muddle the parts' balances.
- **Keep it for display only (no Machine output, no Excel):** the machines' work would still look short.
- **Keep the reason (ADR 0041):** the floor stops recording on a paper nobody has yet.

## Consequences

- A row recorded ahead raises the earlier stage in the figures until its paper comes, as a row with a reason did before.
- The Day summary's machine total includes its extra work, the rows marked.
- Extra work is not checked against the plans or maps (there is nothing to check it against); its line, stage, item, kind and quantity are.
