# Plant setup

**Plant setup** (`/admin/plant`, Tools → Plant Setup) keeps where the machines stand: the plant's **places**, the **work centres** in each place, the **machines** in each centre, and **who works each machine** as a rule — both lines (`lib/domain/plant.ts`, tested; `lib/server/plant.ts`; `app/admin/plant`).
It is the first step of bringing the cutting plan into the app: a plan puts its work on a machine by the machine's **plan code**, so every machine a plan can use is defined here.
The page is behind its own key, **Plant setup — manage** (`plant.manage`, Admin tools card on Users & Permissions): without it the tools menu has no entry and the address sends the person home. The owner holds it with every other right; nobody else does until it is ticked.

**Places** (`Site`): the factory, a hall, a building — a code (`ATC`, `HALL-2`), a name and an order.
A place is deactivated once its work centres are; it is deleted only while it holds none.

**Work centres** (`WorkCenter`): machines of one department that do the same work, in one place — a code (`CUT-LASER`), a name, the place, the **department** (Fabrication, Welding, Shot blast, Painting) and the **kind of work** that department counts (`PLANT_CENTERS`: Laser / punch, Tube laser, Roll blanking, Fin folding, Bending; Welding; a Line for shot blast and painting), and the lines it works for (Transformers, LV Panels or both).
The department and kind are the `dept` and `center` every machine already carried: a machine in the centre takes both (`saveWorkCenter` writes them on its machines too), so the shift log's machine stops (`machineWorkCentre`) count a machine added here like the others — a test holds every kind of work to a centre the stops count.
A centre is deactivated once its machines are; it is deleted only while it holds none.

**Machines** (`Machine`): the plant's asset code (`B4-10`), a name, the work centre, an order, and what a plan needs to put work on it — the **plan code** (the cutting-plan library's id: `BOD1`, `PUN4`, `HEG`; unique), the **thinnest and thickest** it cuts in mm (blank = not limited), its **cutting speed (%)** (`cutSpeedPct`: the share of its laser cut parameters' speed it really cuts at, blank = 100; a plan's laser minutes use it, ADR 0057, #493) and the lines it works for — and a note; and **its rate** as the plant states it (`rate` "45-50", `rateUnit`, `rateSource`, `rateConfidence`; ADR 0043: Plant setup is the one capacity source, the planner reads it with the hours a day from `GET /api/planning/machines`).
A machine is never deleted: it is deactivated, and leaves the shift log's lists, keeping every stop, record, queue line and sheet cut that names it.
A machine with records keeps its department (`deptMoveRefusal`): it moves to another centre of the same department only, so its records stay where they were counted.
The page counts the Fabrication machines with no plan code yet.

**Who works it** (`WorkerMachine`): a machine's popup keeps its standing crew — any active worker, searched by name, ID or section, each marked **Main** where the machine is his own.
A worker has one main machine at most (a unique index); made main on one, he stops being main on his other.
A worker's card on Production Workers lists his machines, the main one first.
The day's attendance stays the shift log's: the crew is who works the machine as a rule, not who came today.

**What the migration placed** (`20261203170000_plant_setup`): one place, **ATC plant**; a work centre for each department and kind of work the machines carried (Laser & punch cutting, Tube laser, Fin folding, Roll blanking, Bending, Shot blast, Paint lines), each machine in its own; the plan codes the cutting-plan library names without doubt — `HEG` (B4-18, the tube laser), `GR` (B4-16, roll blanking), `FIN` (B5-02, 1.2–1.5 mm) — and 1–16 mm on the two Bodors (B4-10, B4-09).
The Bodors', punches' and GF lasers' plan codes are left for the planner: the library's BOD1/BOD2, PUN1–PUN4 and GF do not say which asset each one is.

**Change history.** Every change to the four tables is in the audit log (the `audit_rows` trigger): a place, a work centre, a machine, a machine's crew — with who made it and what each field was before and after.
