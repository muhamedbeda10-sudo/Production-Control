// The report sources (ADR 0107, #802): the app's fixed row sets a report may read. Each is a thin read of what the
// engine and the screens already compute (the server's loaders, lib/server/reports/sources.ts), named here with its
// columns so a definition is checked against them and the API's catalogue lists them. A new kind of data is a new
// entry here and a loader there: the one change to Reports that needs a release.

import type { Format } from "./spec";

/** What a source is read for: one day (as of it), a period (its days' rows), or now (as of today, whatever is picked). */
export type SourceGrain = "day" | "period" | "now";
/** Which of the report's filters a source takes (a line filter applies to every source with a `line` column). */
export type SourceInput = "day" | "period" | "shift" | "planMonth";

export interface SourceColumn { id: string; label: string; format: Format; about?: string }
export interface SourceDef { id: string; title: string; about: string; grain: SourceGrain; takes: readonly SourceInput[]; columns: readonly SourceColumn[] }

const c = (id: string, label: string, format: Format = "text", about?: string): SourceColumn => ({ id, label, format, ...(about ? { about } : {}) });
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
      c("outputVsTarget", "Output vs target", "pct", "Made on the day ÷ target a day"), c("diff", "Vs target", "sign", "Made on the day − target"),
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
    columns: [c("day", "Day", "day"), c("label", "Day (short)"), ...LINE, c("state", "State", "text", "made, unrecorded or off"), c("made", "Units made", "int"), c("target", "Target", "int"), c("diff", "Vs target", "sign")],
  },
  {
    id: "orders", title: "Orders", grain: "day", takes: ["day"],
    about: "Every MO of the three lines open or worked on the day (the Dashboard's orders table): planned, made on the day by shift, done, supplied (TR), remaining, status, achievement and shortage, due and expected days, the delay note. Delayed first.",
    columns: [...LINE, c("sub", "Plan line", "text", "The plan's own line word: transformers, USS, PSS or MB"), c("so", "SO"), c("soi", "SOI"), c("mo", "MO"), c("product", "Product"), c("fg", "FG / BoM"), c("status", "Status"),
      c("planned", "Planned", "int"), c("dayShift", "Made · day", "int"), c("nightShift", "Made · night", "int"), c("madeOnDay", "Made on the day", "int"), c("done", "Done", "int"),
      c("suppliedOnDay", "Supplied on the day", "int"), c("suppliedToDate", "Supplied to date", "int"), c("remaining", "Remaining", "int"),
      c("achievement", "Achievement", "pct"), c("shortage", "Shortage", "pct"), c("due", "Due", "day"), c("daysLate", "Days late", "int"), c("expected", "Expected", "day"),
      c("expectedHow", "Expected from", "text", "typed (on the delay note) or computed"), c("reason", "Delay reason", "text", "as typed on the delay note"),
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
    id: "quality", title: "Data quality", grain: "now", takes: [],
    about: "Log › Data quality's findings now: severity, source, line, MO, stage, what is wrong and how to fix it.",
    columns: [c("severity", "Severity"), c("source", "Source"), c("line", "Line"), c("mo", "MO"), c("model", "Model"), c("stage", "Stage"), c("qty", "Qty", "num"), c("unit", "Unit"),
      c("day", "Day", "day"), c("what", "What"), c("fix", "Fix"), c("href", "Fix link")],
  },
] as const satisfies readonly SourceDef[];

export type SourceId = (typeof REPORT_SOURCES)[number]["id"];
export const SOURCE_IDS = REPORT_SOURCES.map((s) => s.id) as SourceId[];
export const sourceOf = (id: string): SourceDef | null => (REPORT_SOURCES as readonly SourceDef[]).find((s) => s.id === id) ?? null;
export const isSourceId = (id: string): id is SourceId => sourceOf(id) !== null;
