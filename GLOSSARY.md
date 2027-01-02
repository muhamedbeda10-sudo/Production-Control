# Production Control

The factory's production control: planning, cutting, recording and tracking the making of transformers, LV panels and meter boxes, from the monthly plan to delivery.

Each term gives the words to avoid (_Avoid_) and its one Arabic word (_Arabic_), the word the assistant and the Arabic replies use (`docs/naming.md`).

## Lines and orders

**Line**:
One of the three product lines: transformers (**TR**), the LV panels USS, PSS, LSS and SLP (**LV**; LSS and SLP are made as PSS) and meter boxes (**MB**) (ADR 0026). Every feature applies to all three unless a line has nothing it applies to. LV and MB share one attendance paper.
_Avoid_: TX in prose (the code's name for TR), product family
_Arabic_: الخط

**Shop**:
One of the plant's two floors: the transformers' shop and the box shop, which makes the **LV** panels and the **MB** meter boxes on one punching, bending and painting floor. Attendance, capacity and machines are kept per shop; the box shop is written LV.
_Avoid_: line (for the shop), department
_Arabic_: الورشة

**Meter box (MB)**:
The **MB** line's product, tracked part by part (Body, Bottom, doors, Glass, Aluminum).
_Avoid_: SMB / DMB in prose (they are its models)
_Arabic_: الميتر بوكس

**SO**:
A sales order (in the MTR, the project's SOI#); it holds one or more **MOs**.
_Avoid_: project (alone), SOI in prose
_Arabic_: أمر البيع

**MO**:
A manufacturing order: a quantity of one **BoM** to make, on a plan month (and for TR a week). The unit every figure is counted on.
_Avoid_: order (alone), job
_Arabic_: أمر التصنيع

**BoM**:
The model of a product (its bill of materials), which fixes its **Components** and parts.
_Avoid_: model number, MSN (the MTR's column name)
_Arabic_: الموديل (قائمة المواد)

**FG**:
The finished-good code of a product on the ERP; a record may name the FG without a **BoM**.
_Arabic_: كود المنتج التام

**Component**:
A part group of a unit that is tracked on its own: for TR Core Frame (CF), Top Cover (TC), Tank (TN), Cable Box (CB), Fins, Mono Box, Arrester Bracket; for LV the panel's parts (Enclosure, Skid base); for MB the meter box's parts.
_Avoid_: item, sub-assembly
_Arabic_: المكوّن

**Assembly**:
One of the four TR **Components** the cutting planner plans: CF, TC, TN, CB.
_Arabic_: التجميعة

**Key part**:
A part a **Component** cannot be a whole **Unit** without; the other parts are secondary and show only as pieces.
_Avoid_: mandatory part, set part
_Arabic_: الجزء الأساسي

**Paper form**:
A printed daily-output paper a shop fills (Setup › Forms): its line, department, stage, machines and revision, its PDF, and its **Form codes**, what each code or legend number written on it counts as (plan line, component, **Parts #**, stage, FG). Papers are read by their form's codes (#1059).
_Avoid_: template, sheet layout
_Arabic_: الفورم

**Part group**:
An old parts map line that pooled several drawing parts under one **Parts #**, kept for the papers recorded on it: their pieces count on its single parts by their pieces per unit; it is no part of the **Unit** itself (ADR 0100).
_Avoid_: combined part, group line
_Arabic_: مجموعة قطع

**Stage**:
One making step a part passes: Cutting, Bending (Press for meter boxes), Welding, Shot blasting, Painting. A part's **finishing stage** is the last it needs.
_Avoid_: process, operation
_Arabic_: المرحلة

**Routing**:
The steps each **Component** of a line passes, in order (and a part's own, by its **Parts #**, where it differs): each step's **Stage**, the machines a paper may name for it, and the step the component is finished at. One table the engine reads its stages from; a paper row on a stage or machine its route lacks is **Off route** (ADR 0097).
_Avoid_: route (alone: the engine's `routes` are the paper BoM corrections), process flow
_Arabic_: المسار / الراوتينج

**Cutting program**:
One sheet layout the punch cuts for a panel's project. The project's list, each program run once, cuts one unit; so its units at Cutting are the **runs** of the program run least (ADR 0150). One sheet on the paper = one run.
_Avoid_: nesting (the making of the layout), part
_Arabic_: برنامج التقطيع

**OSP**:
A **Component** of an **MO** made outside (outsourced); like "-" (not in the **BoM**), it counts neither for nor against.
_Arabic_: تصنيع خارجي

## Recording and tracking

**Machine**:
A machine of the plant, named as the papers write it (Bodor 1 (B4-09), GF, B5-24), with its asset code when it has one, its department and work centre. One list (Factory settings › Machines): papers are checked against it and stops are recorded on it (ADR 0114).
_Avoid_: paper machine name, work centre (as a record), Plant setup machine
_Arabic_: مكنة

**Paper**:
A shift paper from the floor (production per machine, or attendance), photographed, kept with the rows recorded from it.
_Avoid_: sheet, form (the printed blank is the form)
_Arabic_: الورقة

**Missing parts**:
What an MO started and not finished still lacks to finish the order at each stage of its components, up to the finish step: the units left, and at a stage recorded by Parts # each part's pieces left and short for the next unit (report "Missing parts", #1130). Read off the **Parts window**; Delivery / the MTR is not a stage of it.
_Avoid_: shortages, gaps (Gaps are the parts maps')

**Closed without papers**:
An MO's stage (or a part that is not key) counted done because a later stage or the MTR shows it done, while its own **Papers** show less since tracking started: the papers its department still owes (report "Closed without papers", #1115). Not a figure of its own: the floors of the roll-back, listed.
_Avoid_: below a later stage (the old Data quality list), stage order
_Arabic_: اتقفل من غير ورق

**Facts**:
The engine's own figures of each recorded day stored as rows (an MO's stages, its parts' pieces, each paper row and what counted of it), rebuilt whenever the inputs change: what a report or a query reads so its numbers are the app's, never a rule of their own (ADR 0119).
_Avoid_: fact table (alone), snapshot, cache
_Arabic_: جدول الحقائق

**Extra work**:
A paper's line that is on no plan and no parts map (a logo plate, a part cut again, a repair, a repaint, a part made beyond the plan), kept with its paper by kind (Recut, Repair, Repaint, Rework, Scrap, Extra part, Other) and shown with the machine's work, never counted in a plan figure (ADR 0090).
_Avoid_: off-plan production, loose pieces
_Arabic_: شغل زيادة

**API token**:
A secret key the owner makes for one account on Users: a program outside the browser (a Claude session) that carries it works the app through `/api/v1` as that account, with its rights, through the assistant's tools (ADR 0076). Shown once; ends at its date or when revoked.
_Avoid_: password (a person signs in with theirs)
_Arabic_: مفتاح الربط

**Log**:
Every recorded row of production and attendance, with its **Paper**. A wrong row is voided, never deleted.
_Avoid_: entries, daily log
_Arabic_: السجل

**Opening**:
What was already done on an **MO** before recording began, typed once per **Stage**.
_Avoid_: balance (a balance is what a weekly plan carries over)
_Arabic_: الرصيد الافتتاحي

**Count**:
What was found done on the floor for an **MO**, **Stage** and part at the end of a day, in plan units. From the next day it replaces the **Opening** and every **Paper** up to that day; papers after it add on top.
_Avoid_: correction, adjustment (nothing is changed: the papers stay in the **Log**)
_Arabic_: الجرد

**MTR**:
The material transfer report: what was handed from the factory to the next area, per **SO** and **BoM**. A TR component supplied in the MTR is delivered.
_Avoid_: supply sheet, delivery note
_Arabic_: تقرير تسليم الخامات (MTR)

**MTR item**:
A product name as the **MTR** writes it, and the component it supplies. Case, dashes and spaces do not matter. Items of one component with a **pair part** (HV, LV) make one unit together: an HV and an LV cable box are one Cable Box. An **accessory** (Top Cover Support, Inspection Cover …) is supplied and counts on no component.
_Avoid_: MTR product, MTR code

**Weekly plan in force**:
The newest weekly plan whose week (from Saturday) has started on the report day; it alone decides whether a TR **MO** is **Delayed**, with its **Backlog**.
_Arabic_: الخطة الأسبوعية السارية

**Backlog**:
What earlier weekly plans dated for an **MO**'s component and it has not made: the balance lines the planner writes (`BLNC FRM WEEK-xx`), plus what the app adds when a weekly plan forgot to carry it (shown in green as +qty and the week it comes from, e.g. +2 W48). It closes first: made fills the oldest week first.
_Avoid_: carry-over, leftover
_Arabic_: المتأخرات (الباك لوج)

**Done**:
Whole **Units** of an **MO** with every applicable **Component** at its finishing stage.
_Avoid_: complete sets, finished (Finished is the status)
_Arabic_: المنتهي

**Made**:
**Units** whose last missing piece was recorded that day or shift.
_Avoid_: produced, output (alone)
_Arabic_: المُنتَج في اليوم

**Unrecorded day**:
A working day on which a line has no production paper and no "No production" tick: its **Made** is unknown, so a chart of days leaves it empty ("No paper"), never 0. A recorded day that finished nothing is a 0; the plant's day off is Off.
_Avoid_: gap (a **Gap** is something else), zero day
_Arabic_: يوم غير مسجل

**BoM map**:
The reading of one **BoM** (or one **MO**) down to each part: its MOs, each component's stages and what each waits on, each **Parts #** at every stage with its drawing names; its landing lists the **Active BoMs**: those with an open MO on the plans or on the weekly sheet in force (ADR 0065).
_Avoid_: BOM tree (alone), routing map
_Arabic_: خريطة البوم

**Achievement**:
How far an **MO** is, from 0 to 100%: the average of its **Components**, each the average of its making **Stages**.
_Avoid_: progress, completion
_Arabic_: نسبة الإنجاز

**Delayed**:
A TR **MO** with **Backlog** in the **Weekly plan in force**, or past one of its dates there with the component not delivered; an LV or MB **MO** past the end of its plan month.
_Avoid_: late (alone), overdue
_Arabic_: متأخر

**At risk**:
An open **MO** not **Delayed** yet, due within 3 working days, whose **Projected finish** falls after its due day (ADR 0062).
_Avoid_: late, behind
_Arabic_: معرّض للتأخير

**Stopped**:
An **MO** started and not finished on which no paper was placed on its line's last 2 recorded days; it waits at its first making stage not done, or on hold (ADR 0063).
_Avoid_: stuck (in the app's words), idle
_Arabic_: واقف

**Target**:
What a day is held to (units a day; a machine's in pieces), set by management on Factory settings › Targets: a **Line**'s, or narrower (a stage, a **Component**, a machine), valid from a day to a day. Each day is judged by the most specific target valid on it, so a past period keeps the target it had (ADR 0123).
_Avoid_: goal, capacity (the planner's figure)
_Arabic_: التارجت

**Projected finish**:
The day the line would finish an open **MO** at its pace: what the line still has to make up to it, by plan rank, over the line's target a day, on working days.
_Avoid_: forecast, ETA
_Arabic_: الانتهاء المتوقع

**Delay note**:
What is typed on a **Delayed** **MO** for management: a reason from one fixed list, a recovery plan (one line) and an expected completion date (else the engine's computed one). Kept as an MO Follow-up row, newest up to the report day wins (ADR 0101).
_Avoid_: comment, remark
_Arabic_: سبب التأخير وخطة التعافي

**Report**:
A tab on Reports: a definition kept as data (its filters, pages, sections and blocks over **Report sources**) that the screen, its Excel file and its PDF all show the same way; Claude adds or changes one through the API with no release (ADR 0107).
_Avoid_: dashboard
_Arabic_: تقرير

**Report source**:
One of the app's fixed sets of rows a **Report** may read (the lines, the orders, the papers, the MTR …), each a read of what the engine and the screens already compute, with its named columns. A new kind of data is a new source and needs a release; a report never computes a figure of its own.
_Avoid_: dataset, query, table (alone)
_Arabic_: مصدر التقرير

**Report look**:
What a report's definition says about how it looks: the Excel file's font, sizes and colours, and the accents, card styles, chart colours and table density of its blocks; changed through the API like the rest of the **Report**.
_Avoid_: theme, style sheet

**Table view**:
What a table of the app opens with, kept as data: its sort, the values its column filters keep, and its named **Saved views** (one pick of the View list each); with the progress colour limits, a screen's look changed through the API with no release (ADR 0115). A table's column order is the account's own layout, not part of it.
_Avoid_: table preset, layout

**Report readiness**:
What a report day's figures are worth before they are sent, shown on the report's tab: Blocked (no production recorded on the day asked, or an engine check failed: do not send) or Needs review (missing papers, production without attendance, Data quality findings, delayed MOs without a reason, a line without a target), each finding with its own screen (ADR 0107). It never changes a figure and never stops an export.
_Avoid_: report copy (gone with ADR 0102), validation
_Arabic_: جاهزية التقرير

**Closing**:
Confirming on the ERP (Odoo) an **MO** the factory finished: a TR component when delivered, an LV or MB order when painted.
_Avoid_: close-out (the old name)
_Arabic_: الإقفال

**Number lock**:
The fingerprint of every figure the tracking engine works out on every recorded day and shift; a refactor keeps it identical, a rule change takes it again. The **screen lock** does the same for every screen's rows (the Excel lock left with the old report file, ADR 0113).
_Avoid_: snapshot, golden file
_Arabic_: قفل الأرقام

**Consistency check**:
One of the engine's checks that the same number is the same wherever it shows.
_Avoid_: rule check (a rule is a decision), self check
_Arabic_: فحص الاتساق

## Nesting

**Block**:
All the pieces one plan day cuts on one machine from one material, thickness and **Sheet size**; the unit that is nested.
_Avoid_: batch, job
_Arabic_: البلوك

**Free nesting**:
A list of Bodor parts and pieces nested without a plan (Planning › Free nesting): the plan's own rows of each part and the plan's own nest, every model of a material, thickness and **Sheet size** in one **Block**; it gives drawings and DXF files and writes nothing to a plan or to the machines (ADR 0039). It can be filled **from orders**: the picked MOs' pieces left to cut, as the cutting papers record them per part # (#392). The free space its sheets leave is filled from this week's plan, nearest due date first, never an extra sheet (#398).
_Avoid_: manual nesting, quick nest
_Arabic_: تعشيق حر

**Sheet size**:
The stock plate the block is cut from, short side x long side in mm (1220x2440, 1500x3000).
_Arabic_: مقاس اللوح

**Unit**:
One transformer (or LV panel) of a model, in a plan row; its pieces of one thickness are the parts it needs times their quantity per unit.
_Avoid_: set, piece
_Arabic_: الوحدة

**Repeat kit**:
The pieces of K **Units** of one model nested once and cut again and again; K is the **Kit size**.
_Avoid_: unit nest, template
_Arabic_: الطقم المتكرر

**Pace**:
What a **Component** makes at a stage a day on its line: its output over the line's last 10 recorded days, ÷ those days (a day off is no day). When the papers give none, the component's own **Target**, marked as such (ADR 0125).
_Avoid_: rate, speed, capacity
_Arabic_: المعدل الفعلي

**Waiting between departments**:
Units of a **Component** done at one stage of its route and not yet at the next, over the open **MO**s; TR's last step is the MTR (painted, not supplied). The step whose queue takes longest at its **Pace** is the component's bottleneck (ADR 0125).
_Avoid_: WIP (in prose), backlog (that is ADR 0049's)
_Arabic_: الواقف بين الأقسام

**Finish at the pace**:
The day an open **MO**'s **Component** finishes at the floor's **Pace**: what the MOs up to it in plan order owe each stage, over that stage's pace, the slowest stage setting the day. Not the engine's **Projected finish** (the line's target) (ADR 0125).
_Avoid_: ETA, forecast (alone)
_Arabic_: الانتهاء المتوقع بالمعدل الفعلي

**Kit size**:
How many **Units** one **Repeat kit** holds. The operator chooses it so the kit fills its sheets (3 units per sheet, or 3 units on 2 sheets).
_Avoid_: K (in prose), units per layout
_Arabic_: حجم الطقم

**Rest nest**:
The nest of the pieces left after the last whole **Repeat kit** copy: units that do not make a whole kit and loose pieces.
_Avoid_: tail nest, remainder
_Arabic_: تعشيقة الباقي

**Repeat + fill**:
The one way a plan is nested (ADR 0073): a **Block** is cut as copies of its **Repeat kit**, then its **Rest nest**, and the free space of its sheets is filled with pieces pulled ahead from later days. A block takes the mixed layout when that needs fewer sheets and not more programs; rectangles are the fallback. Operator, Full hybrid and Auto were removed with the nest mode setting.
_Avoid_: nesting method, nest mode, Operator, Full hybrid, Auto
_Arabic_: تكرار وتكملة

**Weak sheet**:
A drawn sheet of a nesting used under the low-use limit (NR42, 40 % of the sheet); the engine marks its layout "cut from a remnant". Counted per thickness in a nesting's use figures (#465) beside the operator's own weak sheets in the nesting bench.
_Avoid_: bad sheet, low sheet, empty sheet
_Arabic_: لوح ضعيف

**Cutting program**:
One distinct sheet layout; every sheet with the same parts in the same places is the same program.
_Avoid_: layout (alone), nest result
_Arabic_: برنامج القص

**Operator pattern**:
A sheet layout the operator really cut in CypNest for a model and thickness: which pieces of how many **Units**, where, on which **Sheet size**, at what **Utilization**.
_Avoid_: old nest, template
_Arabic_: نموذج المشغّل

**Pattern library**:
All **Operator patterns**, found by **Sheet size** and thickness. A pattern is reused as it is when all its pieces are the same parts (same size and shape, any model) as parts to be cut now; for a new model the nearest model's pattern is the target to match.
_Avoid_: nest library (that name is the index of operator nest files)
_Arabic_: مكتبة النماذج

**Filler**:
A small part (arrester bracket, pushing plate, support plate, earthing, 5 mm cable box welding part) that never opens a sheet of its own; it goes into free space.
_Arabic_: قطعة مالئة

**Part-in-hole**:
A small piece placed inside the cut-out of a bigger piece (the top plate window, a pressing beam window).
_Avoid_: part-in-part, nesting inside
_Arabic_: قطعة داخل فتحة

**Edge**:
The strip along the sheet border that no piece may enter.
_Avoid_: margin, plate margin (CypNest's word)
_Arabic_: الحافة

**Common line**:
Two pieces touching with gap 0, so one cut separates both.
_Arabic_: خط قص مشترك

**Utilization**:
True area of the pieces on a sheet divided by the sheet area (CypNest's definition).
_Avoid_: efficiency, yield
_Arabic_: نسبة الاستغلال

**Split piece**:
One drawn part cut as two smaller pieces to be welded back, as the operator sometimes does to fit a sheet. Only cut when the drawing or library has the two pieces.
_Arabic_: قطعة مقسومة

## Planning

**Planning library**:
Setup › Parts maps and Factory settings: the parts maps and the gaps (the **BoM tables**), beside the Factory settings, kept in the app's database (ADR 0043). The models and cut parts left 15-12 (ADR 0112): the cutting planner is a separate application with its own copy (ADR 0110).
_Avoid_: cutting library, library CSVs, planner database
_Arabic_: مكتبة التخطيط

**Gap**:
What a BoM's parts map still lacks: a finding of the parts check of the active BoMs (no map, a line the map's check refuses), or a row kept by hand (a **Temporary parts map**). All of them stand beside the maps, Setup › Parts maps; other screens count them and link there. Not the engine's paper gaps (missing papers).
_Avoid_: map gaps list, missing maps (for the whole), paper gaps (a different thing)
_Arabic_: النواقص

**Parts map**:
The list of a **BoM**'s parts the app counts by: each **Parts #** with its component, its pieces a unit and its drawing names. It is seen, added to and corrected on Setup › Parts maps, or in one order's page.
_Avoid_: BOM tree, parts list
_Arabic_: خريطة الأجزاء

**Temporary parts map**:
A parts map copied from another BoM until the real one comes, kept as a **Gap** row whose issue starts "Temporary parts map" (Gaps › Temporary maps).

**Assistant**:
What answers questions beside the pages out of the app's own figures (ADR 0142). It reads and explains; it writes no figure itself.
_Avoid_: chat, bot, AI
_Arabic_: المساعد

## The cutting planner

**Laser cut parameters**:
A laser's cut speed (mm/s) and time of one pierce (s) for a material class (Carbon or Stainless) and a thickness, as read off the machine. A table of the planner's own library (`02_Machines/laser_cut_params.csv`; not in the app since ADR 0110); with the machine's **Speed setting** they give the minutes of a laser row: cut length / (cut speed x speed setting) + pierces x pierce time (ADR 0057).
_Avoid_: sheet cut times (the old minutes per sheet by thickness), cut factor
_Arabic_: بارامترات قص الليزر

**Speed setting**:
The share of its parameter speed a machine really cuts at, kept in the planner's `machines.csv` as `speed_pct` (blank = 100; 35 on the two Bodors, Beda 12-12; Plant setup's "Cutting speed (%)" until ADR 0110).
_Avoid_: factor, override, correction
_Arabic_: نسبة سرعة القص

**Handling per sheet**:
A laser's minutes to load, unload and handle one 1220 x 2440 sheet, kept in the planner's `machines.csv` as `handling_min_sheet` (blank = none). Added to a laser row's minutes as sheets x handling (Plant setup's "Handling (min / sheet)" until ADR 0110).
_Avoid_: factor, sheet change time (alone), overhead
_Arabic_: زمن تداول اللوح

**Plan method**:
How the days of a plan are chosen: **Batch by model** (the one automatic way: a model's sets together, days packed full), **Fit the nesting** (opt-in, Batch by model's plan made for the operator's nesting) or **Manual** (the person's own Day layout). As file, Complete sets, Least scrap and the fixed split per day were removed (ADR 0073).
_Avoid_: objective, mode
_Arabic_: طريقة التخطيط

**Fit the nesting**:
The **Plan method** made for the operator's nesting (ADR 0067): Batch by model's plan, each day held to the **Sheets a day** and a light day filled with whole later BoMs (**Units cut ahead**). Opt-in; the only method whose day may pass the 30 units of an assembly.
_Avoid_: nesting plan, smart plan, levelled plan
_Arabic_: خطة تناسب النستينج

**Sheets a day**:
The net sheets a day of a **Fit the nesting** plan may hold (default 90, what the two lasers really cut; typed on New plan). A limit only in that method; everywhere else sheets per day are information.
_Avoid_: sheet capacity, sheets cap
_Arabic_: ألواح اليوم

**Units cut ahead**:
The units a **Fit the nesting** day cuts earlier than Batch by model had them, a whole BoM at a time; shown per day and assembly. Not the nesting's **pull-ahead** (pieces moved between days to fill a sheet), and not the same figure as the **Units over the day limit**.
_Avoid_: pulled units, extra units, overflow
_Arabic_: وحدات مقدَّمة

**Units over the day limit**:
The units of an assembly a **Fit the nesting** day holds above its day limit (30), on purpose: the release check and the capacity view read them as part of that day. No other **Plan method** has any.
_Avoid_: brought-forward units, allowance
_Arabic_: وحدات فوق حد اليوم

**Orders first**:
The order lines (model + SO + MO) a **Fit the nesting** plan cuts before everything else, the backlog too, in the order picked on New plan (ADR 0069). An input of that one plan; not the "Models to cut first" list, and not a What-if's urgent order (a new order added to the demand).
_Avoid_: priority orders, rush orders
_Arabic_: أوردرات أولاً

**Typed oven day**:
An oven loading day typed for an order line in one **Fit the nesting** plan (ADR 0069): the line's cutting is due that day less the lead days, for this plan only. The weekly sheet and the Plan Tracker keep their own days.
_Avoid_: due override, delivery override, promised date
_Arabic_: يوم فرن مكتوب للخطة

**Split by units**:
How a **Fit the nesting** plan divides a (model, thickness) group that leaves one laser with most of the day (ADR 0070): the group's last units go to the other laser that cuts the thickness, a whole unit at a time (unit k of an order line: its pieces of that thickness on one laser). Each laser's rows carry their own units and pieces. Every other **Plan method** keeps a group whole on one laser.
_Avoid_: split by sheets, split by order, balanced nest
_Arabic_: تقسيم بالوحدات

**Cut already**:
The pieces of an order's item a new cutting plan leaves out because they are cut (ADR 0071): recorded on the cutting papers beyond the order's complete units, or cut ahead by an older plan's nesting. Counted per part; the plan's rows ask what is left, and the Machine plan shows them on the line as carried pieces (a row cut already in full is still a line there, done from the start). Not the **Units cut ahead** of Fit the nesting (whole units a day cuts early).
_Avoid_: pre-cut stock, piece credit
_Arabic_: اتقص قبل كده

**Re-plan**:
A new cutting plan of an accepted **Fit the nesting** plan, built from the recorded production (ADR 0072): the accepted plan keeps its **Frozen day** and the days before it, and the re-plan plans, from the next working day, the units that plan has not cut and does not keep, with the same method, settings and weekly sheet. A plan of its own (release check, Accept, nesting) that shows what it moved before Accept; a re-plan can be planned again. Not a **What-if** (nothing is built there), and not Generate nesting (the same days and units, nested).
_Avoid_: plan repair, rolling plan, plan update
_Arabic_: إعادة تخطيط

**Frozen day**:
The day an accepted plan keeps whole when it is planned again (ADR 0072): its first day still to come when the **Re-plan** is built, today when the plan cuts today. With every day before it, the plan's kept days: their rows, nesting and issue lists do not change, and their pieces stay theirs. The re-plan starts the working day after it.
_Avoid_: locked day, freeze day
_Arabic_: اليوم المثبَّت

**Manual plan**:
A plan whose days Beda chooses in the editor; the planner checks it and builds it like any other plan.
_Avoid_: hand plan, custom plan
_Arabic_: خطة يدوية

**Day layout**:
The units of each **Order line** on each day of a **Manual plan**, in Beda's order inside the day.
_Avoid_: layout (alone: a sheet's layout is a **Cutting program**), draft (the day layout saved before building), arrangement
_Arabic_: توزيع اليوم

**Order line**:
One model + **SO** + **MO** of the demand, with its open **Units** of each **Assembly**.
_Avoid_: row, order (alone)
_Arabic_: سطر الطلب

**Request**:
Units of a component asked of a department for an order by a day, or a plain sentence with a day; followed by the papers (`DeptAsk`, ADR 0146).
_Avoid_: task, ticket, order (that is a manufacturing order)
_Arabic_: طلب من قسم

**Machine plan**:
What each machine and station is to work on in the next working days, in its turn and at its usual day. Worked out each time; only the turn set by hand, the crew and the approved days are kept (`MachineQueue`, `MachineDayPlan`, ADR 0153).
_Avoid_: machine schedule
_Arabic_: خطة الماكينات

**Macro**:
A name and its steps in order, run by one press in the round menu or the search: each step opens a page as it was set up and may take a report's Excel file. It saves no record
_Avoid_: round, shortcut, script
_Arabic_: ماكرو
