# One way to plan and one way to nest

Beda 12-12 (#464, on a card, after the planner audit #461 and the W50 comparison of the methods): "there is more than one system to make the plan and more than one for the nesting; what is extra confuses us, remove it". His pick: keep the plan method Batch by model with the Manual plan, and the nesting Repeat + fill; remove the rest. Fit the nesting (ADR 0067, his later opt-in method, with ADRs 0069, 0070 and 0072 on it) stays. Where ADR 0058 and ADR 0067 say "the four methods", read Batch by model.

Measured on W50 before the decision: the four automatic plan methods gave the same 182 complete sets inside the week; Complete sets and Least scrap gave the same plan (0 of 422 sets differ); after nesting, Batch by model drew 340 sheets, Complete sets 339 and As file 336 (with 109 units left a partial kit). Nesting on Batch by model's plan: Operator 416 sheets, Repeat + fill 340, Full hybrid 335, Auto 339. The other methods bought nothing the plant's rules ask for, and each was a path to keep right.

## Decision

1. **Plan: Batch by model is the one automatic way.** The plan methods are `by_model` (the default), `fit_nesting` (opt-in; its plan is Batch by model's first) and `manual` (the person's own Day layout). Removed: As file, Complete sets, Least scrap; the fixed split per day (N sets, or about N sheets, a day: the demand-file runner's own `make_demand.py`); the scheduler with no method (its search over starting orders) and the objective weights with their presets. The engine and the app refuse any other name.
2. **The score is a report.** The three measures (delivery, complete sets, sheets) are still worked out and written with the plan, at equal weight; nothing is chosen by them. Batch by model's plan is the plan of before, unit for unit.
3. **What is compared.** The comparison plans Batch by model beside Fit the nesting. The Manual plan sets the person's layout against Batch by model's plan. The engine keeps the automatic methods as one list (`scheduler.PLAN_METHODS`), so a later automatic method (the capacity-bound trial, #482) is one more name, not a new path.
4. **Nesting: Repeat + fill is the one way** (the second part of #464). Removed with it: Operator, Full hybrid and Auto as choices, the nest mode as a setting, and the scripts no build calls. The mixed layout stays inside Repeat + fill as what a block takes when it needs fewer sheets and not more programs; rectangles stay the fallback.
5. **Plans already made** still list, open, are accepted and cut. A plan made in a removed way (a removed method, a fixed split) is not built again (Generate nesting, new batch sizes): the app says to build it again from New plan. A plan of a kept method made before this change is nested as it was planned: its folder keeps its own copy of the scheduler (ADR 0011) and the build's adapter still hands that copy the weights it expects. A Manual plan session stored before the change shows Batch by model's plan only.

## Considered options

- **Hide the other methods on the screen and keep them in the engine.** Rejected: the paths stay to test and to keep in step with every rule added since (pieces cut already, a laser down, the re-plan), and the assistant could still pick them.
- **Keep As file as "the plan exactly as the weekly sheet dates it".** Rejected: the Manual plan does that on purpose and checked, and As file left the most partial kits on W50.
- **Drop the comparison and the Manual plan's comparison too.** Rejected: Fit the nesting is judged beside Batch by model, and a layout made by hand needs a plan to be read against.

## Consequences

- The planner's API no longer takes `mode`, `per_day` or `weights` (contract 4; the app and `atc-planner` go out together). The run list keeps its Method column for the rows of before.
- A preview of a removed method that was accepted but not nested yet cannot get its nesting any more; it is cut from its plan as accepted, or built again.
- The plan's report lists a day's models in the order they are placed. Before, the order followed the process's hash seed: the same in every build (the build fixes it), another in a process without it. `sets_plan` is now the same file for the same inputs in any process (ADR 0011); the rows of the workbook's sets table are the same rows in that order.
- A preview started through the API with objective weights other than the balanced ones (New plan and the assistant always sent balanced) is scored at equal weight when it is nested after this change; its days do not change.
- Left for the second part, with the scripts no build calls: the runner still writes the scheduler's day target of release check item 6 and the day text into each plan folder's copy of `nonest.py` / `run_thu.py` over the fixed split's lines; they move into those scripts themselves.
- Transformers only (ADR 0026): LV and MB have no cutting planner.
