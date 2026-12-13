// The weekly plan's import (on the Orders Registry's Weekly view): the transformers' weekly delivery schedule (the
// planner's demand and due dates). The person picks the sheet, the plan number and its first oven day; the import
// runs the app's own importer, first as a dry run the person checks, then for real on a click
// (lib/server/planImport.ts). No AI reads the file (Beda 13-12, #591). The monthly plans come in on the Plan
// Tracker (Plan orders, D219). Pure.

import { LINE_LABEL } from "./lines";

/** The largest plan file taken. */
export const PLAN_IMPORT_MAX_BYTES = 4 * 1024 * 1024;

export const PLAN_KINDS = ["weekly_tr"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export const isPlanKind = (x: unknown): x is PlanKind => typeof x === "string" && (PLAN_KINDS as readonly string[]).includes(x);

export const PLAN_KIND_LABEL: Record<PlanKind, string> = {
  weekly_tr: `Weekly delivery schedule — ${LINE_LABEL.TR}`,
};

/** The right the weekly plan is imported under. */
export const PLAN_IMPORT_PERM = "plans.import";

/** What an import needs, once known. */
export type PlanImportParams = { kind: "weekly_tr"; sheet: string; planNo: number; startDate: string };

// ------------------------------------------------------------ the checks

const isRealDay = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** How far from today a weekly plan's first day may be. */
export const WEEK_START_BACK_DAYS = 60;
export const WEEK_START_AHEAD_DAYS = 90;

/** The import's parameters checked on their own — what the server holds any request to, whoever sent it.
 *  `sheets`: the workbook's sheet names. Returns the parameters, or what is wrong in plain words. */
export function checkPlanParams(p: { kind?: unknown; sheet?: unknown; planNo?: unknown; startDate?: unknown }, sheets: readonly string[], todayISO: string): { params: PlanImportParams } | { problems: string[] } {
  const problems: string[] = [];
  if (!isPlanKind(p.kind)) return { problems: ["الملف ده الخطة الأسبوعية للمحولات؟ الخطط الشهرية مش بتدخل من هنا: خطة المحولات الشهرية بتدخل من Plan Tracker (Plan orders)."] };
  const sheet = typeof p.sheet === "string" ? sheets.find((s) => s.trim().toLowerCase() === p.sheet!.toString().trim().toLowerCase()) : undefined;
  const pickedSheet = sheet ?? (sheets.length === 1 ? sheets[0] : undefined);
  if (!pickedSheet) problems.push(`أنهي شيت فيهم أستورده؟ (${sheets.join("، ")})`);
  const planNo = Number(p.planNo);
  if (!Number.isInteger(planNo) || planNo <= 0 || planNo > 99_999) problems.push("رقم الخطة الأسبوعية كام؟");
  const start = typeof p.startDate === "string" ? p.startDate : "";
  if (!isRealDay(start)) problems.push("الخطة دي بتبدأ يوم كام بالظبط (أول يوم فرن)؟");
  else if (dayDiff(start, todayISO) < -WEEK_START_BACK_DAYS || dayDiff(start, todayISO) > WEEK_START_AHEAD_DAYS) problems.push(`تاريخ البداية ${start} بعيد قوي عن النهارده (${todayISO}) — متأكد منه؟ اكتبه تاني لو صح.`);
  if (problems.length) return { problems };
  return { params: { kind: "weekly_tr", sheet: pickedSheet!, planNo, startDate: start } };
}

/** The import's parameters in words. */
export function planParamsWords(p: PlanImportParams): string {
  return `${PLAN_KIND_LABEL[p.kind]} · plan ${p.planNo} · from ${p.startDate} · sheet “${p.sheet}”`;
}
