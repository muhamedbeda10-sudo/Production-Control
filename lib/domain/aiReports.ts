// Saved reports — how a person wants a report made, kept under a name so the
// assistant makes it the same way every time ("the monthly material report",
// "Thursday's welding pack", "the daily production report"): the sheets of
// ONE Excel file (each a screen's own sheet or a query, with its filters and
// layout), the file's style, the period the sheets cover (relative — "last
// month" — so a scheduled run reads the right month by itself), what the
// assistant writes with it, and — for a report written as an answer — its
// layout: the shape the person settled on (the headings in order, each
// table's columns and the order of its rows, totals, charts, language), so
// the next run reads the same, to the column. A report has sheets, a layout,
// or both — or is a format: the look of a model Excel file (style.look) kept
// under a name, for the files made after — or a FORM: the person's own Excel
// workbook kept with the report (spec.form names it; its bytes are the
// AiReportForm row) and filled in on every run, its layout the filling map.
// Pure: the limits, the period's dates, and a spec checked and
// cleaned. Storing is lib/server/ai/reports.ts, running
// lib/server/ai/tools/reports.ts.

import { oneLine } from "./aiExplain";
import { PRESET_LABEL, presetRange } from "./dateSlicer";
import { monthLabelFromInput } from "./dates";
import { MAX_FILE_SHEETS } from "./sheetLayout";
import { readLook } from "./sheetLook";
import type { SheetStyleInput } from "./sheetStyle";
import { TEMPLATE_LIMITS } from "./sheetTemplate";
import { fileSizeText } from "./aiFiles";

export const REPORT_LIMITS = {
  name: 80,
  about: 300,
  /** The sheets of one report — one file (make_excel's own limit). */
  sheets: MAX_FILE_SHEETS,
  /** What the assistant is told to write with the file. */
  instruction: 2000,
  /** The shape of a written report — its skeleton, with the data it reads. */
  layout: 6000,
  /** Reports one person may keep. */
  perUser: 40,
  /** Of them, the ones that keep a form (a workbook each). */
  forms: 10,
  fileName: 100,
} as const;

/** The periods a report's sheets cover, read against the day it runs — the
 *  date slicers' own presets (lib/domain/dateSlicer.ts), the ones a report
 *  is made for. */
export const REPORT_PERIODS = ["today", "yesterday", "thisWeek", "lastWeek", "last7", "last30", "thisMonth", "lastMonth"] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export const REPORT_PERIOD_LABEL: Record<ReportPeriod, string> = Object.fromEntries(REPORT_PERIODS.map((p) => [p, PRESET_LABEL[p]])) as Record<ReportPeriod, string>;

export function isReportPeriod(v: unknown): v is ReportPeriod {
  return typeof v === "string" && (REPORT_PERIODS as readonly string[]).includes(v);
}

/** The dates a period covers on a given day: its first and last day, the
 *  month (YYYY-MM) a monthly sheet reads, and that month as the plans label
 *  it ("October 2026"). A period of several months reads its last month. */
export interface ResolvedPeriod {
  from: string;
  to: string;
  month: string;
  monthLabel: string;
}

/** Exact days as a period: the month a monthly sheet reads is the last day's. */
export function periodOf(from: string, to: string): ResolvedPeriod {
  const month = to.slice(0, 7);
  return { from, to, month, monthLabel: monthLabelFromInput(month) ?? month };
}

export function resolveReportPeriod(period: ReportPeriod, todayISO: string): ResolvedPeriod {
  const { from, to } = presetRange(period, todayISO);
  return periodOf(from, to);
}

/** One sheet of a report, as make_excel takes it (its `sheet`, its inputs
 *  and its `tab` in the file). The dated inputs it leaves out are filled
 *  from the report's period when it runs. */
export type ReportSheetSpec = { sheet: string; tab?: string } & Record<string, unknown>;

export interface ReportSpec {
  /** The Excel file's sheets — none for a report written as an answer alone. */
  sheets: ReportSheetSpec[];
  style?: SheetStyleInput;
  period?: ReportPeriod;
  /** The file's name without .xlsx; the report's name when left out. */
  fileName?: string;
  /** What the assistant writes with the file — the summary, the charts, the language. */
  instruction?: string;
  /** The form the report fills in: the person's own workbook, kept with it
   *  (its bytes apart, in AiReportForm) — its file name. The layout is then
   *  its filling map: which cell or table takes what, and the data it reads. */
  form?: { name: string };
  /** The shape of the report as written: its headings in order, each table
   *  with its columns and the order of its rows, totals, charts and language,
   *  and which data each part reads (the tools or queries, their filters) —
   *  followed to the column on every run. */
  layout?: string;
}

/** What a saved report makes: an Excel file, a written report, or both — or
 *  nothing by itself: a format, the look of a model file kept under a name
 *  for the files made after (make_excel's like). */
export type ReportKind = "file" | "written" | "both" | "format" | "form";
export const reportKindOf = (spec: Pick<ReportSpec, "sheets" | "layout" | "form">): ReportKind =>
  spec.form ? "form" : spec.sheets.length > 0 ? (spec.layout ? "both" : "file") : spec.layout ? "written" : "format";
export const REPORT_KIND_LABEL: Record<ReportKind, string> = {
  file: "Excel file", written: "Written report", both: "Excel file and written report", format: "Excel format (a look for other files)", form: "Excel form (filled in)",
};

/** What is wrong with a report as it would be kept, or null: it makes
 *  something — an Excel file (sheets), a written report (layout), a format
 *  (a model file's look) or a form filled in — and a form, filled in as it
 *  is, never comes with sheets, which would not be made beside it. */
export function reportSpecProblem(spec: Pick<ReportSpec, "sheets" | "layout" | "style" | "form">): string | null {
  if (spec.form && spec.sheets.length > 0) return "A form is filled in as it is — it takes no sheets: keep the form and the sheets as two reports.";
  if (spec.sheets.length === 0 && !spec.layout?.trim() && !spec.form && !keepsLook(spec.style)) {
    return "A report needs its sheets (an Excel file), its layout (a written report), or both — or a model file's look (a format), or a form to fill in.";
  }
  return null;
}

/** What is wrong with a workbook as a form to keep, or null: an .xlsx within
 *  what a form may weigh. A kept form is downloaded again as it was saved,
 *  by everyone it is shared with, so no macro workbook is kept. */
export function formProblem(f: { name: string; size: number }): string | null {
  if (!/\.xlsx$/i.test(f.name)) return `"${f.name}" cannot be kept as a form — only an .xlsx is: a macro workbook (.xlsm) or an old .xls is saved as .xlsx first (a filled copy carries no macros anyway).`;
  if (f.size > TEMPLATE_LIMITS.bytes) return `"${f.name}" is ${fileSizeText(f.size)} — a form to keep is at most ${fileSizeText(TEMPLATE_LIMITS.bytes)}.`;
  return null;
}

/** A kept form's name read back — null when it is not one. */
const readForm = (v: unknown): { name: string } | null => {
  const name = v && typeof v === "object" ? (v as { name?: unknown }).name : null;
  return typeof name === "string" && name.trim() ? { name: name.trim() } : null;
};

/** Whether a kept style carries a model file's look. */
const keepsLook = (style: unknown): boolean => !!style && typeof style === "object" && readLook((style as { look?: unknown }).look) !== null;

/** The dated inputs a period fills on a sheet, by what the sheet takes —
 *  only where the sheet does not fix them itself. The screens' sheets that
 *  read a month, a day or a plan month take the period's last month or day. */
export function sheetForPeriod<T extends ReportSheetSpec>(spec: T, takes: readonly string[], p: ResolvedPeriod): T {
  const out: ReportSheetSpec = { ...spec };
  const has = (k: string) => out[k] !== undefined && out[k] !== null && out[k] !== "";
  const fixedPeriod = has("from") || has("to") || out.allTime === true;
  if (takes.includes("from") && !fixedPeriod) {
    out.from = p.from;
    if (takes.includes("to")) out.to = p.to;
  }
  if (takes.includes("month") && !has("month")) out.month = p.month;
  if (takes.includes("day") && !has("day")) out.day = p.to;
  if (takes.includes("planMonth") && !has("planMonth")) out.planMonth = p.monthLabel;
  return out as T;
}

/** A text as one line, whole — checked against its limit by the caller. */
const line = (v: unknown) => (typeof v === "string" ? oneLine(v, 100_000) : "");

/** A report's name, about, instruction and layout cleaned, or what is wrong. */
export function cleanReportHead(i: { name: unknown; about?: unknown; instruction?: unknown; fileName?: unknown; layout?: unknown }): { name: string; about: string; instruction: string; fileName: string; layout: string } | { error: string } {
  const name = line(i.name);
  if (!name) return { error: "Give the report a name." };
  if (name.length > REPORT_LIMITS.name) return { error: `Keep the name under ${REPORT_LIMITS.name} characters.` };
  const about = line(i.about);
  if (about.length > REPORT_LIMITS.about) return { error: `Keep the description under ${REPORT_LIMITS.about} characters.` };
  const instruction = typeof i.instruction === "string" ? i.instruction.trim() : "";
  if (instruction.length > REPORT_LIMITS.instruction) return { error: `Keep the instruction under ${REPORT_LIMITS.instruction} characters.` };
  const fileName = line(i.fileName).replace(/\.xlsx$/i, "");
  if (fileName.length > REPORT_LIMITS.fileName) return { error: `Keep the file name under ${REPORT_LIMITS.fileName} characters.` };
  const layout = typeof i.layout === "string" ? i.layout.trim() : "";
  if (layout.length > REPORT_LIMITS.layout) return { error: `Keep the layout under ${REPORT_LIMITS.layout} characters.` };
  return { name, about, instruction, fileName, layout };
}

/** Two names that read the same, whatever their case and spacing. */
export function sameReportName(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  return norm(a) === norm(b);
}

/** A kept spec read back from the database — null when it is not one: a
 *  report has sheets (a file), a layout (a written report), or both. */
export function readReportSpec(raw: unknown): ReportSpec | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const rawSheets = o.sheets === undefined ? [] : o.sheets;
  if (!Array.isArray(rawSheets) || rawSheets.length > REPORT_LIMITS.sheets) return null;
  const sheets: ReportSheetSpec[] = [];
  for (const s of rawSheets) {
    if (!s || typeof s !== "object" || Array.isArray(s) || typeof (s as { sheet?: unknown }).sheet !== "string") return null;
    sheets.push(s as ReportSheetSpec);
  }
  const layout = typeof o.layout === "string" && o.layout.trim() ? o.layout : "";
  const form = readForm(o.form);
  const style = o.style && typeof o.style === "object" ? (o.style as SheetStyleInput) : undefined;
  // a format: no sheets, no layout — the look alone; a form: its workbook
  if (reportSpecProblem({ sheets, layout, style, form: form ?? undefined })) return null;
  return {
    sheets,
    ...(style ? { style } : {}),
    ...(isReportPeriod(o.period) ? { period: o.period } : {}),
    ...(typeof o.fileName === "string" && o.fileName ? { fileName: o.fileName } : {}),
    ...(typeof o.instruction === "string" && o.instruction ? { instruction: o.instruction } : {}),
    ...(layout ? { layout } : {}),
    ...(form ? { form } : {}),
  };
}

/** The parts of a saved report a rewrite may drop (the rest it replaces by
 *  giving them): its file's sheets, its written layout, what is written with
 *  it, its period, its style (title, colours, marks), the model file's look
 *  and the file's name. */
export const REPORT_PARTS = ["sheets", "layout", "instruction", "period", "style", "look", "fileName"] as const;
export type ReportPart = (typeof REPORT_PARTS)[number];

/** A saved report rewritten in part: what the change gives replaces the
 *  saved part, what it leaves out stays as it was saved, and a part named in
 *  `remove` goes — so "add a column", "make it weekly" or a new name never
 *  loses the layout, the sheets or the look the change did not mention. A
 *  new style keeps the saved look unless it brings its own, and a new look
 *  alone (a model file given for a saved report) keeps the saved style. A
 *  form stays with its report unless the change brings another. */
export function mergeReportSpec(saved: ReportSpec, change: Partial<ReportSpec>, remove: readonly ReportPart[] = []): ReportSpec {
  const gone = (p: ReportPart) => remove.includes(p);
  const given = (v: string | undefined) => typeof v === "string" && v.trim() !== "";
  const sheets = change.sheets && change.sheets.length > 0 ? change.sheets : gone("sheets") ? [] : saved.sheets;
  const period = change.period ?? (gone("period") ? undefined : saved.period);
  const fileName = given(change.fileName) ? change.fileName : gone("fileName") ? undefined : saved.fileName;
  const instruction = given(change.instruction) ? change.instruction : gone("instruction") ? undefined : saved.instruction;
  const layout = given(change.layout) ? change.layout : gone("layout") ? undefined : saved.layout;
  const form = change.form ?? saved.form;
  // the look rides in the style: kept through a new style, dropped only by name
  const { look: savedLook, ...savedStyle } = saved.style ?? {};
  const { look: newLook, ...newStyle } = change.style ?? {};
  const base = Object.keys(newStyle).length > 0 ? newStyle : gone("style") ? {} : savedStyle;
  const look = newLook ?? (gone("look") ? undefined : savedLook);
  const style = { ...base, ...(look ? { look } : {}) } as SheetStyleInput;
  return {
    sheets,
    ...(Object.keys(style).length > 0 ? { style } : {}),
    ...(period ? { period } : {}),
    ...(fileName ? { fileName } : {}),
    ...(instruction ? { instruction } : {}),
    ...(layout ? { layout } : {}),
    ...(form ? { form } : {}),
  };
}

/** A report as the chat and the tools list it. */
export interface AiReportView {
  id: number;
  name: string;
  about: string;
  ownerId: number;
  ownerName: string;
  shared: boolean;
  period: ReportPeriod | null;
  sheets: string[];
  kind: ReportKind;
  /** It keeps a model file's look (its style's). */
  look: boolean;
  /** The form it fills in — its file name; null for a report with none. */
  form: string | null;
  updatedAt: string;
}

/** A report as the chat's tile offers it. */
export type AiQuickReport = Pick<AiReportView, "id" | "name">;

/** A saved report as its card on the Reports pane reads it: the list's line
 *  with what the report keeps — its layout and what is written with it —
 *  and whether it is the reader's own. */
export interface AiReportDetail extends AiReportView {
  mine: boolean;
  layout: string;
  instruction: string;
}
