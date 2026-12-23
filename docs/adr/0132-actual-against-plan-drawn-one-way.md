# Actual against plan is drawn one way

Beda 23-12 (#1269): his work is a plan against what was made, and each report drew it its own way (a dashed line, a figure with "target" under it, a coloured cell).

## Decision

1. On every report, screen and Excel file: **actual** is solid and dark, the **plan** (target, limit) an empty outline, the **difference** a signed figure in green or red. Green and red are kept for the difference. The idea is IBCS's, its core only; the drawing is `hadi-ui`'s (`Against`, 0.4.0).
2. It is a property of a report's definition, not a new block: a table's `against` and a bar chart's `plan`. The Excel file keeps the table with its formulas, links and Shift cell, and adds Excel's own bars beside it.
3. The sentence on top is worked out from the rows by one pure rule (`lib/domain/reports/against.ts`): it says what met its plan and what did not, never why.
4. Each row is drawn to its own plan, so units may differ. A plan not known and an actual not recorded are not judged.

## Consequences

- No source, figure or engine rule changed; the number lock is untouched.
- A tile, a card or a tracker column that shows a target is not drawn this way yet.
