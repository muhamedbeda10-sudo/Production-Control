// The report sources (ADR 0107, #802): the app's fixed row sets a report may read. Each is a thin read of what the
// engine and the screens already compute (the server's loaders, lib/server/reports/sources.ts), named here with its
// columns so a definition is checked against them and the API's catalogue lists them. A new kind of data is a new
// entry here and a loader there: the one change to Reports that needs a release.

import type { Format } from "./spec";

/** What a source is read for: one day (as of it), a period (its days' rows), or now (as of today, whatever is picked). */
export type SourceGrain = "day" | "period" | "now";
/** Which of the report's filters a source takes (a line filter applies to every source with a `line` column). */
export type SourceInput = "day" | "period" | "shift" | "planMonth";

/** How a column derives from other columns (#883, #890): of its row, the sum of them (each times its weight `w` when
 *  given), the first less the second, that never below 0 (`left`), or the first ÷ the second; `capped` = over the rows of the same `by` values whose first column is not empty, the sum of the
 *  first capped at the second ÷ the sum of the second (a department's Achieved). The report's Excel file writes it as a
 *  formula: on its Data sheet over the row's own cells, and in a table over its operands' columns (sum, sub, div). */
export interface Calc { op: "sum" | "sub" | "left" | "div" | "capped"; of: readonly string[]; w?: readonly number[]; by?: readonly string[];
  /** Rounded to this many decimals (as the screen shows it). */
  round?: number }
export interface SourceColumn { id: string; label: string; format: Format; about?: string; calc?: Calc;
  /** The figure is held to a target (#1343): `by` of `of` is how far it came, which the screen fills its cell with; `key`
   *  names the same figure on another day. */
  reach?: Reach }
export interface Reach { by: string; of: string; key: readonly string[] }
/** How a day source's rows of several days add up when a report reads a period (#1212): `sum` groups the days' rows by
 *  `key`, adds the `add` fields, keeps every other field as the latest day's that holds one and rebuilds the derived
 *  columns and a units + pieces `cell` ("21 units + 54 pcs", as the engine writes it); `stack` lists each day's rows with
 *  their day (`onDay`). A day source without it reads the period's last recorded day (a state). */
export type DaysRule =
  | { kind: "sum"; key: readonly string[]; add: readonly string[]; cell?: { field: string; units: string; pieces: string; format: string } }
  | { kind: "stack" };
export interface SourceDef { id: string; title: string; about: string; grain: SourceGrain; takes: readonly SourceInput[]; columns: readonly SourceColumn[]; days?: DaysRule }

const c = (id: string, label: string, format: Format = "text", about?: string, calc?: Calc): SourceColumn => ({ id, label, format, ...(about ? { about } : {}), ...(calc ? { calc } : {}) });
const LINE = [c("line", "Line", "line", "TR, LV or MB"), c("lineName", "Line name")] as const;

export const REPORT_SOURCES = [
  {
    id: "lines", title: "Lines", grain: "day", takes: ["day", "shift", "planMonth"],
    about: "Each line where it stands on the day (the Dashboard's line cards): the plan's units, done, remaining, units complete and component achievement for the plan month picked (all when none), the delayed MOs, the day's whole-day output vs the target, and the stage most MOs wait at.",
    columns: [...LINE, c("mos", "MOs", "int"), c("open", "Open MOs", "int"), c("planned", "Planned units", "int"), c("done", "Done units", "int"), c("remaining", "Remaining", "int"),
      c("complete", "Units complete", "pct", "Whole units done ÷ planned"), c("achievement", "Components", "pct", "The average progress of all components, every stage counted"),
      c("delayed", "Delayed MOs", "int"), c("inProgress", "In progress", "int"), c("finished", "Finished", "int"),
      c("madeOnDay", "Made on the day", "int", "Whole units finished on the day, day + night"), c("madeDay", "Made · day", "int"), c("madeNight", "Made · night", "int"),
      c("suppliedOnDay", "Supplied (MTR)", "int", "TR only: pieces supplied to Area 2 on the day"), c("target", "Target a day", "int"),
      c("outputVsTarget", "Output vs target", "pct", "Made on the day ÷ target a day", { op: "div", of: ["madeOnDay", "target"] }), c("diff", "Vs target", "sign", "Made on the day − target", { op: "sub", of: ["madeOnDay", "target"] }),
      c("waitingStage", "Stage most MOs wait at"), c("waitingPick", "Its Plan Tracker stage"), c("waitingMos", "MOs waiting there", "int"), c("missingMos", "MOs missing parts", "int"),
      c("none", "No plan", "text", "yes when the line has no plan MO in the scope")],
  },
  {
    id: "shiftStages", title: "Shift production by stage", grain: "day", takes: ["day", "shift"],
    about: "Pieces recorded on the day at each making stage (Cutting, Bending, Welding, Painting), all plan months, with the day and night split.",
    columns: [c("stage", "Stage"), c("word", "Done word"), c("pieces", "Pieces", "int"), c("day", "Day shift", "int"), c("night", "Night shift", "int"),
      c("split", "Shift split", "text", "Day … · Night … on the whole day, else the shift's name")],
  },
  {
    id: "shiftRun", title: "Shift run", grain: "day", takes: ["day", "shift"],
    about: "One row: the day's machines and log entries, unplanned machine stops, workers present and absent, department shifts with production and no attendance paper, and the MTR of the day.",
    columns: [c("machines", "Machines / stations", "int"), c("entries", "Log entries", "int"), c("flagged", "Flagged entries", "int"), c("stopHours", "Unplanned stops", "hours", "machine-hours, whole day"),
      c("present", "Workers present", "int"), c("presentTR", "Present · TR", "int"), c("presentLV", "Present · LV / MB", "int"), c("absent", "Absent", "int"),
      c("noAttendance", "Shifts without attendance", "int"), c("supplied", "Supplied to Area 2", "int", "pieces, whole day"), c("mtrLines", "MTR rows", "int")],
  },
  {
    id: "unitsByDay", title: "Units made by day", grain: "period", takes: ["period"],
    about: "Each line's whole units made on each day of the period (whole days, the engine's run of each recorded day), its target a day and the difference. A day is made, Unrecorded (a working day with no paper: empty, never 0) or Off. At most 31 days.",
    columns: [c("day", "Day", "day"), c("label", "Day", "text", "the day in short (8 Dec), as a chart's axis writes it"), ...LINE, c("state", "State", "text", "made, unrecorded or off"), c("made", "Units made", "int"), c("target", "Target", "int"), c("diff", "Vs target", "sign", "Units made − target", { op: "sub", of: ["made", "target"] })],
  },
  {
    id: "delayedBoms", title: "Delayed BoMs", grain: "day", takes: ["day"],
    about: "The Delayed MOs page a row per BoM (#1083, Beda's layout): per line, status and BoM, each component (a transformer's Tank TN, Top Cover TC, Cable Box CB, Core CF; LV / MB their own) with its earliest due day, most days late, units left and the stage it waits at, over the BoM's MOs of that status; every BoM holds all its line's components (an absent one empty). Pivot rows [bom], cols comp, values due / daysLate / left / waitingAt with nest.",
    columns: [...LINE, c("status", "Status"), c("bom", "BoM"), c("product", "Product"), c("mos", "MOs", "int"), c("mosList", "MO list"),
      c("component", "Component"), c("comp", "Component (short)", "text", "TN, TC, CB, CF for a transformer; the name else"), c("compRank", "Component order", "int"),
      c("due", "Due", "day", "the earliest due day of the component over the BoM's MOs (a transformer's: the weekly sheet in force, the day it is late since)"),
      c("daysLate", "Late", "int", "the most days late of the component (calendar days)"), c("left", "QTY", "int", "units of the component still left (its last stage)"),
      c("waitingAt", "Waiting on", "text", "the earliest stage the component waits at (a transformer's Delivery = MTR)"),
      c("bomLate", "BoM days late", "int", "the BoM's most days late over its components"), c("cause", "Why"), c("expected", "Expected", "text", "the days typed on the delay notes"), c("action", "Action")],
  },
  {
    id: "closedNoPaper", title: "Closed without papers", grain: "day", takes: ["day"],
    about: "What a later stage or the MTR closed while its own papers show less (the engine's closed list): an MO component at a stage (units), its TR shot blasting (units under painting) and a part that is not key (pieces), with the department that owes the paper, what its papers show, what counts, the papers missing since tracking started, what the day added and the stage that closed it. Whole day, through the day picked. Left out: TR bending (= its cutting) and fins (= the tank painted).",
    columns: [...LINE, c("planLine", "Plan line", "text", "transformers, USS, PSS or MB as the plan writes it"), c("mo", "MO"), c("fgBom", "FG / BoM"), c("component", "Component"),
      c("partsNo", "Parts #", "int", "a not-key part's row; empty on a component's row"), c("part", "Part"), c("stage", "Stage", "text", "the stage whose papers are missing"), c("dept", "Department", "text", "the department that records that stage"),
      c("unit", "Unit", "text", "units or pcs"), c("papers", "On papers", "int"), c("counted", "Counted", "int", "what the figures count: the later stage's floor"),
      c("short", "Papers missing", "int", "counted − on papers, since tracking started"), c("newOnDay", "New on the day", "int", "what the day picked added to it (component rows)"),
      c("closedBy", "Closed by", "text", "the later stage, or MTR"), c("closedByQty", "Recorded there", "int", "units recorded at the later stage (MTR: units supplied)"),
      c("since", "Later stage since", "day", "the first day a paper of the later stage put units of the component on this MO (empty for MTR)"), c("kind", "Row", "text", "component, part or shot blasting")],
  },
  {
    id: "orders", title: "Orders", grain: "day", takes: ["day"],
    about: "Every MO of the three lines open or worked on the day (the Dashboard's orders table): planned, made on the day by shift, done, supplied (TR), remaining, status, achievement and shortage, due and expected days, the delay note. Delayed first.",
    columns: [...LINE, c("sub", "Plan line", "text", "The plan's own line word: transformers, USS, PSS or MB"), c("so", "SO"), c("soi", "SOI"), c("mo", "MO"), c("product", "Product"), c("fg", "FG / BoM"), c("status", "Status"),
      c("planned", "Planned", "int"), c("dayShift", "Made · day", "int"), c("nightShift", "Made · night", "int"), c("madeOnDay", "Made on the day", "int"), c("done", "Done", "int"),
      c("suppliedOnDay", "Supplied on the day", "int"), c("suppliedToDate", "Supplied to date", "int"), c("remaining", "Remaining", "int"),
      c("achievement", "Achievement", "pct"), c("shortage", "Shortage", "pct"), c("due", "Due", "day"), c("daysLate", "Days late", "int"), c("expected", "Expected", "day"),
      c("expectedHow", "Expected from", "text", "typed (on the delay note) or computed"), c("expectedTyped", "Expected (typed)", "day", "only the day typed on the delay note; empty when none is typed"), c("waitingOn", "Waiting on", "text", "each component not done at its first stage with units left, e.g. Painting: Mono Box 0/18 · Cable Box 10/18"), c("bom", "BoM", "text", "a transformer order's BoM, else its FG"), c("bomWaitingOn", "BoM waiting on", "text", "Waiting on over the BoM's MOs of the same status, pooled"), c("reason", "Delay reason", "text", "as typed on the delay note"),
      c("cause", "Why late", "text", "a Delayed MO's reason, No reason recorded when none is typed; empty on the others"), c("action", "Recovery plan"), c("moKey", "MO key")],
  },
  {
    id: "delivery", title: "Delivery now", grain: "now", takes: [],
    about: "Each line as of today (the Dashboard's Now readings, docs/kpi-dictionary.md): on-time to plan month to date, overdue units, units at risk in the next 3 working days, kits ready, and the step holding the next kit back.",
    columns: [...LINE, c("onTime", "On-time to plan", "pct"), c("onTimeText", "On-time (words)"), c("onTimeQty", "Units on time", "int"), c("qtyDue", "Units due", "int"),
      c("overdueQty", "Overdue units", "int"), c("overdueMos", "Overdue MOs", "int"), c("oldestDue", "Oldest due", "day"), c("atRiskQty", "At-risk units", "int"), c("atRiskMos", "At-risk MOs", "int"),
      c("unassessed", "Unassessed units", "int"), c("covered", "Oven-day lines in full", "int"), c("dueLines", "Oven-day lines", "int"), c("kitsText", "Kits (words)", "text", "Nothing due when no kit is due"), c("kits", "Kits ready", "pct"), c("kitsReady", "Kits ready (units)", "int"), c("kitsNeed", "Kits needed", "int"),
      c("blocker", "Top blocker"), c("blockerMo", "Blocker MO"), c("blockerHref", "Blocker link"), c("asOf", "As of", "day"), c("riskTo", "Risk window to", "day")],
  },
  {
    id: "kpis", title: "KPIs", grain: "day", takes: ["day"],
    about: "The week's and the month's production KPIs per line to the day (lib/tracking/kpis.ts): one row per period, line and KPI, with how it is counted and its format.",
    columns: [c("period", "Period", "text", "week or month"), c("periodLabel", "Period (words)"), ...LINE, c("kpi", "KPI"), c("how", "How it is counted"), c("value", "Value", "num"),
      c("format", "Value format", "text", "int, pct or num"), c("order", "Order", "int"), c("stops", "Machine stops (words)")],
  },
  {
    id: "stageDone", title: "Done per stage", grain: "day", takes: ["day", "planMonth"],
    about: "Per line and stage (Cutting … Delivery): complete units ÷ planned, and the units as text.",
    columns: [...LINE, c("stage", "Stage"), c("share", "Done", "pct"), c("text", "Units"), c("pick", "Plan Tracker stage")],
  },
  {
    id: "componentProgress", title: "Component progress", grain: "day", takes: ["day", "planMonth"],
    about: "Per line, component and stage: units done ÷ units required.",
    columns: [...LINE, c("component", "Component"), c("stage", "Stage"), c("share", "Done", "pct"), c("pick", "Plan Tracker stage")],
  },
  {
    id: "papers", title: "Recorded papers", grain: "period", takes: ["period", "shift"],
    about: "Every production row recorded in the period (the Log, not voided), in pieces: day, shift, line, stage, machine, FG, BoM, MO, part and Parts #, and where the engine put it.",
    columns: [c("day", "Day", "day"), c("shift", "Shift"), ...LINE, c("stage", "Stage"), c("machine", "Machine"), c("fg", "FG"), c("bom", "BoM"), c("mo", "MO"), c("part", "Part"),
      c("partsNo", "Parts #"), c("qty", "Qty", "int"), c("placed", "Placed on"), c("placedOk", "Placed", "text", "yes / no"), c("note", "Note")],
  },
  {
    id: "attendance", title: "Attendance", grain: "period", takes: ["period", "shift"],
    about: "Every attendance row recorded in the period (not voided): day, shift, department, present, absent, overtime.",
    columns: [c("day", "Day", "day"), c("shift", "Shift"), c("dept", "Department"), c("present", "Present", "int"), c("absent", "Absent", "int"), c("overtime", "Overtime", "int")],
  },
  {
    id: "stops", title: "Machine stops", grain: "period", takes: ["period"],
    about: "Each machine stop's hours on each day of the period (cut to the day): department, machine, reason, planned or not. At most 31 days.",
    columns: [c("day", "Day", "day"), c("dept", "Department"), c("machine", "Machine"), c("reasonCode", "Reason code"), c("cause", "Cause", "text", "the plant's stop code in words"), c("reason", "Reason (typed)"), c("planned", "Planned", "text", "yes / no"), c("hours", "Hours", "hours")],
  },
  {
    id: "mtr", title: "MTR rows", grain: "period", takes: ["period"],
    about: "The MTR rows of the period (counted ones): day, SOI, product, code, MTR number, quantity, status (Ready = left our area, Done = received), MO.",
    columns: [c("day", "Day", "day"), c("soi", "SOI"), c("msn", "MSN"), c("product", "Product"), c("code", "Item code"), c("mtrNo", "MTR #"), c("qty", "Qty", "int"), c("status", "Status"), c("mo", "MO")],
  },
  {
    id: "extraWork", title: "Extra work", grain: "period", takes: ["period", "shift"],
    about: "Work recorded in the period that is on no plan (ADR 0090: Recut, Repair …), never counted in production.",
    columns: [c("day", "Day", "day"), c("shift", "Shift"), ...LINE, c("kind", "Kind"), c("stage", "Stage"), c("machine", "Machine"), c("fg", "FG"), c("part", "Part"),
      c("partsNo", "Parts #"), c("qty", "Qty", "int"), c("mo", "For MO"), c("note", "Note")],
  },
  {
    id: "departments", title: "Departments", grain: "day", takes: ["day", "shift"],
    days: { kind: "sum", key: ["line", "dept", "stage", "component", "label"], add: ["units", "pieces", "target", "counted"], cell: { field: "shown", units: "units", pieces: "pieces", format: "shownFormat" } },
    about: "The Daily Report's department tables (the engine's): per line group (Transformers; LV panels USS + PSS; Meter boxes), department and component, the whole units the department finished on the day (shift), the pieces that made no whole unit, the cell as the report shows it (\"21 units + 54 pcs\"; empty where the component has no such stage), the line's target a day and the department's achievement. TR Bending is its Cutting (one Cutting / Bending row), an LV panel's Bending is its own papers' from 2026-12-29 on (USS read its Cutting here before that day, ADR 0151); Delivery = the MTR of the day.",
    columns: [...LINE, c("dept", "Department"), c("stage", "Stage", "text", "the plan stage the row reads"), c("component", "Component key", "text", "as the papers write it (Core)"), c("label", "Component"),
      c("units", "Units", "int", "whole units finished"), c("pieces", "Pieces", "int", "pieces that made no whole unit (a box part's pieces)"), { ...c("shown", "Made", "text", "the cell as the report shows it"), reach: { by: "counted", of: "target", key: ["line", "dept", "label"] } },
      c("shownFormat", "Made format", "text", "int when the cell is a number, else text"), c("target", "Target / day", "int"), c("needs", "Plan needs / day", "int", "Whole units a working day the department still has to pass for the line's plan of the day's month to finish in it: what stands at its station or before it, over the working days left; empty for Delivery, with no plan or no working day left"),
      c("counted", "Counted units", "int", "the units Achieved counts for the component (empty where it has no such stage)"),
      c("achieved", "Achieved", "pct", "the department row's: units up to the target ÷ the target, per component", { op: "capped", of: ["counted", "target"], by: ["line", "dept"] }),
      c("fig", "Records key", "text", "the key of its records on the records source (kind dept); empty when none"), c("figTitle", "Records title", "text", "its records' Figure on the records source"),
      c("behind", "Behind it", "text", "what is behind the cell: records (its paper rows), mtr (Delivery: the MTR of the day), or empty"),
      c("drill", "Units table", "text", "the Sources table holding its units: units-mos (units by MO), shot-units (shot blasting units), day-pcs for a figure of pieces only; its pieces short of a whole unit are on day-pcs (Beda 21-12)")],
  },
  {
    id: "deptPieces", title: "Department pieces of the day", grain: "day", takes: ["day", "shift"],
    days: { kind: "sum", key: ["line", "dept", "stage", "component", "label", "design", "mo", "part"], add: ["day", "night", "pieces"] },
    about: "Each Daily Report cell's pieces, a row a MO (else BoM) and part named by the parts map, with what each shift made of it: a meter box cell of pieces the day's own, any other cell the pieces that made no whole unit on the day (shift). Group it by design for a row a BoM and part. A cell's rows sum to its pcs figure (Beda 21-12, 22-12).",
    columns: [...LINE, c("dept", "Department"), c("stage", "Stage"), c("component", "Component"), c("label", "Component (as shown)"),
      c("design", "BoM", "text", "its MO's BoM, else its FG (LV, MB)"), c("mo", "MO / BoM"), c("part", "Part", "text", "its Parts # and name"), c("day", "Day", "int", "pieces of them the day shift made"), c("night", "Night", "int", "pieces of them the night shift made"), c("pieces", "Pieces", "int")],
  },
  {
    id: "deptAttendance", title: "Department attendance", grain: "day", takes: ["day", "shift"],
    days: { kind: "sum", key: ["area", "dept"], add: ["present", "absent", "vacation", "rental", "overtime", "leadman"] },
    about: "Each department's heads on the day (shift) as the attendance papers give them, per attendance area (TR; LV / MB), in Plant setup's order. Total = present + absent + vacation.",
    columns: [c("area", "Area", "text", "TR or LV"), c("areaName", "Area name"), c("dept", "Department"), c("total", "Total", "int", undefined, { op: "sum", of: ["present", "absent", "vacation"] }), c("present", "Present", "int"), c("absent", "Absent", "int"),
      c("vacation", "Vacation", "int"), c("rental", "Rental", "int"), c("overtime", "Overtime", "int"), c("leadman", "Leadman", "int")],
  },
  {
    id: "machineLog", title: "Machine logs", grain: "day", takes: ["day", "shift"],
    days: { kind: "sum", key: ["stage", "machine", "line", "sub", "fgBom", "mo", "component", "parts"], add: ["day", "night"] },
    about: "What each machine / station made on the day (the engine's Machine Logs): per stage (Pressing = what the meter box press machine made; its parts bent on a press brake are under Bending), machine, line, FG / BoM, MO, component and Parts # (whole = all parts), the pieces of the day and night shifts. Only work done by the piece on a machine.",
    columns: [c("stage", "Stage"), c("machine", "Machine"), ...LINE, c("sub", "Plan line", "text", "the plan's own line word"), c("fgBom", "FG / BoM"), c("mo", "MO"), c("component", "Component"),
      c("parts", "Parts #", "text", "whole = all parts"), c("partNames", "Parts", "text", "the Parts # by their names on the parts map (empty = the whole unit)"),
      c("item", "Item", "text", "component · the parts by name, no drawing codes (whole = the whole unit)"),
      c("station", "Stage · machine", "text", "where it was made: the stage and its machine, the stage alone for its work with no machine"), c("day", "Day", "int", "pieces"), c("night", "Night", "int", "pieces"), c("total", "Total", "int", "pieces", { op: "sum", of: ["day", "night"] }),
      c("key", "Records key", "text", "the key of its records on the records source (kind machine)"), c("figTitle", "Records title", "text", "its records' Figure on the records source")],
  },
  {
    id: "records", title: "Records behind the figures", grain: "day", takes: ["day", "shift"], days: { kind: "stack" },
    about: "The Log rows of the day (shift) behind each department cell (kind dept, key = the cell's Records key) and each Machine Logs row (kind machine): the figure's title, shift, machine, MO and kVA it went to, FG · BoM, Parts # with KEY / not key, the paper's qty, its pieces (qty x parts) and whether the engine counted it. A row behind two figures is listed under each.",
    columns: [c("onDay", "Day", "day", "the recorded day (a period's rows one day under the other)"), c("kind", "Kind", "text", "dept or machine"), c("fig", "Records key"), c("title", "Figure"), c("logRow", "Log row", "int"), c("shift", "Shift"), c("stage", "Stage"), c("machine", "Machine"),
      c("mo", "MO"), c("kva", "kVA"), c("fgBom", "FG · BoM"), c("partsNo", "Parts #"), c("part", "Component"), c("component", "Component (Part pick)", "text", "the same component, under the field the report's Part slicer reads (#1225)"), c("parts", "Parts (KEY = makes the unit)"),
      c("qty", "Qty", "int", "as on the paper"), c("pieces", "Pieces", "int", "qty x the Parts # given"), c("counted", "Counted", "text", "yes, or no with why")],
  },
  {
    id: "mtrWeek", title: "Week plan vs supplied", grain: "day", takes: ["day"],
    about: "The TR weekly sheet in force on the day, from its first day to the day, per MO: what was due by the day (balance carried + oven days) against what the MTR supplied, per plan component (Core Frame, Top Cover, Tank, Cable Box as supplied / due), the gap (what is still missing, else what is over), the status (Not supplied, Short, On plan, More than planned, Early, Not in W..) and the days due. Empty without a weekly sheet.",
    columns: [c("week", "Week", "int"), c("weekLabel", "Week (words)"), c("soi", "SOI (project)"), c("mo", "MO"), c("bom", "BoM"), c("due", "Due", "int"), c("supplied", "Supplied", "int"),
      c("core", "Core Frame", "text", "supplied / due"), c("topCover", "Top Cover", "text", "supplied / due"), c("tank", "Tank", "text", "supplied / due"), c("cableBox", "Cable Box", "text", "supplied / due"),
      c("gap", "Gap", "sign"), c("status", "Status"), c("dueIn", "Due in the week"), c("suppliedDay", "Sent on the day", "int", "pieces the MTR sent on the day itself for this MO (else its SOI + BoM)"), c("sentItems", "Items sent on the day", "text", "the items the MTR sent on the day for this MO with their pieces, e.g. Tank 3 · Top Cover 2")],
  },
  {
    id: "checks", title: "Checks of the day", grain: "day", takes: ["day", "shift"],
    about: "What to know before the day's figures are sent (lib/tracking/reportReadiness.ts): Blocked (no production on the day, the engine's consistency check failed) or Needs review (papers or attendance missing, rows not counted, MTR, delay notes, targets), each with how many and the screen that corrects it. No row = ready.",
    columns: [c("level", "Level", "text", "Blocked or Needs review"), c("source", "About"), c("count", "Count", "int"), c("what", "What"), c("href", "Fix link")],
  },
  {
    id: "quality", title: "Data quality", grain: "now", takes: [],
    about: "Log › Data quality's findings now: severity, source, line, MO, stage, what is wrong and how to fix it.",
    columns: [c("severity", "Severity"), c("source", "Source"), c("line", "Line"), c("mo", "MO"), c("model", "Model"), c("stage", "Stage"), c("qty", "Qty", "num"), c("unit", "Unit"),
      c("day", "Day", "day"), c("what", "What"), c("fix", "Fix"), c("href", "Fix link")],
  },
  {
    id: "moStages", title: "Plan Tracker: MO stages", grain: "day", takes: ["day", "shift", "planMonth"],
    days: { kind: "sum", key: ["line", "month", "mo", "component", "stage"], add: ["madeDay", "madeNight"] },
    about: "The Plan Tracker's grid as rows: each MO (all three lines, the plan month picked, all when none) x component x stage, its plan, whole units done to date, left, the next unit's number and the key parts holding the next unit back, and what the day (shift) added (the old MO Items tab's TODAY; a component done at every stage gives its row All stages and a row of each stage the day added units at). Plus one row Over plan (MO and status) per Daily Report cell whose units moved no MO's stage (made over an MO's plan, #1141), and one row No order yet (status; the MO reads No order yet · its BoM) per cell and model no order on the plans asks for yet (ADR 0139): the day's rows of a stage x component sum to its Daily Report cell. Pivot it (rows MO, columns stage) for the Plan Tracker's look; pivot values [today, done] for MO Items.",
    columns: [...LINE, c("month", "Plan month"), c("mo", "MO"), c("soi", "SOI"), c("fg", "FG / BoM"), c("bom", "BoM"), c("design", "BoM / design", "text", "its BoM, else its FG (LV, MB): group by it for a row a BoM"),
      c("designPlan", "BoM qty", "int", "the stage's units planned over every MO of the BoM"), c("designDone", "BoM done", "int", "the stage's units done to date over every MO of the BoM"), c("designLeft", "BoM left", "int", "the stage's units left over every MO of the BoM"),
      c("status", "Status"), c("planned", "Planned", "int"),
      c("orderDone", "MO done", "int", "The MO's whole units done to date"), c("achievement", "Achieved", "pct", "The MO's achievement (every component, every stage)"),
      c("component", "Component"), c("stage", "Stage"), c("stageShort", "Stage (short)", "text", "CUT, BEND, PRESS, WELD, PAINT, DLV"), c("plan", "Stage plan", "int"), c("done", "Done", "int"), c("left", "Left", "int"),
      c("progress", "Progress", "pct", "Done ÷ stage plan", { op: "div", of: ["done", "plan"] }), c("nextUnit", "Next unit", "int"), c("missing", "Parts missing", "int", "Key parts holding the next unit back"),
      c("madeDay", "Made · day", "int", "What the day shift added on the day (empty when the night shift is picked)"), c("madeNight", "Made · night", "int", "What the night shift added (empty when the day shift is picked)"),
      c("today", "Made on the day", "int", "Day + night (the shift picked)", { op: "sum", of: ["madeDay", "madeNight"] }),
      c("doneOf", "Done / plan", "text", "the stage's units done of its plan, e.g. 6/18"), c("stuckAt", "Waiting at", "text", "the component's first stage with units left, and how many")],
  },
  {
    id: "moParts", title: "MO parts", grain: "day", takes: ["day", "planMonth"],
    about: "The MO Parts window as rows: each MO x component x stage x part # with its pieces a unit, pieces needed, done, left, short for the next unit, and whether it holds the next unit back.",
    columns: [...LINE, c("month", "Plan month"), c("mo", "MO"), c("fg", "FG / BoM"), c("status", "Status"), c("component", "Component"), c("stage", "Stage"),
      c("partsNo", "Parts #", "int"), c("part", "Part"), c("key", "Key part", "text", "yes when the part makes the unit"), c("perUnit", "Pieces a unit", "int"),
      c("needed", "Needed", "int"), c("done", "Done", "int"), c("left", "Left", "int"), c("next", "Short for the next unit", "int"), c("missing", "Holds the next unit", "text", "yes or empty"),
      c("loose", "Loose pcs", "int", "Its pieces given to the MO that make no whole unit yet"), c("hasLoose", "Stage has pieces short of a unit", "text", "yes when a part of the same MO, component and stage has pieces that make no whole unit yet (the old Pieces tab's rows)")],
  },
  {
    id: "bomParts", title: "BoM parts", grain: "day", takes: ["day", "planMonth"],
    about: "The MO Parts window per BoM (its MOs pooled, #1051): each BoM x component x stage x part # with the stage's units planned, made and left, and per part its pieces a unit, needed, done, in whole units already, loose, short for the next unit and whether it holds that unit; per stage the whole units its pieces beyond whole units make together and the parts still missing for the next unit.",
    columns: [...LINE, c("bom", "BoM"), c("mos", "MOs", "int", "The BoM's MOs on the plan"), c("mosList", "MO list"), c("component", "Component"), c("stage", "Stage"),
      c("plan", "Units planned", "int"), c("made", "Units made", "int", "The stage's whole units over the BoM's MOs"), c("left", "Units left", "int"),
      c("together", "Units the loose pcs make", "int", "Whole units the stage's pieces beyond whole units make together across the BoM's MOs"),
      c("needs", "Missing for next unit", "text", "The parts still short for the next whole unit, Parts # name × pieces"), c("hasLoose", "Stage has loose pcs", "text", "yes when a part of the stage has pieces that make no whole unit yet"),
      c("partsNo", "Parts #", "int"), c("part", "Part"), c("key", "Key part", "text", "yes when the part makes the unit"), c("perUnit", "Pcs a unit", "int"),
      c("needed", "Pcs needed", "int"), c("done", "Pcs done", "int"), c("inUnits", "Pcs in whole units", "int", "Its pieces that went into the whole units made (units made x pieces a unit, up to the pieces done)"),
      c("loose", "Pcs left over", "int", "Its pieces done beyond the whole units made"), c("next", "Short for next unit", "int"), c("missing", "Holds the unit", "text", "yes or empty")],
  },
  {
    id: "planLines", title: "Plans: order lines", grain: "day", takes: ["day", "shift", "planMonth"],
    about: "The three plans (transformers, meter boxes, LV panels) as their order lines: each MO's order cells as the plan holds them (plan month, status, SN, SOI, urgent, customer, FG, MO, BoM / design, kVA, rating, type, PT, SEC item, quantity, OSP, SFM, colour, CRC size, remarks), its planned, done, remaining and achievement, then one row per part x stage cell with its pieces done to date (OSP / - as the plan marks it). Pivot it rows [mo …], cols stageShort, group partLabel, value cell, formatField cellFormat for the old plan tabs; rows [… partLabel], values [today, cell] for the old MO Items.",
    columns: [...LINE, c("plan", "Plan", "text", "The plan file: the transformers', MB or LV"), c("month", "Plan month"), c("status", "Delivery status"), c("sn", "SN"), c("soi", "SOI"), c("urgent", "Urgent"), c("customer", "Customer"),
      c("fg", "FG code"), c("mo", "MO"), c("bom", "BoM / design"), c("product", "Product"), c("kva", "kVA"), c("rating", "Rating kV"), c("type", "Type"), c("pt", "PT"), c("secItem", "SEC item"),
      c("qty", "Plan qty", "int"), c("ospFins", "OSP fins"), c("ospTank", "OSP tank"), c("ospCore", "OSP core"), c("sfm", "SFM#"), c("ral", "Colour RAL"), c("crc", "CRC size"), c("remarks", "Remarks"),
      c("planned", "Planned", "int"), c("done", "Done", "int"), c("remaining", "Remaining", "int"), c("achievement", "Achievement", "pct"),
      c("part", "Part"), c("partLabel", "Part (as the plan heads it)"), c("stage", "Stage"), c("stageShort", "Stage (short)"),
      c("cell", "Done to date", "int", "Pieces done to date, or OSP / - as the plan marks the cell"), c("cellFormat", "Cell format", "text", "int, or text for a mark"), c("cellState", "Cell state", "text", "Done (in full), Started, Not started, or Mark (OSP / -): the Plan Tracker's cell colour"),
      c("madeDay", "Made · day", "int", "What the day shift added to the part at the stage on the day (empty when the night shift is picked)"), c("madeNight", "Made · night", "int", "What the night shift added (empty when the day shift is picked)"),
      c("today", "Made on the day", "int", "Day + night (the shift picked): the old MO Items' TODAY", { op: "sum", of: ["madeDay", "madeNight"] })],
  },
  {
    id: "atRisk", title: "Orders at risk", grain: "now", takes: [],
    about: "The open orders the engine projects past their due day (due within 3 working days, ADR 0062), now: planned, done, left, due, projected finish and the days after due.",
    columns: [...LINE, c("mo", "MO"), c("planLine", "Plan line"), c("product", "Product"), c("planned", "Planned", "int"), c("done", "Done", "int"), c("remaining", "Left", "int"),
      c("due", "Due", "day"), c("projected", "Projected finish", "day"), c("daysAfterDue", "Days after due", "int"), c("href", "Plan Tracker link")],
  },
  {
    id: "stuckWork", title: "Work that stopped", grain: "now", takes: [],
    about: "Started, not finished, and no paper on its line's last 2 recorded days (ADR 0063), now: where each waits and its last paper day.",
    columns: [...LINE, c("mo", "MO"), c("bom", "BoM"), c("required", "Required", "int"), c("complete", "Complete", "int"), c("remaining", "Left", "int"),
      c("lastPaper", "Last paper", "day"), c("waitsAt", "Waits at"), c("onHold", "On hold", "text", "yes or empty"), c("href", "Plan Tracker link")],
  },
  {
    id: "wipAging", title: "Work in progress by age", grain: "now", takes: [],
    about: "Open orders with something left that a paper was placed on, oldest first, now: first paper day and the days since.",
    columns: [...LINE, c("mo", "MO"), c("bom", "BoM"), c("required", "Required", "int"), c("complete", "Complete", "int"), c("remaining", "Left", "int"),
      c("firstPaper", "First paper", "day"), c("ageDays", "Age (days)", "int"), c("href", "Plan Tracker link")],
  },
  {
    id: "notSupplied", title: "Finished, not on the MTR", grain: "now", takes: [],
    about: "TR orders the papers finish in full that the MTR supplied fewer of, now.",
    columns: [...LINE, c("mo", "MO"), c("product", "Product"), c("planned", "Planned", "int"), c("done", "Done", "int"), c("supplied", "Supplied", "int"), c("waiting", "Waiting", "int"), c("href", "Plan Tracker link")],
  },
  {
    id: "assembly", title: "Assembly readiness", grain: "now", takes: [],
    about: "Each open order's kits now (the Plan Tracker's statuses): planned, whole kits made, transferred (TR: on the MTR), free, due, and the first step holding the next kit back with the kits it would release.",
    columns: [...LINE, c("mo", "MO"), c("bom", "BoM"), c("planned", "Planned", "int"), c("kits", "Kits made", "int"), c("transferred", "Transferred", "int"), c("free", "Free kits", "int"),
      c("due", "Due", "day"), c("blockComponent", "Held by component"), c("blockStage", "Held at stage"), c("blockParts", "Parts short"), c("releases", "Kits it releases", "int"), c("href", "Plan Tracker link")],
  },
  {
    id: "machineOutput", title: "Machine output", grain: "period", takes: ["period"],
    about: "Log › Machine output: each machine's pieces per part over the period (shop, machine, stage, part, Parts #, FGs, pieces, rows, days with a row, pieces a day); extra work on its own rows.",
    columns: [c("shop", "Shop", "line"), c("machine", "Machine"), c("stage", "Stage"), c("part", "Part"), c("partsNo", "Parts #"), c("fgs", "FGs"), c("pieces", "Pieces", "int"),
      c("rows", "Rows", "int"), c("days", "Days", "int"), c("perDay", "Pieces a day", "num", undefined, { op: "div", of: ["pieces", "days"] }), c("extra", "Extra work", "text", "its kind, empty on plan work"), c("machinePieces", "Machine pieces", "int"), c("machineShifts", "Machine shifts", "int"),
      c("target", "Target a day", "num", "the machine's target valid on the period's last day (its stage's / part's own when set), Factory settings › Targets"),
      c("vsTarget", "Pieces a day vs target", "pct", undefined, { op: "div", of: ["perDay", "target"] })],
  },
  {
    id: "mtrAlloc", title: "MTR allocation", grain: "now", takes: [],
    about: "Log › MTR › Allocation now: each project + component's supply counted, by model, from the pool, allocated to MOs, excess, and the MOs it went to.",
    columns: [c("soi", "SOI (project)"), c("component", "Component"), c("counted", "Counted", "int"), c("byModel", "By model", "int"), c("pool", "Pool", "int"), c("allocated", "Allocated", "int"),
      c("excess", "Excess", "int"), c("noOrder", "No order", "text", "yes when no TR order has it"), c("dests", "Went to"), c("review", "To review", "int")],
  },
  {
    id: "delays", title: "Delays", grain: "now", takes: [],
    about: "Every delay note ever typed (Log › Delays, #1006), now: the MO, the day noted, the reason and recovery plan, the expected day, its revision of the MO (and the expected day before it), and the MO as it stands on the newest recorded day: Open (still Delayed), Recovered, Closed (finished) or Not on the plans; its due day, the day it finished, days late against the due day and the note's expected day (to today while not finished). A delayed MO with no note yet is a row with revision 0.",
    columns: [...LINE, c("noted", "Noted", "day"), c("mo", "MO"), c("soi", "SOI"), c("so", "SO"), c("fg", "FG"), c("product", "Product"), c("reason", "Reason"), c("action", "Recovery plan"),
      c("expected", "Expected", "day"), c("revision", "Revision", "int", "1 = the MO's first note; 0 = no note yet"), c("before", "Expected before", "day"), c("latest", "Latest", "text", "yes on the MO's newest note"),
      c("state", "State", "text", "Open, Recovered, Closed, Not on the plans"), c("status", "MO status now"), c("due", "Due", "day"), c("finished", "Finished", "day"),
      c("lateDue", "Days late vs due", "int"), c("lateExpected", "Days late vs expected", "int"), c("by", "Noted by")],
  },
  {
    id: "fastAction", title: "Fast Action Meeting sheet", grain: "day", takes: ["day"],
    about: "The daily Fast Action Meeting sheet (#1443): 22 fixed rows of stations in the sheet's order, each with its own target, what it made on the day off the recorded papers, a note of what that is and the remarks a person typed. Any cell may be typed over (propose_fast_action): the figure and its note for their own day, the target and the remarks until they are changed. The transformers' cutting (row tx-laser) is the Daily Report's Achieved of the department in units a day (40% of 30 = 12) with every component in the note; their bending and channels follow it; the panels' channels follow their cutting, their bending is its own papers' from 2026-12-29 on. Its targets are the sheet's own, not Setup's.",
    columns: [c("row", "Row", "text", "the row's id"), c("section", "Section"), c("centre", "Cost center #"), c("centreName", "Cost center"), c("work", "Work center"), c("station", "Station", "text", "the work center with its cost center: unique in the sheet"),
      c("target", "Target", "text", "a number or a dash"), c("actual", "Actual", "text", "a number, a dash, or empty while its papers are not in"), c("asked", "Target figure", "int"), c("made", "Actual figure", "int"),
      c("share", "Of the target", "pct", undefined, { op: "div", of: ["made", "asked"] }), c("kva", "Average KVA", "text"), c("note", "Dual / single average", "text", "what the figure is: the parts, by the words of the sheet"),
      c("production", "Production / plan remarks"), c("action", "Action"), c("material", "Material shortage"), c("maintenance", "Maintenance"), c("quality", "Quality"),
      c("typed", "Typed today", "text", "the cells a person typed on this day")],
  },
  {
    id: "asks", title: "Asked of departments", grain: "now", takes: [],
    about: "What was asked of the departments (Orders › Asked for, #1345), now: units of a component at a station of an order by a day, or a plain sentence, each with the units that came since, what is short, and how it stands: Open, Due today, Waits for a paper (its day is over, that day's papers of the department are not in), Missed (they are in and it is short), Past its day (a sentence), Done, Asked again, Cancelled, Not in the plan now.",
    columns: [...LINE, c("askedOn", "Asked on", "day", "The last day with papers when it was asked"), c("to", "Department"), c("mo", "MO"), c("bom", "BoM"), c("component", "Component"), c("qty", "Asked", "int"), c("words", "In words"),
      c("due", "Needed by", "day"), c("came", "Came since", "int"), c("short", "Short", "int"), c("state", "State"), c("reached", "Reached on", "day"), c("beside", "Why"), c("by", "Asked by")],
  },
  {
    id: "machinePlan", title: "Plan of the machines", grain: "now", takes: [],
    about: "What each machine and station is to work on in the next 5 working days (Plans › Machines, ADR 0153), now: a row for each job on each day it is worked on, and one row with no day for what comes after them. state: Approved (the day was approved and does not move), Proposed, After these days, No days (its speed is not known, or the machine stands still). planned is in pieces at a machine whose parts are on the parts map, else in whole units (unit). Counted from what is ready there now at the machine's usual day; the transformers' bending is in their cutting, and no sheet or steel is looked at.",
    columns: [c("machine", "Machine"), c("centre", "Work center"), c("turn", "Turn", "int"), c("day", "Day", "day"), c("state", "State"), ...LINE, c("bom", "BoM"), c("mo", "MO"), c("component", "Component"), c("stage", "Stage"), c("parts", "Parts"), c("planned", "Planned", "int"), c("unit", "Unit", "text", "pieces or units"),
      c("left", "Left on the machine", "int", "The whole job's, the same on each of its rows"), c("daysLate", "Days late", "int"), c("due", "Due", "day"), c("crewDay", "People by day", "int"), c("crewNight", "People by night", "int"), c("stopped", "Stands still since", "day")],
  },
  {
    id: "dayThings", title: "The three things of the day", grain: "day", takes: ["day"],
    about: "What to hear first on the day (R033), at most three rows in this order: the department that holds the most late orders, the request to a department most past its day and not done (as it stands now), the longest queue whose days are known, the papers not in. Each with its figure, its words and the page it opens.",
    columns: [c("rank", "Place", "int"), c("kind", "Kind", "text", "late, ask, queue or paper"), ...LINE, c("to", "Department"), c("bom", "BoM"), c("mo", "MO"), c("figure", "Figure", "num"), c("unit", "Unit", "text", "orders, units, days or papers"),
      c("title", "In short"), c("says", "In words"), c("href", "Opens")],
  },
  {
    id: "monthCompare", title: "Better or worse than before", grain: "day", takes: ["day"],
    about: "The day's month beside the month before on the same number of working days (Plans › Month against month, R034): a row a transformer component handed over off the MTR (kind handed over; the last 10 working days beside the 10 before while the month is under 8 working days old), and a row a department (kind department; month beside month once its papers hold the whole month before, else its last 10 working days beside the 10 before). Work on a day off counts on neither side. A department with papers on fewer than 8 days in 10 of either side is not compared: compared = no, with no change. What a department counts in pieces alone is a row of its own. Fewer handed over may only mean fewer ordered.",
    columns: [c("kind", "Kind", "text", "handed over or department"), ...LINE, c("name", "Component / department"), c("unit", "Unit", "text", "components or pieces"), c("before", "Before", "int"), c("now", "Now", "int"),
      c("change", "Change", "int"), c("percent", "Change %", "pct"), c("compared", "Compared", "text", "yes or no"), c("days", "Working days a side", "int"), c("daysBefore", "Days with papers before", "int"), c("daysNow", "Days with papers now", "int"),
      c("nowFrom", "Now from", "day"), c("nowTo", "Now to", "day"), c("beforeFrom", "Before from", "day"), c("beforeTo", "Before to", "day")],
  },
  {
    id: "targets", title: "Targets", grain: "period", takes: ["period"],
    about: "Every target a day (Factory settings › Targets, #1011): the line, and the stage / component / machine it is narrowed to (Any = all), the target a day, from and to (empty = no bound), its state on the period's last day (in force, ended, future) and its note: the targets' history, what each period was held to.",
    columns: [c("line", "Line"), c("stage", "Stage"), c("component", "Component"), c("machine", "Machine"), c("perDay", "Target a day", "num"),
      c("from", "From", "day"), c("to", "To", "day"), c("state", "State", "text", "in force, ended or future on the period's last day"), c("note", "Note")],
  },
  // ── the facts (#974, ADR 0119): each recorded day's engine run stored as rows; a period reads them, no run per day ──
  {
    id: "factStages", title: "Facts: MO stages by day", grain: "period", takes: ["period", "planMonth"],
    about: "The engine's figures stored for each recorded day of the period (the facts): each MO x component x stage as of that day, its stage plan, whole units done to date, left, the next unit, and what the day added per shift. One row per day: sum made / madeDay / madeNight over days, read done / left on the last day (filter day).",
    columns: [c("day", "Day", "day"), ...LINE, c("month", "Plan month"), c("mo", "MO"), c("soi", "SOI"), c("fg", "FG / BoM"), c("bom", "BoM"), c("status", "Status"), c("planned", "Planned", "int"),
      c("orderDone", "MO done", "int", "The MO's whole units done as of the day"), c("achievement", "Achieved", "pct", "The MO's achievement as of the day"),
      c("component", "Component"), c("stage", "Stage", "text", "All stages = the component is done at every stage"), c("plan", "Stage plan", "int"), c("done", "Done to date", "int"), c("left", "Left", "int"),
      c("progress", "Progress", "pct", "Done ÷ stage plan", { op: "div", of: ["done", "plan"] }), c("nextUnit", "Next unit", "int"),
      c("madeDay", "Made · day", "int", "Whole units the day shift added"), c("madeNight", "Made · night", "int", "Whole units the night shift added"),
      c("made", "Made on the day", "int", "Day + night", { op: "sum", of: ["madeDay", "madeNight"] })],
  },
  {
    id: "factParts", title: "Facts: MO parts by day", grain: "period", takes: ["period", "planMonth"],
    about: "The engine's pieces stored for each recorded day of the period (the facts): each MO x component x stage x Parts # as of that day, pieces a unit, needed, done to date, left, short for the next unit, whether it holds the next unit back, and the pieces that make no whole unit yet (Loose pcs). Read it on one day (filter day).",
    columns: [c("day", "Day", "day"), ...LINE, c("month", "Plan month"), c("mo", "MO"), c("fg", "FG / BoM"), c("status", "Status"), c("component", "Component"), c("stage", "Stage"),
      c("partsNo", "Parts #", "int"), c("part", "Part"), c("key", "Key part", "text", "yes when the part makes the unit"), c("perUnit", "Pieces a unit", "int"),
      c("needed", "Needed", "int"), c("done", "Done to date", "int"), c("left", "Left", "int"), c("next", "Short for the next unit", "int"), c("missing", "Holds the next unit", "text", "yes or empty"),
      c("loose", "Loose pcs", "int", "Pieces given to the MO that make no whole unit yet")],
  },
  {
    id: "factPapers", title: "Facts: paper rows and what counted", grain: "period", takes: ["period", "shift"],
    about: "Each Log row of the period's days as the engine read it (the facts): the paper's shift, stage, machine, MO / FG / BoM written, Parts #, part, qty and pieces, the engine's check, and each MO it was placed on with the units it gave (units = by itself; with parts = a unit made together with its other part rows, listed on each of them: never add those). A row placed on no MO has an empty MO and says why (placed / note).",
    columns: [c("day", "Day", "day"), c("shift", "Shift"), ...LINE, c("stage", "Stage", "text", "As the engine counts it (a meter box's Pressing = Bending)"), c("paperStage", "Stage on the paper"), c("machine", "Machine"),
      c("moWritten", "MO on the paper"), c("fg", "FG"), c("bom", "BoM"), c("partsNo", "Parts #"), c("part", "Part"), c("qty", "Qty", "num"), c("pieces", "Pieces", "int", "Qty x the Parts # it names"),
      c("check", "Check", "text", "✓ = valid, else why not"), c("counted", "Counted", "text", "yes when the engine counted the row"), c("mo", "Placed on MO", "text", "empty when on no MO"),
      c("units", "Units given", "num", "Units the row gave the MO by itself"), c("unitsWith", "Units with its parts", "num", "A unit made with its other part rows (each lists it: never add)"),
      c("placed", "Placed", "text", "The engine's words: the MOs and units, or why not"), c("note", "Note", "text", "Why it gave no units of its own (unit not complete yet, n not placed)"), c("rowNo", "Log row #", "int")],
  },
  // ── the component flow (#1109, ADR 0125): each component's stages over the facts, at the floor's own pace ──
  {
    id: "bottlenecks", title: "Bottlenecks by component", grain: "day", takes: ["day"],
    about: "Where work waits between departments on the day, per line x component x step: units done at the stage before and not at it, over the open MOs (TR's last step: painted, not yet on the MTR), the stage's pace (units a day over the line's last 10 recorded days; a component's own target when the papers give none), the working days the queue takes at it, the last day the stage made the component and the oldest last move of the MOs waiting. worst = the component's stage that takes longest.",
    columns: [...LINE, c("component", "Component"), c("from", "From stage"), c("stage", "Waits before"), c("step", "Step", "text", "From stage → the stage it waits before (TR's last: Painting → MTR, finished not supplied)"),
      c("stepOrder", "Step order", "int", "The step's place on the route, to order the steps"), c("waiting", "Units waiting", "int"), c("mos", "MOs", "int"), c("mosList", "MOs (units)"),
      c("pace", "Pace a day", "num", "Units a day the stage made the component over the line's last 10 recorded days"), c("byTarget", "By target", "text", "yes when the pace is the component's target"),
      c("queue", "Queue", "text", "short, growing or long, by its days to clear: the one limit every page colours a queue by (from 5 working days growing, over 10 long); empty when the days are not known"),
      c("daysToClear", "Days to clear", "num", "Units waiting ÷ pace, working days; empty where the stage has papers of the component on fewer than 4 of those days"), c("paperDays", "Days with papers", "int", "The recorded days, of the line's last 10, the stage made the component on"), c("lastMoved", "Stage last moved", "day"), c("stalledSince", "Oldest wait since", "day", "The oldest last move of the stage on the MOs waiting; empty = none since the facts begin (03-12)"),
      c("worst", "Bottleneck", "text", "yes on the component's step that takes longest at its pace")],
  },
  {
    id: "componentFinish", title: "Component finish at the pace", grain: "day", takes: ["day"],
    about: "Each open MO's component not finished on the day with the day it is expected to finish, the one calculation of every page (R035): the line's work goes through its stations day by day at each station's pace, the orders with a paper in the last 3 recorded days first, then the begun, then the rest, in each the least left first. Its due day (TR: the component's last oven day on the weekly sheet in force, else the order's; LV / MB: the plan month's end) and the working days it runs past it. basis: pace, target (the component's target where its papers are few), few papers or no pace (no day then).",
    columns: [...LINE, c("mo", "MO"), c("component", "Component"), c("planned", "Planned", "int"), c("left", "Left to finish", "int"), c("holdStage", "Held at stage"), c("queue", "Queued up to it", "int"),
      c("pace", "Pace a day", "num"), c("workdays", "Working days", "int"), c("finish", "Finishes", "day"), c("due", "Due", "day"),
      c("lateBy", "Days after due", "int", "Working days the finish runs past the due day (negative: before)"), c("late", "Late projected", "text", "yes when it finishes after its due day"),
      c("basis", "Basis", "text", "pace, target, few papers or no pace"), c("href", "Plan Tracker link")],
  },
  {
    id: "kitComponents", title: "Kit readiness by component", grain: "now", takes: [],
    about: "Each open order's components now: the whole sets ready (done at the component's finish step, Routing; never Delivery), the kits made (the engine's complete units), whether the component holds the next kit back, and the first stage it waits at. TR: kits transferred on the MTR.",
    columns: [...LINE, c("mo", "MO"), c("bom", "BoM"), c("planned", "Planned", "int"), c("kits", "Kits made", "int"), c("transferred", "Transferred", "int"), c("due", "Due", "day"),
      c("component", "Component"), c("ready", "Ready", "int", "Whole sets done at its finish step"), c("missing", "Missing", "int", "Planned less ready", { op: "left", of: ["planned", "ready"] }),
      c("holds", "Holds the next kit", "text", "yes when it is what the next kit waits for"), c("waitsAt", "Waits at"), c("href", "Plan Tracker link")],
  },
  {
    id: "missingParts", title: "Missing parts", grain: "day", takes: ["day", "planMonth"],
    about: "Every MO started and not finished (all three lines; In Progress or Delayed) as of the day, with what each component's stages still lack to finish the order, up to the component's finish step (Routing; Delivery / the MTR never listed). kind = stage: one row per MO x component x stage with units left; kind = part: one row per part (Parts #) of such a stage with pieces left (TR / MB cutting and bending; LV and the later stages are recorded by component).",
    columns: [...LINE, c("month", "Plan month"), c("mo", "MO"), c("soi", "SOI"), c("fgBom", "FG / BoM"), c("status", "Status", "text", "In Progress or Delayed"), c("due", "Due", "day"),
      c("planned", "Planned", "int"), c("orderDone", "MO done", "int", "The MO's whole units done to date"),
      c("component", "Component"), c("waitsAt", "Waits at", "text", "The component's first stage with units left"), c("stage", "Stage"),
      c("stageOrder", "Step #", "int", "The step's place on the component's route, to sort by"), c("kind", "Row", "text", "stage or part"),
      c("unitsPlan", "Units planned", "int", "The stage's plan (stage rows)"), c("unitsDone", "Units done", "int", "Whole units done at the stage (stage rows)"),
      c("unitsLeft", "Units left", "int", "Units the stage still owes the order (stage rows)"), c("partsShort", "Parts short", "int", "Parts of the stage with pieces left (stage rows)"),
      c("partsNo", "Parts #", "int"), c("part", "Part"), c("key", "Key part", "text", "yes when the part makes the unit"), c("perUnit", "Pcs a unit", "int"),
      c("needed", "Pcs needed", "int"), c("piecesDone", "Pcs done", "int"), c("piecesLeft", "Pcs left", "int", "Pieces still to make for the whole order (part rows)"),
      c("next", "Short for next unit", "int", "Pieces short for the next whole unit (part rows)"), c("holds", "Holds the next unit", "text", "yes when the part holds the next unit back"),
      c("href", "Plan Tracker link")],
  },
  {
    id: "forecastChecks", title: "Forecast vs actual finish", grain: "period", takes: ["period"],
    about: "Each component that finished in the period (its last 31 days at most; the first recorded day done at its finish step) with the finish forecast made 3 and 7 working days before (from that day's facts): the forecast day, the working days it really finished after it (negative: before), its size and whether within ±1 day (avg of within1 = the share).",
    columns: [...LINE, c("mo", "MO"), c("component", "Component"), c("horizon", "Forecast made (days before)", "int"), c("finished", "Finished", "day"), c("madeOn", "Forecast made on", "day"),
      c("forecast", "Forecast", "day"), c("basis", "Basis"), c("deviation", "Deviation (days)", "int", "Finished after the forecast (+) or before it (-), working days"),
      c("absDeviation", "Deviation size", "int"), c("within1", "Within ±1 day", "int", "1 or 0; its average = the share")],
  },
  // ── the Orders and Plans pages' own reads (#1332): what is worked on, what finished, how the plans stand ──
  {
    id: "workedOrders", title: "Orders worked on", grain: "day", takes: ["day", "shift"],
    about: "Orders › Worked on: each order that a production paper of the day (and shift) was placed on, with its pieces that day, the whole units finished that day, what is left of it and the station it needs next.",
    columns: [...LINE, c("mo", "MO"), c("bom", "BoM"), c("soi", "SOI"), c("customer", "Customer"), c("type", "Type"), c("pieces", "Pieces on the day", "int"), c("made", "Units finished on the day", "int"),
      c("planned", "Planned", "int"), c("left", "Left", "int"), c("due", "Due", "day"), c("daysLate", "Days late", "int"), c("urgent", "Urgent", "text", "yes or empty"),
      c("next", "Next station", "text", "with nothing left: Finished, or Made, to deliver"), c("holds", "What holds it there")],
  },
  {
    id: "orderWork", title: "Work on the orders by machine", grain: "day", takes: ["day", "shift"],
    about: "Orders › Worked on, a row for each order and the machine (or the station that writes no machine) that worked on it on the day; the pieces on no one order stand on rows with no MO, with why.",
    columns: [...LINE, c("mo", "MO"), c("stage", "Stage"), c("machine", "Machine"), c("pieces", "Pieces", "int"), c("noOrder", "On no order because they", "text", "empty on an order's row")],
  },
  {
    id: "finishedOrders", title: "Finished orders", grain: "day", takes: ["day"],
    about: "Orders › Finished as of the day: each order with every unit made, the day it came to be so, which finished it is (a transformer is handed over by the MTR; a panel or a box has no delivery on it), and where its closing stands.",
    columns: [...LINE, c("mo", "MO"), c("bom", "BoM"), c("soi", "SOI"), c("customer", "Customer"), c("type", "Type"), c("months", "Plan months"), c("units", "Units", "int"), c("due", "Due", "day"),
      c("kind", "Which finished"), c("here", "Units still to hand over", "int"), c("madeOn", "All made on", "day"), c("handedOn", "Handed over on", "day"),
      c("madeOrBefore", "Made then or before", "text", "yes = the app holds no earlier day than that one"), c("handedOrBefore", "Handed over then or before", "text", "yes = the app holds no earlier day than that one"), c("closing", "Closing on the ERP")],
  },
  {
    id: "orderFollow", title: "What moved on the orders", grain: "period", takes: ["period"],
    about: "The orders followed over the period (#1362): each order open at its end, or finished or worked on in it, with what its papers placed on it, whether it stopped (started, no paper on its line's last 2 recorded days), is late or will be late. Put together from Orders' own views.",
    columns: [...LINE, c("mo", "MO"), c("bom", "BoM"), c("soi", "SOI"), c("customer", "Customer"), c("type", "Type"), c("worked", "Worked on in the period", "text", "yes or empty"), c("pieces", "Pieces in the period", "int"), c("stages", "Stages worked"),
      c("finished", "All made in the period", "text", "yes or empty"), c("stopped", "Stopped", "text", "yes or empty"), c("lastPaper", "Last paper", "day"), c("left", "Left", "int"), c("due", "Due", "day"),
      c("daysLate", "Days late", "int"), c("willBeLate", "Will be late", "text", "yes or empty"), c("lateOn", "Expected, where it will be late", "day"), c("next", "Next station"), c("holds", "What holds it there")],
  },
  {
    id: "bomTree", title: "What each BoM is made of", grain: "day", takes: ["day"],
    about: "The tree of every BoM on the plans (#1398): each component with its parts, the pieces of each part in a unit, how far each is, and what looks wrong on its parts map (a part the papers write and the map lacks, a line the map's check refuses).",
    columns: [...LINE, c("bom", "BoM"), c("ordered", "Units ordered", "int"), c("component", "Component"), c("holds", "The component waits at"), c("unitsLeft", "Units of the component left", "int"), c("partsNo", "Parts #", "int"), c("part", "Part"),
      c("perUnit", "Pieces a unit", "int"), c("needed", "Pieces needed", "int"), c("made", "Pieces made at the stage", "int"), c("stage", "Stage the part stands at"), c("short", "Short for the next unit", "int"), c("check", "To check on the map", "text", "what looks wrong, or empty")],
  },
  {
    id: "dayTree", title: "What the day's papers came to", grain: "day", takes: ["day", "shift"],
    about: "The day by BoM (#1398): for each component the papers worked on, the pieces they wrote at each stage and the whole units those came to, what is on no order, and the parts its next unit still waits for.",
    columns: [...LINE, c("bom", "BoM"), c("component", "Component"), c("stage", "Stage"), c("pieces", "Pieces worked on", "int"), c("units", "Whole units", "int"), c("noOrder", "Pieces of the component on no order", "int"), c("waitsFor", "Its next unit waits for")],
  },
  {
    id: "looseParts", title: "Pieces no order takes", grain: "period", takes: ["period", "shift"],
    about: "Rows made over what the orders need, or for no order (R012), each with the nearest BoM whose open orders could still take it by its parts map and its code (#1398). A suggestion: the size is checked by a person.",
    columns: [c("day", "Day", "day"), c("shift", "Shift"), ...LINE, c("bom", "BoM"), c("component", "Component"), c("stage", "Stage"), c("pieces", "Pieces over", "int"), c("whole", "The whole row is over", "text", "yes or empty"), c("goesTo", "Could go to"), c("goesNeed", "Units it still needs there", "int"), c("why", "Why it could")],
  },
  {
    id: "monthPlans", title: "Month plans", grain: "day", takes: ["day"],
    about: "Plans: each line's plan of each month as of the day: orders, planned, made, left, late, what was added, corrected and cancelled in it; the plan of the month in work also has its pace and the units it reaches by the month's end.",
    columns: [...LINE, c("month", "Plan month"), c("inWork", "The month in work", "text", "yes or empty"), c("orders", "Orders", "int"), c("planned", "Planned", "int"), c("made", "Made", "int"), c("left", "Left", "int"), c("late", "Late orders", "int"),
      c("state", "Will it finish"), c("pace", "Pace a working day", "num"), c("needs", "Needed a working day", "num"), c("workDays", "Working days left", "int"), c("end", "Units by the month's end at the pace", "int"), c("ends", "Finishes at the pace", "day", "The plan of the month in work: the day its last unit is made at its pace; empty when finished or no pace is known"),
      c("came", "Came on", "day"), c("added", "Orders added", "int"), c("changed", "Orders corrected", "int"), c("cancelled", "Orders cancelled", "int"), c("later", "Orders that came after the day", "int")],
  },
  {
    id: "planGrid", title: "The plan, stage by stage", grain: "day", takes: ["day"],
    about: "Plans › The plan (#1459): each order of each month plan, a row for each stage of each component it needs, in whole units. What is bought outside or not needed has no row, nor have the fins.",
    columns: [...LINE, c("month", "Plan month"), c("bom", "BoM"), c("mo", "MO"), c("type", "Type"), c("component", "Component"), c("stage", "Stage"), c("needed", "Needed", "int"), c("done", "Done", "int"), c("left", "Left", "int"),
      c("required", "Units of the order", "int"), c("made", "Units finished", "int"), c("state", "State", "text", "Late, In work, Not cut yet or Finished"), c("daysLate", "Days late", "int"), c("waits", "The order waits here", "text", "yes or empty"), c("notCut", "Nothing cut yet", "text", "yes or empty, a late order too"), c("due", "Due", "day")],
  },
  {
    id: "planStations", title: "Where the plans stand", grain: "day", takes: ["day"],
    about: "Plans › Every plan: the units of each month plan not made yet, by the station they wait at, a row for each order at a station. A unit waits where its least finished component is. Units of a plan's rows + its made = its planned.",
    columns: [...LINE, c("month", "Plan month"), c("station", "Station"), c("mo", "MO"), c("bom", "BoM"), c("type", "Type"), c("units", "Units", "int")],
  },
  {
    id: "cutPrograms", title: "Cutting programs of the panels", grain: "day", takes: ["day"],
    about: "The panel projects counted by their cutting programs (ADR 0150), a row a program: how many times it ran since the project's first day, the runs its orders need, and whether the next unit waits for it. Units = the runs of the program run least.",
    columns: [...LINE, c("fg", "Project"), c("since", "Counts from", "day"), c("units", "Units cut", "int"), c("said", "Units the cutting messages say", "int", "empty where none was written"), c("no", "No.", "int"), c("program", "Program"), c("runs", "Runs", "int"), c("needed", "Runs the orders need", "int"),
      c("lacking", "The next unit waits for it", "text", "yes or empty"), c("machine", "Machine"), c("sheet", "Sheet (mm)", "num"), c("minutes", "Minutes a run", "num"), c("mos", "Orders")],
  },
  {
    id: "planChanges", title: "Changes of the month plans", grain: "day", takes: ["day"],
    about: "Plans › Every plan: each order added to a month plan, corrected, cancelled in it or moved to it up to the day, with the day and what changed. The orders the first sheet brought have no day and no row.",
    columns: [...LINE, c("month", "Plan month"), c("day", "Day", "day"), c("mo", "MO"), c("change", "Change", "text", "added, changed, cancelled or moved"), c("units", "Units", "int"), c("was", "Units before", "int"), c("fields", "Fields changed"), c("what", "What changed"), c("from", "Came from", "text", "file or typed"), c("reason", "Reason")],
  },
  {
    id: "weekPlan", title: "Week plan", grain: "day", takes: ["day"],
    about: "Plans › The week: what the transformers' plan of the week in work on the day asks for, a row for each delivery day, order and component, with what of it is finished.",
    columns: [c("line", "Line", "line"), c("lineName", "Line name"), c("week", "Week", "int"), c("day", "Delivery day", "day", "empty on what earlier weeks left"), c("carried", "Left from earlier weeks", "text", "yes or empty"), c("passed", "Its day passed", "text", "yes or empty"),
      c("mo", "MO"), c("bom", "BoM"), c("soi", "SOI"), c("component", "Component"), c("asked", "Asked", "int"), c("finished", "Finished", "int"), c("left", "Left", "int"),
      c("likely", "Expected finish", "day", "The component's own; empty when finished, or too few papers to say"), c("fits", "Fits by the week's end", "int", "of the left; empty when finished, or not known (why)"), c("why", "Why not known")],
  },
] as const satisfies readonly SourceDef[];

export type SourceId = (typeof REPORT_SOURCES)[number]["id"];
export const sourceOf = (id: string): SourceDef | null => (REPORT_SOURCES as readonly SourceDef[]).find((s) => s.id === id) ?? null;
