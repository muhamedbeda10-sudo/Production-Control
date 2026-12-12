# A laser's handling time per sheet is learned from the cutting papers and saved only once approved

Assistant ideas 12-12 (#509, idea 22; #526). Builds on ADR 0057 (laser time from each laser's cut parameters and its speed setting), ADR 0014 (Plant setup owns the machines), ADR 0061 (the assistant changes data on a card, with the person's rights) and ADR 0012 (Bodor hours are information only).

ADR 0057's rule times the cut and the pierces only: the plant's one timed sheet took 38 min where the rule gives 25.9, and the rest (loading, unloading, moving between contours, the operator) is in no figure. The planner's Bodor hours therefore read short, and every week's papers say by how much. Beda 12-12 (card "How should the real laser times count the sheet-handling time the formula leaves out?"): **a separate handling time per laser**, learned from the papers, proposed on a card beside the cut speed, and put into Plant setup only after he approves. Asked on a second card how to count the sheets of a shift (the papers record pieces, not sheets), the recommended answer was taken while it waits: estimate them from the pieces' area at the plan's nest utilization.

## Decision

1. **A new figure in the one rule** (`plan_build/plan/cut_time.py`): minutes = cut length / (cut speed x speed setting) + pierces x time per pierce + **sheets x handling per sheet**, the sheets in 1220 x 2440 sheets (`std`, else the row's sheets). Still no factor anywhere.
2. **The handling time is the machine's**, in Plant setup: "Handling (min / sheet)" (`Machine.handlingMinPerSheet`, blank = none, 0 < m <= 120 kept by the database too). It rides in the build's machine record (`PLAN_MACHINES.handling`, beside `speed`, ADR 0054). A build or an app older than this reads none: the hours are as before.
3. **The papers are timed by the planner, by the same rule** (`plan_build/plan/piece_times.py`, `POST /planning/api/cut_time/pieces`): a parts row = its pieces of the library part its parts map names (exact name first, else one holding the other, as the Machine plan reads it); a whole component = every laser part of that component of the BoM, by its pieces a unit. Per row: cut minutes at the parameter speed (100 %), pierce minutes, and sheets = the pieces' area over a 1220 x 2440 sheet at the nest utilization learned for that plate. A row the library cannot time is said, never guessed. A plate's material is read by one rule for the plan and this (`plan_build/plan/materials.py`, moved out of `plan.py`).
4. **The app sets them against the hours, a laser day at a time** (`lib/server/laserTimes.ts`, the fit in `lib/domain/laserTimes.ts`): worked minutes = each shift the laser has a paper row on, Plant setup's shift hours plus its overtime when the lasers' crew attendance paper has overtime that shift; less the machine's stops that started in those shifts (whole, by start time: the day shift from 07:00, the night shift from 19:00 to 07:00; a stop with no start time on its day). Then worked - stops - pierce = cut / setting + sheets x handling, least squares over the days, no intercept. A day is left out (and named) when a shift of it has no attendance paper, more than 10 % of its paper rows could not be timed, or nothing was timed.
5. **What is proposed**: the handling with the speed setting held at Plant setup's (the setting is read off the machine, ADR 0057); the setting too only when both fitted together are pinned down (standard error at most 15 % of the setting and 25 % of the handling, and at least 5 points from Plant setup's). Nothing before 10 usable days, nor when the days disagree (handling's standard error above 25 % of it), nor a handling of 0 or less, nor what Plant setup already holds.
6. **Only an approved card writes it** (`propose_laser_times`, key `plant.manage`, action `plant.lasers`): the card works the figures out again from the papers (the assistant types none), shows each before -> after and what it rests on, and saves them as the person by Plant setup's own save (`saveMachineRecord`, moved out of the screen's action into `lib/server/plant.ts`; the same checks), only while the machine stays as it was read; Machine's audit trigger keeps it in Change history. Typed on Plant setup by hand it is the same field. Reading them is `get_laser_times` (action `laserTimes.read`, where Plant setup is seen).
7. **Hours stay information** (ADR 0012).

## Considered Options

- **Store a factor** (real over computed). Rejected again (ADR 0057): it hides which part of the time is wrong; the speed setting and the handling are each a thing the plant can check.
- **One handling time for both lasers.** Rejected by Beda (card): the two Bodors load different plate and crews.
- **Learn the speed setting and the handling together, always.** Rejected: on the papers both rise with the work of the day, so the pair is pinned down only by many days of different mixes; the setting is proposed only when it is.
- **Count sheets by a sheet count on the paper.** Left to Beda's second card: it needs a new box on the paper and reading it; the area estimate works on the papers as they are.
- **Fit in the planner.** Rejected: the papers, the shifts, the attendance and the stops are the app's; the planner only times pieces, by its own rule.

## Consequences

- On the seed's papers (03-12 to 08-12, six days a laser, 11 h shifts) the days disagree widely (handling from -15 to +58 min a sheet a day; a paper is not always written the day its pieces were cut, some rows have no library part), so nothing is proposed: a proposal waits for 10 clean days a laser. The answer says so with each day's figures.
- Idle time with no stop recorded reads as handling; a laser that waited for plate reads slow. The answer says what it rests on; Beda approves the figure, nothing is saved by itself.
- Every plan built after an approval has longer Bodor hours (sheets x handling) and the day's share between the Bodors weighs it; days, quantities and pull-aheads do not change (hours are information).
- The What-if's laser days and the Capacity notes name the handling per laser beside the speed setting.
- The planner API number goes 1 -> 2 (the new call and the machine record's `handling`): an app and a planner out of step say so on Planning.
- A shift's hours are Plant setup's (8 + 3 overtime); a plant change of the shifts there moves the fit with it.
