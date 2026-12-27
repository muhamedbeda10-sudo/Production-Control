# Component flow: bottlenecks, finish at the floor's pace and kit readiness per component, over the facts

Beda 16-12 (#1109): per component inside the product (TR Tank, Top Cover...; LV and MB the same), where work waits between departments, when each open MO's component really finishes at the floor's pace (not the line target), which components hold the next kit, and how far those forecasts were from the real finish. His seven answers are in the issue.

## Decision

1. **One pure module, `lib/tracking/componentFlow.ts`, over the stored facts** (`FactStage`, ADR 0119) and the run's orders (plan rank, open, due day). It is a reader like the delivery risk and the stopped work: the engine and its two locks do not move.
2. **A component's flow is its Routing route up to its finish step** (`finishOf`). Delivery is no making stage: LV / MB never record it; TR's (the MTR) is the last step of the bottleneck only ("Painting → MTR"). Days to clear a queue are given only where the stage has papers of the component on at least 4 of those 10 days (R023, #1346, 27-12): neither the pace nor the target stands for them on fewer.
3. **Pace** = what a line x component x stage made over its line's last 10 recorded days, a day; none -> the component's own target (marked "target"); none -> "no pace", no day is guessed.
4. **Finish** = for each stage with units left, what the MOs up to it in plan order owe it over its pace; the slowest stage sets the day, on working days. This is a second projection beside the engine's Projected finish (ADR 0062, the line's queue over its target), named "at the floor's pace" everywhere.
5. **Accuracy** is rebuilt from each day's stored facts (no forecast table): a day's forecast moves only when that day's papers are corrected, which Beda chose (it measures the method, not typing slips).
6. **Kit readiness** (`assemblyReadiness.ts`) reads a component ready at its finish step; it took the least of every stage before, Delivery included, so no LV / MB component was ever ready.

## Consequences

Report sources `bottlenecks`, `componentFinish`, `kitComponents`, `forecastChecks`; tools `get_bottlenecks`, `get_component_finish`, `get_forecast_accuracy`; watch `late-components` in the 07:00 alert. The pace is thin until the facts hold 10 recorded days of a line (they start 03-12).
