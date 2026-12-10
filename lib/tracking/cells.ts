// A cell read as a number, one helper for every reader (DEBT-15). The readers differ in what text they take, and that
// difference is kept on purpose, named here rather than written three ways:
//   "none"   the engine's own result: a number is a number, text is never one (dashboard, capacity, Trace's papers);
//   "plain"  what the AI read off a paper: a number or number text ("12", " 7 "), else nothing (intake);
//   "commas" a Log cell typed in the sheet: number text may carry thousands commas ("1,200") (paper checks).
// Only finite numbers come back: NaN, Infinity and anything unreadable are null; the caller says what blank means.

export type NumberText = "none" | "plain" | "commas";

export function cellNumber(c: unknown, text: NumberText = "none"): number | null {
  if (typeof c === "number") return Number.isFinite(c) ? c : null;
  if (text === "none" || typeof c !== "string") return null;
  const s = text === "commas" ? c.replace(/,/g, "") : c;
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** A cell as a number, 0 when it is none. */
export const cellNum = (c: unknown, text: NumberText = "none"): number => cellNumber(c, text) ?? 0;

/** A cell as text, trimmed: "" for an empty cell. */
export const cellText = (c: unknown): string => (c === undefined || c === null ? "" : String(c).trim());
/** A cell as text to compare: trimmed, lower case. */
export const cellKey = (c: unknown): string => cellText(c).toLowerCase();
