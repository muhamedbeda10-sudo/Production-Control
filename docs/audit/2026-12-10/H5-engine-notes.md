# Audit 10-12: what belongs to the engine (for the H5 thread)

The audit fixes did not change any engine rule: the number lock, the screen lock and the Excel lock are identical, and
the frozen-reference fuzz passes.
The items below are engine rules or engine outputs. They go through the H5 thread: a RULE PR with its decision row and
a re-taken lock, or a REFACTOR PR that keeps the lock.

## Added on the audit branch (output only, lock unchanged)

- **`traceFiguresOf(out)`** (`lib/tracking/engine/core.ts`, exported from `lib/tracking/engine`). For each MO × component ×
  stage of a run it gives: the plan cell (tab, row, column), the opening typed, the units the papers placed on it
  (`placedAll`) and the units done to date (`pcsToDate`). Trace (`lib/tracking/placedLog.ts`) uses it to explain each
  Plan Tracker figure.
  - It sits beside the result in a WeakMap, not in it. That keeps `computeAll`'s keys as the number lock and the B17
    reference know them.
  - H5 may make it a named step output once the reference is retired.
  - Until then, a change to `OrderStage` field meanings must keep this mapping right. `lib/tracking/placedLog.test.ts`
    checks that a stage's Trace lines add up to the Plan Tracker's figure.

## Rules still worked out in the app (move into the engine)

1. **Shot blast capped at welded (audit LOG-7): not done, a RULE for H5.** Since H5 S3 the engine places TX shot
   blasting itself (`result.ts` `shotBlastToDate`), capped at the order's quantity only. The audit branch had capped it
   at what the order welded of the component on the app side; that was dropped in the merge with S3, so the engine
   stays the one source.
   - The RULE: an order takes a component's shot blasting only up to what it has welded (welded >= shot blasted). On the
     shipped data, `PF01/MO/49028-004` Cable Box is welded 4 and shows shot blast 6 until this lands.
   - Trace lists each shot-blast paper on its order, and the Plan Tracker shows the pieces no order could take
     (`txShotPlacement` in `lib/tracking/oldTracker.ts`). That function repeats `shotBlastToDate` per Log row because
     the engine gives totals only; `oldTracker.test.ts` holds it equal to the engine on the shipped data. When the
     engine gives the placement per Log row (and what fits no order), `txShotPlacement` should read it and stop
     repeating the rule. The RULE above must change both, or the test fails.
2. **A BOM group's achievement** (`lib/domain/achievement.ts` `groupAchievement`, used by both trackers' group rows).
   - It is the quantity-weighted mean of the MOs' engine Achievement.
   - When an MO has no engine figure, it falls back to complete / required, which is the app's own rule.
   - A group figure the engine gives itself would retire the fallback.
3. **LV line figures count USS and PSS only (audit LOG-10).** `core.ts` LN3 and the LV sections list `['USS', 'PSS']`:
   - an LSS (or any other LV family) order is planned but not counted on the Dashboard's LV line;
   - it needs a rule decision: count every LV family, or name the excluded ones on the screen.

## Watch

- **The shared plan layout.** `computeAll` returns its own copy of `PLAN` (sizes of this run). The module-level `PLAN`
  is still written by each run. App code must read `out.PLAN`, never `ENG.PLAN`, for `lastData` / `totRow`.
  - `lib/tracking/placedLog.ts` reads `ENG.PLAN[tab].doneFrom`, a fixed column and not a size, so that read is safe.
- **What Trace reads.** It reads the Details tab rows (`det`: `M` and `R` rows, their column places), `logIJ`, the plan
  grids, and `traceFiguresOf`. A REFACTOR that moves those columns must update `lib/tracking/placedLog.ts`, whose tests
  will fail if it does not.
