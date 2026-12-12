# Experiment: OR-Tools CP-SAT for the weekly cutting plan (#482)

Not used by the app or the plan build. It answers one question: does a constraint solver (Google OR-Tools CP-SAT) build a
better weekly cutting plan than the planner's plan methods? Nesting is not touched (Nestbolt stays the nesting engine).

- `cpsat_plan.py`: the model. It takes the scheduler's own sets (`scheduler.make_sets`: complete sets, TN + TC of a unit
  joined, CB on its own days) and decides their days. Hard: 30 of each assembly a day, a set placed whole. Optional
  machine rules (Plant setup figures of `02_Machines`): Bodor minutes a day (2 x 22 h; minutes per sheet by thickness,
  scaled by sheet area) and the fin machine (fins of day d's tanks made on day d-1, 25 / 30 / 37 sets a day by kVA).
  Objective in stages: delivery (the scheduler's L + 0.1 L^2 against oven day - 4, may give up 2 %), then complete units
  at every day end with parts waiting for a partner counted against, then sheets to issue + 0.5 per block.
- `w50_compare.py`: week 50, every plan measured with one ruler (`evaluate`). Demand = the WEEK-50 sheet less what was
  cut (v2 deductions file, cut units off a line's earliest days). Rates = plan.py's sheets per unit per block.
- `w50_result.json`: the run below (60 s per CP-SAT stage, 4 workers, rates after #510).

## Run (cloud session or the server)

```
python -m venv /tmp/pvenv && /tmp/pvenv/bin/pip install -r planner/requirements.txt ortools
# <work>/sched_params.json: weekly_plan_file, weekly_sheet, start_date, lead_days (4)
ATC_ENGINE=planner/97_App/engine /tmp/pvenv/bin/python planner/97_App/tools/plan_cpsat/rates_pass.py <work>
CP_SECONDS=120 /tmp/pvenv/bin/python planner/97_App/tools/plan_cpsat/w50_compare.py <work> <week50-plan folder> out.json
```

## W50 result (12-17 Dec, demand CF 277 / TC 272 / TN 278 / CB 66, week capacity 180 each; rates after #510)

| measure | by_model | CP-SAT (30/day only) | v2 hand |
|---|---|---|---|
| complete units in the week | 200 | 199 | 195 |
| parts cut but their unit not complete by Thu | 68 | 30 | 77 |
| complete units whose parts were cut on different days | 30 | 38 | 36 |
| delivery cost (lower = better) | 11887 | 11792 | 11733 |
| old backlog left for next week | 0 | 0 | 0 |
| sheets to issue (ERP rates, whole sheets per day + block) | 522 | 481 | 508 |
| sheet use (net / issued) | 93.7 % | 91.8 % | 93.3 % |
| blocks (cutting programs) | 65 | 78 | 65 |
| run time | < 1 s | 2 min | by hand |

Readings: with the 30-a-day rule CP-SAT cuts 41 sheets (8 %) and halves the parts left waiting at the week end, at the
cost of 13 more programs, a few more units whose parts are cut a day apart, and 2 minutes. The solver never proved its
stages optimal, and with several workers it is not repeatable (D035): a method built on it needs one worker and a fixed
work limit. A machine-hours variant (`machines=`) exists in the code, but Beda 12-12: the written cut times are wrong, so
no plan rests on them; a re-run waits for the laser times of #493 to be confirmed (ADR 0057; per-Bodor minutes and the
thickness ranges of ADR 0054, not sheet_cut_times). Before #510 the rates pass counted an MO dated on several days once
per order: the first run's sheet figures (630 for by_model) were about a fifth too high. Units and sheets are measured
whole-unit with the plan's ERP rates: v2's piece-level deductions and the nesting's own sheets are not in these numbers.
The like-for-like target for any capacity-bound version is the opt-in plan method of #516 at the same sheets-a-day limit.
