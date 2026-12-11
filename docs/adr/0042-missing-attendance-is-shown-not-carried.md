# Missing attendance is shown, not carried

Formerly D127. Supersedes ADR 0023.

ADR 0023 said a department with production on a day + shift and no attendance row gets one carried from its last recorded day. The carrying was done outside the engine (the sheet's `att_carry.py`), which wrote rows noted `carried from DD-MM-YYYY`; the engine only counts such a row while its slot has no real row. Since the app became the system (09-12) nothing writes carried rows: the 15 carried rows in the data are the sheet's. So a department shift with production and no attendance paper counted **0 people** while Shifts said "No paper today · carried / fixed" in grey (review 11-12, #402).

Beda 11-12 ("fix these problems"): make it **visible**, not carried.

- Shifts says per department and shift where its attendance comes from: **from the papers**, **typed on Shifts**, **carried from <day>** (old rows only), or **production recorded, no attendance paper (counted 0)**, a warning, with a note above the table naming them. A department with no shift listed has no row and no production (the fixed forklift count, or nobody).
- The Dashboard's *Workers present* tile says how many department shifts of the day (or of the shift shown) recorded production with no attendance paper, and opens Shifts.
- The list is the engine's own Paper gaps (`prodNoAtt`), now also by name on its result (`result.papers.noAttendance`; the number lock leaves the named copy out, as it pins the gaps' list itself, until the lock is next re-taken).
- The engine's rule for an old carried row stays as it was: it counts only while its slot has no real row.

_Rule test: `lib/tracking/engine/rules.test.ts` (an old carried row counts only while its slot has no real row), `lib/tracking/oldTracker.test.ts` (#402: a shift with production and no attendance paper is said, counted 0)._

## Considered Options

- **Carry in the app (ADR 0023 as written):** a figure nobody counted, shown as if it were; man-hours and productivity of a shift whose paper is late look right and are not. Beda chose to see the gap instead.
- **Block recording production without attendance:** papers come in at different times; the production paper must not wait for the attendance one.

## Consequences

- Until the attendance paper is read or typed, the shift counts 0 people, and the warning stays on Shifts and the Dashboard.
- The assistant's `get_shift_day` gives each shift's state in the same words.
