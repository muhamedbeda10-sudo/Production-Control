// How an answer's Markdown table and callouts read — pure, for the renderer
// (components/AiMarkdown.tsx) and its tests:
//
//   a column is names (an MO, a BOM, a code — never grouped), years and
//   dates (a bare year stays as it is) or amounts (grouped), read off its
//   head; a figure of four digits or more gets its thousands separated by
//   that kind; a long table folds past TABLE_FOLD_AT rows; a blockquote
//   opening with ⚠️ / ✅ / ❌ / 💡 is a callout in that tone; a heading is a
//   section of a kind (Summary, Causes, Suggestions …) that gets its icon.

import { readableDate } from "./fieldNames";

/** How many rows a table shows before it folds. */
export const TABLE_FOLD_AT = 15;

/** What a column holds, read off its head. With no head to go by
 *  ("unknown"), a bare year is left alone and a figure of five digits or
 *  more is grouped — a four-digit one may be an MO. */
export type ColumnKind = "id" | "year" | "amount" | "unknown";
export function columnKind(head: string): ColumnKind {
  const h = head.trim();
  if (!h) return "unknown";
  if (/\b(mo|mos|bom|boms|soi|id|ids|code|codes|serial|serials|badge|ref|kva|fg)\b|\bno\.?$|رقم|كود|سيريال/i.test(h)) return "id";
  if (/\b(year|date|day|month|week)\b|سنة|تاريخ|يوم|شهر|أسبوع/i.test(h)) return "year";
  return "amount";
}

/** The units a figure in a cell may carry, as the model writes them. */
export const FIGURE_UNITS = "pcs|pc|h|hrs|kg|mm|d|days?|يوم|أيام|قطعة|ساعة|كجم";

const NUMERIC = new RegExp(`^[\\s$€£%+\\-−–—.,0-9/٪٠-٩]*(?:[0-9٠-٩][\\s$€£%.,0-9/٪٠-٩]*)?(?:\\s*(?:${FIGURE_UNITS})\\.?)?\\s*$`, "u");

/** A date written with slashes or dots (02/11/2026, 2.11.2026) — digits, but
 *  not a figure. */
const SLASHED_DATE = /^\s*\d{1,4}[/.]\d{1,2}[/.]\d{1,4}\s*$/;

/** A cell holding a figure: a number, a percentage, a count with its unit,
 *  a ratio — what lines up on the end side with the other figures. A date
 *  ("2026-11-02", "02/11/2026") is not one. */
export const isFigure = (text: string): boolean =>
  text.trim() !== "" && NUMERIC.test(text) && /[0-9٠-٩]/.test(text) && !SLASHED_DATE.test(text) && readableDate(text) === null;

export type CalloutTone = "warn" | "ok" | "bad" | "info";

/** What a section of an answer is about, read off its heading — the icon
 *  and the tone the chat gives it. */
export type SectionKind = "summary" | "details" | "causes" | "suggestions" | "risks" | "next" | "status" | "schedule" | "material" | "quality" | "figures" | "notes" | "other";

/** A heading's leading emoji (and the space after it) — the chat's icon
 *  stands for it, so a heading never carries two. */
const LEADING_EMOJI = /^\s*(?:[\p{Extended_Pictographic}\p{Regional_Indicator}\u{FE0F}\u{200D}\u{20E3}]|[0-9#*]\u{FE0F}?\u{20E3})+\s*/u;

/** The heading's text without a leading emoji. */
export const withoutLeadingEmoji = (text: string) => text.replace(LEADING_EMOJI, "");
