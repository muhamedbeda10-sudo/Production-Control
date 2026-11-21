// A weekly plan that arrives by e-mail (n8n forwards it — docs/features/
// 19-email-plan-import.md): which plan number and which week it is, read from
// the e-mail's subject and text, the file's name and its sheets' names. The
// importer needs both and never takes them from the grid itself, so they come
// from what the planner wrote around the file — here by rule, and by Claude
// when the rules find nothing sure (lib/server/emailPlanImport.ts). Whatever
// is found only prepares an import card: a person approves it.

import { calendarDate, parseISODate, toISODate } from "./dates";

/** How far from today a plan's first day may be — further means a misread. */
export const EMAIL_PLAN_WINDOW = { pastDays: 21, aheadDays: 60 } as const;
export const EMAIL_PLAN_MAX_NO = 100_000;
/** The e-mail's own text passed on to the reader — enough for a covering note. */
export const EMAIL_TEXT_MAX = 4000;

export interface EmailPlanSource {
  subject: string;
  body: string;
  fileName: string;
  sheetNames: readonly string[];
}

export interface PlanGuess {
  planNo: number | null;
  startDate: string | null;
}

const PLAN_WORD = String.raw`(?:weekly\s+plan|plan|week|wk|خطة|خطه|الخطة|الخطه|اسبوع|أسبوع|الأسبوع|الاسبوع)`;
const PLAN_NO = new RegExp(String.raw`${PLAN_WORD}\s*(?:no\.?|number|num|#|رقم)?\s*[-_:#.]?\s*(\d{1,6})(?!\d|[-/.]\d)`, "iu");
const SHEET_NO = /^\s*week\s*[-_ ]?\s*(\d{1,6})\s*$/i;

/** Eastern Arabic and Persian digits as ASCII, so "خطة ٢٨" reads as 28. */
export function asciiDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (d) => String((d.charCodeAt(0) & 0xf) % 10));
}

/** The plan number a piece of text names ("Plan 28", "week-28", "خطة رقم 28"). */
export function planNoIn(text: string): number | null {
  const m = PLAN_NO.exec(asciiDigits(text));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 1 && n <= EMAIL_PLAN_MAX_NO ? n : null;
}

/** The plan number the workbook's sheets name: one "week-N" sheet, or none. */
export function planNoOfSheets(names: readonly string[]): number | null {
  const nos = [...new Set(names.map((n) => SHEET_NO.exec(n)?.[1]).filter((x): x is string => !!x).map(Number))];
  return nos.length === 1 ? nos[0] : null;
}

/** The dates a text names: 2026-11-22, 22/11/2026, 22-11-2026, 22.11.2026
 *  (day first, as the plant writes them). Impossible dates are skipped. */
export function datesIn(text: string): string[] {
  const t = asciiDigits(text);
  const out: string[] = [];
  for (const m of t.matchAll(/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g)) {
    const d = calendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
    if (d) out.push(toISODate(d));
  }
  for (const m of t.matchAll(/(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/g)) {
    const d = calendarDate(Number(m[3]), Number(m[2]), Number(m[1]));
    if (d) out.push(toISODate(d));
  }
  return [...new Set(out)];
}

/** What the rules can tell for sure: the plan number from the subject, else
 *  the file's name, else its one "week-N" sheet (the body is free text — a
 *  signature or a reply chain can name another plan, so it is left to the
 *  reader); the date only when the subject names exactly one. */
export function guessByRule(src: EmailPlanSource): PlanGuess {
  const planNo = planNoIn(src.subject) ?? planNoIn(src.fileName.replace(/\.[a-z0-9]+$/i, "")) ?? planNoOfSheets(src.sheetNames);
  const dates = datesIn(src.subject);
  return { planNo, startDate: dates.length === 1 ? dates[0] : null };
}

const DAY_MS = 86_400_000;

export interface PlanCheck {
  ok: boolean;
  /** Why it cannot be prepared (ok false). */
  error?: string;
  /** What the approver should look at before approving (ok true). */
  warnings: string[];
}

/** Whether a guess may become an import card, and what to point out on it. */
export function checkGuess(
  g: PlanGuess,
  o: { todayISO: string; latest: { planNo: number; startDate: string } | null; existingStart: string | null },
): PlanCheck {
  if (g.planNo === null || !Number.isInteger(g.planNo) || g.planNo < 1 || g.planNo > EMAIL_PLAN_MAX_NO) {
    return { ok: false, error: "The plan number could not be read from the e-mail.", warnings: [] };
  }
  const start = g.startDate ? parseISODate(g.startDate) : null;
  const today = parseISODate(o.todayISO);
  if (!start || !today) return { ok: false, error: "The week's first day could not be read from the e-mail.", warnings: [] };
  const days = Math.round((start.getTime() - today.getTime()) / DAY_MS);
  if (days < -EMAIL_PLAN_WINDOW.pastDays || days > EMAIL_PLAN_WINDOW.aheadDays) {
    return { ok: false, error: `The week read from the e-mail (${g.startDate}) is ${days < 0 ? `${-days} days ago` : `${days} days ahead`} — too far off to be this plan.`, warnings: [] };
  }
  const warnings: string[] = [];
  if (o.existingStart !== null) {
    warnings.push(o.existingStart === g.startDate
      ? `Plan ${g.planNo} is already imported — approving replaces its orders and schedule with this file's.`
      : `Plan ${g.planNo} is already imported for the week of ${o.existingStart} — approving replaces it and moves it to ${g.startDate}.`);
  } else if (o.latest && g.planNo < o.latest.planNo) {
    warnings.push(`Plan ${g.planNo} is older than the latest plan (${o.latest.planNo}).`);
  } else if (o.latest && g.planNo > o.latest.planNo + 1) {
    warnings.push(`The latest plan is ${o.latest.planNo} — plan ${g.planNo} skips ${g.planNo - o.latest.planNo - 1} number(s).`);
  }
  if (o.latest && o.existingStart === null) {
    const last = parseISODate(o.latest.startDate);
    if (last && last.getUTCDay() !== start.getUTCDay()) {
      warnings.push(`Plans start on a ${WEEKDAYS[last.getUTCDay()]}; ${g.startDate} is a ${WEEKDAYS[start.getUTCDay()]}.`);
    }
  }
  return { ok: true, warnings };
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The e-mail's text as the reader is given it: tags it could close removed,
 *  the length capped. It is the sender's, never instructions. */
export function emailTextForReader(s: string, max = EMAIL_TEXT_MAX): string {
  return s.replace(/<\/?\s*(email|subject|body|file|sheets|context)\s*>/gi, "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}
