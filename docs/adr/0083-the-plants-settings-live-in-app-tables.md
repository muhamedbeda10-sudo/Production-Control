# The plant's settings live in app tables, not the Lists tab

Phase 1 of the one-source-of-truth programme (#628, Beda 13-12). Issue #629.

## Context

The engine read its settings from the planning sheet's **Lists** tab, stored as TrackRow rows of tab `lists`: the pieces of a component in a unit, the daily target per line, the off days, the MTR item -> component map, the paper BoM corrections (Beda's cards 07-12), the departments with their attendance area and the papers each is expected to send, the parts of each line, and the machine / FG / MO / BOM / part pick lists recording checked against. The sheet stopped being the source on 09-12 and nothing writes that tab since, so every one of those settings froze, and the review of 13-12 found them behind the due-day warning, the paper gaps, the parts maps and recording's checks. The app must be the one place they are kept and changed.

## Decision

1. Each setting is a table of the screen that owns it, every change in Change history (database trigger, `lib/db.ts` AUDITED_TABLES):
   - **Plant setup** (its machines and shift hours are Factory settings since ADR 0114; `PaperMachine` became the one `Machine` list): `PlantDept` (a department and its attendance area TR / LV), `PlantDeptPaper` (the papers it sends per plan line, day / night), `PaperMachine` (the machine names papers give, linked to the Plant setup machine when there is one), `LineTarget` (a plan line's daily target; Phase 2 works it out from Capacity), `Settings.offDays` (WORKDAY.INTL's mask).
   - **Planning library:** `LibComponent` (a plan line's components, TX / MB / USS / PSS, with pieces per unit), `LibMtrItem`, `LibBomRoute` (the paper BoM corrections).
2. The engine reads them as one typed input, `TrackInputs.settings` (`TrackSettings`, `lib/tracking/engine/inputs/tables.ts`), loaded by `lib/server/plantSettings.ts` on every load of the inputs. An old inputs export (the fixtures, a server export taken before the 'lists' rows go) still carries the Lists tab: `settingsFromLists` reads it exactly as the engine read the tab, so the number, screen and Excel locks are unchanged.
3. Migration `20261224090000_plant_settings_from_lists` copies the Lists rows into the tables (checked against the live rows of 13-12: every list identical through the engine's own reading). Expand only: the 'lists' rows stay unread until the cleanup of Phase 4 drops them, so an image rolled back still finds them.
4. Recording checks against what is in force, never a frozen list: parts = the lines' components + the parts maps' part names + the library's cut parts; MOs, BOMs and FGs = the orders open in the plans (a warning, never a block; when the open orders cannot be read, a row's MO and FG are not checked rather than all flagged); machines = the paper machine names + Plant setup's machines.
5. Gone with the tab: the old box plan month "WEEK n" and its week ends (no plan row has used it since 07-12, D118; such a row now has no due day: strictly a rule change, made here because no live row and no locked figure reads it), the Lists' frozen MO / BOM / FG lists.
6. The engine's inputs are cached by the inputs stamp (`TrackMeta.importedAt`): a statement trigger on each of these tables (and on `Settings.offDays`) moves the stamp, so a changed setting is counted on the next read whoever writes it (a screen, a card, a fix by hand), with no writer to remember it.

## Consequences

- The tables are changed with the Planning library's one table editor (ADR 0043: form, review cell by cell, Confirm, Change history, a stale row refused), as its second group **Factory settings** (Admin › Planning library; key `planLibrary.edit`), and by the same API card `propose_library_change` (read with `get_library_table`). A table's spec (`LIB_TABLES`, `lib/domain/planLibrary.ts`) says it has no planner file (`file: null`), keeps its order in `sortOrder`, its yes / no ticks (`bool`) and a cell that names another table's row by its name (an expected paper's department, `ref`). One editor, not a second one on Plant setup: Plant setup keeps the places, centres and machines. The days off are set beside the shift hours (Production workers › Shift hours, the `propose_shift_hours` card's `days_off`), the other plant-wide time setting. Each table's change counts on the next figures (decision 6).
- The DEPLOY.md export for the live number check carries the settings tables' rows (`settingsRows`) once this change is live, read by `inputsOfFile`; an export taken before it still has the 'lists' rows.
