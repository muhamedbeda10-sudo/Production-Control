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


export const REPORT_IDEAS: readonly ReportIdea[] = [
  {
    key: "daily-production-pack",
    name: "Daily production pack",
    about: "Yesterday's figures as one Excel file: the daily log of each line, machine stops and attendance.",
    group: "Production",
    tabs: ["shifts", "handover"],
    spec: {
      sheets: [
        // the Daily log reads one line at a time: a tab each
        { sheet: "daily_log", tab: "Log TR", line: "TR" },
        { sheet: "daily_log", tab: "Log LV", line: "LV" },
        { sheet: "machine_stops", tab: "Machine stops" },
        { sheet: "shift_attendance", tab: "Attendance" },
      ],
      period: "yesterday",
      style: { title: "Daily production pack" },
      instruction: "Open with the day's output in three lines, then name the longest machine stop.",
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
    about: "Last month's sheet metal: the plan's material sheet.",
    group: "Material",
    tabs: ["material"],
    spec: {
      sheets: [{ sheet: "material", tab: "Nesting" }],
      period: "lastMonth",
      style: { title: "Monthly material report" },
      instruction: "Say how many sheets the nesting planned and the parts that take the most.",
    },
  },
  {
    key: "monthly-consumables-review",
    name: "Monthly consumables review",
    about: "Last month's consumables: what went out, the limits as they stand, and the powder scrap.",
    group: "Material",
    tabs: ["consumables"],
    spec: {
      sheets: [
        { sheet: "consumables_summary", tab: "Handed out" },
        { sheet: "consumables_limits", tab: "Limits" },
        { sheet: "powder_scrap", tab: "Powder scrap" },
      ],
      period: "lastMonth",
      style: { title: "Monthly consumables review" },
      instruction: "Name the items handed out most and the ones over their limit, then the powder scrap.",
    },
  },
  {
    key: "weekly-closeout-close-out",
    name: "Weekly close-out",
    about: "Last week's rows of the Closed log.",
    group: "Close-out",
    tabs: ["closeout"],
    spec: {
      sheets: [
        { sheet: "closeout_log", tab: "Closed log" },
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
