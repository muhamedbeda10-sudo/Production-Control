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
- `w50_result.json`: the run below (120 s per CP-SAT stage, 4 workers).

## Run (cloud session or the server)

```
python -m venv /tmp/pvenv && /tmp/pvenv/bin/pip install -r planner/requirements.txt ortools
# <work>/sched_params.json: weekly_plan_file, weekly_sheet, start_date, lead_days (4)
ATC_ENGINE=planner/97_App/engine /tmp/pvenv/bin/python planner/97_App/tools/plan_cpsat/rates_pass.py <work>
CP_SECONDS=120 /tmp/pvenv/bin/python planner/97_App/tools/plan_cpsat/w50_compare.py <work> <week50-plan folder> out.json
```

## W50 result (12-17 Dec, demand CF 277 / TC 272 / TN 278 / CB 66, week capacity 180 each)

| measure | by_model | CP-SAT (30/day only) | CP-SAT + machines | v2 hand |
|---|---|---|---|---|
| complete units in the week | 200 | 200 | 203 | 195 |
| parts cut but their unit not complete by Thu | 68 | 30 | 41 | 77 |
| complete units whose parts were cut on different days | 30 | 38 | 31 | 36 |
| delivery cost (lower = better) | 11887 | 11811 | 11868 | 11733 |
| old backlog left for next week | 0 | 0 | 1 | 0 |
| sheets to issue | 630 | 614 | 527 | 643 |
| sheet use (net / issued, ERP rates) | 94.7 % | 93.6 % | 95.0 % | 94.4 % |
| blocks (cutting programs) | 65 | 78 | 70 | 65 |
| Bodor hours, busiest day (2 lasers = 44 h) | 83.0 | 72.8 | 44.0 | 70.0 |
| days over Bodor hours / over fin machine | 5 / 3 | 4 / 2 | 0 / 0 | 5 / 2 |
| run time | < 1 s | 4 min | 6 min | by hand |

Readings: with the 30-a-day rule alone CP-SAT gains little (sheets -2.5 %, half the leftover parts at week end, but more
programs and 4 minutes). Its real difference is the machine rules: by_model and the hand plan ask up to 83 / 70 Bodor
hours a day against 44 (about 105 sheets a day; Beda's cutting averages about 90), and CP-SAT keeps every day inside
the Bodor and fin limits with the same complete units. The solver never proved its stages optimal in 120 s, and with
several workers it is not repeatable (D035): a method built on it needs one worker and a fixed work limit. The minutes
per sheet in `sheet_cut_times.csv` are Medium-Low confidence. Units and sheets are measured whole-unit with the plan's
ERP rates: v2's piece-level deductions and the nesting's own sheets are not in these numbers.
