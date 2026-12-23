# Attendance and machine stops are recorded once: a repeat is asked about

Beda 23-12 (#1277). Since ADR 0120 every paper keeps its own attendance row, so the same crew sent by a second photo, or with none, was added twice in silence; so was a stop with no clock time. People, man-hours and stop hours go into the report every day, and such a double shows nowhere.

## Decision

1. **Attendance** (`attRepeat`, `lib/tracking/intake.ts`). A row is a possible repeat of a live row of the same day, shift and department when both rows' own notes name the same listed machine, or when their figures are the same (a blank = 0) and they do not name two different machines. The machine is read from the note only, never from the file's name. A figure typed for the shift beside a paper's row is the other question.
2. **Stops** (`stopRepeats`, `lib/domain/downtimePeriods.ts`). A stop is a possible repeat of another of the same machine (by its name and department when it is off the list) when they stood in the same shift and at least one of them has no clock time, whatever the hours. A clocked stop is set against every shift it covers, an open one against its start's shift only; before 07:00 is the night of the day before; an old stop with no shift is set against its day. Two clocked stops keep the refusal of an overlap.
3. **It asks, it never refuses.** Two ticks, each passing its own question only: **Record anyway** (the API's `record_anyway`) and **Replace the typed figure** (`replace`). The same on the pages and on the API's cards, for a new row, a fix, the end of a stop and a row put back. Two crews of one department in one save, once refused, are the same question.
4. **A fix asks only about a row it did not meet before**, so a pair agreed once is not asked about again, and a change of the reason alone never asks.
5. **Checked again at the save** (attendance under the tracking lock, a stop in its serializable write): two at the same moment leave one, and a yes to one question about a stop is no yes to a stop recorded since.
6. **The database tests run in the release check** (`ci.yml`, a throwaway PostgreSQL), which fails when they are skipped (`tests/guards/dbTests.test.ts`): two of them had said the rule before ADR 0120 with nobody seeing it.

## Considered Options

- **Same figures alone.** Rejected: on the live rows it asks wrongly on 9 days of 14 (one-man machines).
- **Refuse.** Rejected: a real second crew, or a second breakdown in a shift, would have no way in.

## Consequences

- Rows recorded before stay as they are; no engine rule, right or migration. Changes ADR 0120's "a second paper is not flagged" for a repeat only.
- Known limit: the same paper sent again with other figures and no machine in its note is not caught.
