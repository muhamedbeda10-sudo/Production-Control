# One line target, one due day, one weekly balance

Phase 2 of the one-source-of-truth programme (#628). Beda 14-12: the target is management's, typed, even if not reached.

## Decision

1. **Target:** each plan line's target a day is the management target in `LineTarget` (Factory settings › Line targets: TX, USS, PSS, MB). The Dashboard, the Excel report, the projected finish and at risk already read it; Capacity now reads it too (`itemTargets`: a TR assembly = the TX target, MB shared equally by DMB / SMB, an item of no plan line = 0). `CapItem.targetPerDay` is no longer read or typed (dropped in phase 4). Capacity's **Expected** beside it is the app's own figure from the machines and the attendance. The planner's units per assembly a day stay a cutting capacity, not a target.
2. **Due day:** the engine gives each order one `dueDay` (TX = the weekly sheet in force, none outside one; LV / MB = the plan month's end). Delayed, at risk and Capacity's late read it; Capacity's own "first weekly day" rule is gone. The number lock is re-taken for the new field only.
3. **Weekly balance:** the Weekly view's Balance block reads the engine's `weeklyBalance` (the screen's own `balanceOf` is gone, #276). A dateless row whose remark is no balance (e.g. "check comments") is no longer shown as owed. The screen lock is re-taken.
4. **Labour:** a Capacity pool's man-hours are the day's attendance, the typed figure or the attendance's mean, as before; the head count of the hand-kept Workers list is no longer a fallback (that list is dropped in phase 4).
