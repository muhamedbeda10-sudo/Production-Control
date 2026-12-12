# 22. Capacity — what each stage can make, the bottleneck, orders loaded before promising

**Where:** Planning → **Capacity** (`/capacity`), both lines (spec #119; decision D188 in the planning library (was D122 before the 08-12 branch merge)).
Anyone who sees the tab reads it; changing the setup and saving a simulation take **Capacity — manage** (`capacity.manage`, Planning card on Users & Permissions).

## One model, three views
The model is the plant's machines (Plant setup) with their shifts, the labour pools (worker departments), and the items the plant makes with their routes (`CapItem`, `CapStep`).
The maths is pure and tested (`lib/domain/capacity.ts`); the reads are `lib/server/capacity.ts`; the screen is `app/capacity`.

- **Daily**: the day's mix (each item's daily target: transformers 30 of each assembly at every stage, USS 10, meter boxes 150 single + 150 double) against each machine group's and labour pool's day.
  It shows each resource's load in red over 100 %, amber from 85 %, the **bottleneck** (the highest load against capacity), what each item is expected to make in this mix, the most of it alone, and complete transformer sets a day.
  The transformers are costed at one kVA: the one most open orders are by default, or the one typed.
- **Load orders**: the Plan Tracker's open orders, both lines (the tracking engine's TX / MB / LV plans; the urgent first, then the plan's own order) and what-if orders, loaded on the plant from a day for N working days (Fridays off). The **Weekly plan** box takes only the orders of one weekly plan (its week number, as on the Plan Tracker's Weekly view).
  Each stage works the orders in that order; an order is done the day its last stage reaches it, and late after its first delivery day in the engine's Weekly Plan tab (as the Plan Tracker's Delayed, D122).
  A transformer order loads what each stage still has to do of it by the Plan Tracker's own figures (Required less Fab / Weld / SHB / Paint, less what is bought in); an LV order its Plan Tracker stage cells (a meter box at the average of its parts, D221). Since 10-12 nothing here reads the old order registry or Daily log (deleted 09-12).
  A simulation is saved by name (it changes no order and no plan): **Open** shows it as saved, **Use** runs its inputs on today's orders and figures.
- **Setup**: every figure the others use, with its confidence and source — each machine's units, shifts, hours, overtime and availability, each labour pool's man-hours, each item's target and route, and the gaps (figures missing or of Low confidence).

## The rules
- Machine hours a day = units × shifts × (shift hours + overtime) × availability (default 2 × (8 + 3) h at 100 %).
- A labour pool's man-hours: the figure set on Setup, else the attendance's average of its last 20 recorded days (the engine's attendance rows: papers read and days typed on Shifts, both shifts added, present × the short shift + overtime people × the overtime hours as Shifts counts them, each department in its pool as Shifts' roster), else its active workers × the day shift's hours.
- A step's time per unit = load + run + finish minutes, or one machine's day ÷ units a machine-day; its man-minutes = the step's own, else the time × the crew.
- Setup (changeover) minutes count once for each order on a step's machines (10 min placeholder, Low).
- Steps of one number are variants: the order's FG, else the smallest kVA at or above the order's (the largest above them all; 500 kVA with a warning when the order has none), else the general one.
- A step with no time, or an item with no route, is a gap: it is listed, never guessed; an order none of whose items is costed gets no date ("Not costed").
- A complete unit is a transformer's set of assemblies; an LV order is one item, so the LV line has no "complete a day".

## Both lines
Transformers: CF, TC, TN, CB and the set (welding, shot blast, painting; CF not painted); cut on the two Bodors, fins on the fin machine, frame angles on the Hegstar, bending on the bending presses.
LV: USS (punched on the punches, bent, painted), single and double meter boxes (GR blanking, GF lasers, punches, the MB press, bending, painting) and FP; no welding or shot blast.

## For the assistant and the planner
`GET /api/planning/capacity` (`?kva=`) returns the Daily view; `POST /api/planning/capacity/simulate` loads orders (body: lines, planWeek, urgentOnly, mos, whatIf, whatIfFirst, startISO, days).
Both read only, and take the planner's key or a session that sees the Capacity tab.

## Seed and open data
The migration (`20261204120000_capacity`) seeded the routes from the plant's old standard times (Manpower plan, LV standard hours: Medium), the fin machine's rates (D030: High; since #418 step 5 a rate-a-day step on the fin machine alone is costed at the Planning library's fin rate of the order's kVA, `withFinRate`, the planner's figure, and Setup says so), and the meter-box rates from the LV manufacturing plans e-mail (Medium / Low).
What is still missing is the planning library's `02_Machines/capacity_gaps.csv`: the benders and their lines, the paint lines, real crews, setup times, the MB press, the GF and punch rates.

**Change history.** Every change to the capacity tables and to a machine's shifts is in the audit log, with who made it.
