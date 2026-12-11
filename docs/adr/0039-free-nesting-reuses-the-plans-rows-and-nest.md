# Free nesting reuses the plan's rows and the plan's nest

#378 (Beda 10-12, item 4 of the nesting work): a screen to nest a free list of parts and quantities and get the DXF files, with no weekly plan. The planner already knows how to turn a model into Bodor rows (plan.py: material, thickness and sheet size per ERP, drawing sizes, the D073 part names) and how to nest a block (nesting.py: the method's settings, true shapes, repeat kits, the operator's programs, the drawings, nest_dxf). A second way to do either would drift from the plan.

So **Free nesting** (Planning › Free nesting, `/planning/free-nest/`) is an engine job that calls the plan's own code:

- `engine/plan_build/plan/free_nest.py parts <work> <model>`: plan.py on ONE unit of the model, every plan group; the rows are the parts the screen offers (the key: model, plan group, part, thickness, material, sheet size).
- `free_nest.py nest <job>`: the lines' rows are those unit rows with the pieces asked (sheets scaled), all on one `Bodor` and one day `Free`; nested through `nesting.nest_groups` (the same function a plan's build nests a day with), numbered, drawn with `nesting.draw`, exported with `nest_dxf.write_all`, and summed in `out/result.json`.
- Left out on purpose: pull-ahead, the D039 raise to the plan figure, the backlog, the machines' load and Plant setup's active machines (the operator picks the laser). Every model of a material + thickness + sheet size is one block, so different models share sheets.
- The app (`core/free_nest.py`) keeps the last 20 jobs in `97_App/data/free_nest/<id>/`, runs one at a time and never while the planner nests anything else (a plan build, a what-if, a comparison, a manual session, a DXF export; a plan build waits for a running free nesting), at the lower CPU priority of #377, with the shared nest cache (D082). Nothing is written to a plan, the backlog, the database or Production Control.

Transformers only: LV panels and meter boxes have no cutting library in the planner (ADR 0026: the line has nothing it applies to).

## Considered Options

- Nest the screen's parts directly with `nesting._nest` and rows built by the app: a second reading of the library (materials, sheet sizes, names) beside plan.py's.
- A "plan" of one day built through New plan: it needs a weekly plan, writes to 90_Plans and the backlog, and carries the plan's raise and pull-ahead.

## Consequences

- A change to how plan.py makes rows, or to how nesting.py nests, shows in Free nesting with no change here.
- The day's nest loop moved into `nesting.nest_groups` (no number changes: the build calls it the same way).
- A job's drawings and files are read through `/api/image` and `/api/download` (under `97_App/data`).

## Addendum (#392, 11-12): the free job may be filled from orders

Beda 11-12 (thread "Plan flexible nesting and part tracking"): nest exactly what is picked (an SO's MOs, some MOs, mixed with models and parts) and only **what is left to cut** = needed - the pieces recorded at Cutting per part # on the cutting papers, loose pieces included.

- Production Control is the one count of "cut": `GET /api/planning/order-parts` (planner key) gives the TR plan orders still to cut and, for the picked MOs, each part #'s needed / cut / left at Cutting from the engine's Parts window blocks (`orderPartsOf`, #390) and its drawings from its Parts Map line (`libNames`, #391; `lib/tracking/cuttingOrders.ts`). The planner keeps no second count.
- `core/free_nest.orders_lines` turns them into the job's lines through the plan's own rows of the model (the rows named as plan.py names them: D073 rating tag moved, the drawing size dropped): a part # left is split over its drawings' rows by their pieces per unit, rounded up; a component with no part # lines (no parts map) is cut by whole units (every Bodor row of it x the units left). It says per MO + part # what it added, or why not (cut in full, no drawing linked, not a Bodor laser part, BoM not in the library). The lines are then a free job's lines like any other: editable, nested as above, nothing written.
- Still transformers only.
