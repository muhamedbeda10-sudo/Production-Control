# One tracking engine, changed only under number locks

Formerly D225 (with D142, one function per metric).

Every tracking figure (units, pieces, achievement, status, delays, attendance, report tabs) comes from one engine, `lib/tracking/engine/` (entry `ENG`), strict TypeScript ported from the sheet's `Engine.gs`. Screens, the assistant and the Excel report read its result by name (`out.result`), never a cell's position. Three locks prove that a change which should not move a number does not: the **number lock** (every figure on every recorded day x shift), the **screen lock** (every screen's rows) and the **Excel lock** (every part of the report file).

A pull request is either a REFACTOR (the locks stay identical) or a RULE change (the code, its test in `engine/rules.test.ts`, a new or superseding ADR and a re-taken lock with `--write`), never both. Until the live check after the H5 deploy, the frozen B17 engine (`tests/fixtures/tracking/engine-reference-b17.js`) is the oracle (`--reference`).

## Considered Options

- Keep the engine as untyped JavaScript copied from the sheet: rejected, screens read cells by their position, so a layout change could move a figure with no test failing.
- Snapshot tests per screen only: rejected, they miss figures no screen shows yet.
