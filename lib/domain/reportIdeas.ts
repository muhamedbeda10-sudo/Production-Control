// Ready-made reports — the reports a plant like this one keeps, offered on
// the Reports pane and by the assistant when the person asks which report to
// use: each a whole saved report (lib/domain/aiReports.ts) — its sheets or
// its written layout, its period read against the day it runs — kept as the
// person's own in one click, then theirs to change through the assistant.
// Pure: the catalogue, and which of it one person is offered.

import { reportKindOf, sameReportName, type ReportKind, type ReportSpec } from "./aiReports";
import { TRACKER_LV_TAB } from "./tabs";

export const REPORT_IDEA_GROUPS = ["Production", "Planning", "Material", "Close-out"] as const;
export type ReportIdeaGroup = (typeof REPORT_IDEA_GROUPS)[number];

export interface ReportIdea {
  /** Its name in the address of an action — never shown. */
  key: string;
  /** The name it is saved under. */
  name: string;
  about: string;
  group: ReportIdeaGroup;
  /** The screens (lib/domain/tabs.ts) it reads: offered only to someone all of them are opened to. */
  tabs: readonly string[];
  spec: ReportSpec;
}

const lines = (...l: string[]) => l.join("\n");

export const REPORT_IDEAS: readonly ReportIdea[] = [
  {
    key: "daily-production-report",
    name: "Daily production report",
    about: "Yesterday on one page: output, efficiency by department, what was made and the machine stops.",
    group: "Production",
    tabs: ["shifts"],
    spec: {
      sheets: [],
      period: "yesterday",
      layout: lines(
        "# Daily production report — the day, written out",
        "1. KPI cards: output (pieces), efficiency %, booked hours, overtime hours, machine stop hours.",
        "2. ## Departments — table: Department | People | Booked h | Earned h | Efficiency % | Output. Rows in the plant's department order, transformers then LV panels; a Total row. Data: the dashboard's Production department table for the day.",
        "3. ## What was made — table: Line | Item | Type | Stage | Pieces | Month plan. Rows by line, then item. Data: the dashboard's output by item and type for the day.",
        "4. ## Machine stops — table: Machine | Section | Reason | From | To | Hours. Longest first; a Total row. Data: the day's machine stops.",
        "5. ## Notes — at most three lines: the department furthest below its target and why, the longest stop, what needs a decision today.",
      ),
      instruction: "Write it in the person's language. Leave a part out, with one line saying so, when the day has no data for it.",
    },
  },
  {
    key: "daily-production-pack",
    name: "Daily production pack",
    about: "Yesterday's figures as one Excel file: departments, output by item, the daily log of each line, machine stops and attendance.",
    group: "Production",
    tabs: ["shifts", "handover"],
    spec: {
      sheets: [
        { sheet: "production", tab: "Departments" },
        { sheet: "output_by_type", tab: "Output by item" },
        // the Daily log reads one line at a time: a tab each, as the other tabs cover the whole plant
        { sheet: "daily_log", tab: "Log TR", line: "TR" },
        { sheet: "daily_log", tab: "Log LV", line: "LV" },
        { sheet: "machine_stops", tab: "Machine stops" },
        { sheet: "shift_attendance", tab: "Attendance" },
      ],
      period: "yesterday",
      style: { title: "Daily production pack" },
      instruction: "Open with the day's output and efficiency in three lines, then name the department furthest below its target and the longest machine stop.",
    },
  },
  {
    key: "weekly-production-review",
    name: "Weekly production review",
    about: "Last week against the week before: efficiency by department, day against night, output against the month's plan and the stops.",
    group: "Production",
    tabs: ["shifts"],
    spec: {
      sheets: [],
      period: "lastWeek",
      layout: lines(
        "# Weekly production review — the week's first and last day",
        "1. KPI cards, each with its change on the week before: output (pieces), efficiency %, booked hours, overtime hours, machine stop hours.",
        "2. ## Efficiency by department — a bar chart of efficiency % by department against the target line, then the table: Department | Booked h | Earned h | Efficiency % | Week before % | Change. Rows in the plant's department order; a Total row. Data: the dashboard's Production department table for the week and for the week before.",
        "3. ## Day against night — table: Department | Day h | Day efficiency % | Night h | Night efficiency %. Data: the dashboard's Production day against night for the week.",
        "4. ## Output against the plan — table: Line | Item | Type | Pieces this week | Month plan | % of plan. Data: the dashboard's output by item and type for the week.",
        "5. ## Machine stops — a Pareto chart of stop hours by reason, then the five longest stops: Machine | Reason | Day | Hours. Data: the week's machine stops.",
        "6. ## Actions — at most three, each with who it is for.",
      ),
      instruction: "Write it in the person's language. Say which week it compares with.",
    },
  },
  {
    key: "shift-comparison-pack",
    name: "Day and night shift pack",
    about: "Last week's day shift against the night shift, department by department, with every unit-day behind it.",
    group: "Production",
    tabs: ["shifts"],
    spec: {
      sheets: [
        { sheet: "production_shifts", tab: "Day vs night" },
        { sheet: "production_days", tab: "Unit days" },
      ],
      period: "lastWeek",
      style: { title: "Day and night shift pack" },
      instruction: "Say which shift earned more per booked hour in each department, and the widest gap.",
    },
  },
  {
    key: "plan-status-pack",
    name: "Plan status pack",
    about: "The Plan Tracker as it stands, transformers and LV panels on their own tabs.",
    group: "Planning",
    // the Plan Tracker is a screen per line: the pack reads both
    tabs: ["tracker", TRACKER_LV_TAB],
    spec: {
      sheets: [
        { sheet: "plan_tracker", tab: "Transformers", line: "TR" },
        { sheet: "plan_tracker", tab: "LV Panels", line: "LV" },
      ],
      style: { title: "Plan status" },
      instruction: "Say for each line how many orders are finished, in progress and not started, and name the orders furthest behind.",
    },
  },
  {
    key: "monthly-material-report",
    name: "Monthly material report",
    about: "Last month's sheet metal: nesting planned against what was used, the plan's material sheet and the store's count.",
    group: "Material",
    tabs: ["analytics", "material", "physical"],
    spec: {
      sheets: [
        { sheet: "material_dashboard", tab: "Used vs BOM" },
        { sheet: "material", tab: "Nesting" },
        { sheet: "physical_stock", tab: "Store count" },
      ],
      period: "lastMonth",
      style: { title: "Monthly material report" },
      instruction: "Say how many sheets were used against the BOM, the parts that used the most over it, and the codes the store counts short of the system stock.",
    },
  },
  {
    key: "monthly-consumables-review",
    name: "Monthly consumables review",
    about: "Last month's consumables: each item against its limit with the trend, what went out, and the powder scrap.",
    group: "Material",
    tabs: ["consumables"],
    spec: {
      sheets: [
        { sheet: "consumables_monthly", tab: "Monthly review" },
        { sheet: "consumables_summary", tab: "Handed out" },
        { sheet: "powder_scrap", tab: "Powder scrap" },
      ],
      period: "lastMonth",
      style: { title: "Monthly consumables review" },
      instruction: "Name the items over their limit and the ones rising month on month, then the powder scrap against the month before.",
    },
  },
  {
    key: "weekly-closeout-close-out",
    name: "Weekly close-out",
    about: "Last week's close-outs logged on the Close-out log: the quantity closed per product series by day, and the log behind it.",
    group: "Close-out",
    tabs: ["closeout"],
    spec: {
      sheets: [
        { sheet: "closeout_daily", tab: "Closed by day" },
        { sheet: "closeout_log", tab: "Close-out log" },
      ],
      period: "lastWeek",
      style: { title: "Weekly close-out" },
      instruction: "Say how much was closed per series over the week, the best and the weakest day, and what is still waiting for its MO or to be closed.",
    },
  },
];

export function reportIdeaByKey(key: unknown): ReportIdea | null {
  return typeof key === "string" ? REPORT_IDEAS.find((i) => i.key === key) ?? null : null;
}

/** Whether a ready-made report may be offered to someone: every screen it reads is opened to them. */
export function reportIdeaOpenTo(idea: ReportIdea, hidden: ReadonlySet<string>): boolean {
  return idea.tabs.every((t) => !hidden.has(t));
}

/** A ready-made report as it is offered. */
export interface ReportIdeaView {
  key: string;
  name: string;
  about: string;
  group: ReportIdeaGroup;
  kind: ReportKind;
  period: ReportSpec["period"] | null;
  /** The tabs of its file, in order — none for a written report. */
  sheets: string[];
}

/** The ready-made reports one person is offered: the ones whose screens are
 *  all opened to them, less the ones they already keep (by name — their own
 *  or one shared with everyone). */
export function reportIdeasFor(o: { hidden: ReadonlySet<string>; savedNames: readonly string[] }): ReportIdeaView[] {
  return REPORT_IDEAS.filter((i) => reportIdeaOpenTo(i, o.hidden) && !o.savedNames.some((n) => sameReportName(n, i.name))).map((i) => ({
    key: i.key,
    name: i.name,
    about: i.about,
    group: i.group,
    kind: reportKindOf(i.spec),
    period: i.spec.period ?? null,
    sheets: i.spec.sheets.map((s) => s.tab ?? s.sheet),
  }));
}
