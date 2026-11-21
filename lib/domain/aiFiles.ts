// The workbook helpers the app's own exports use (lib/excel/workbook.ts, the
// material history).

/** An .xlsx workbook's media type. */
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Sheet names as Excel takes them: at most 31 characters, none of []:*?/\,
 *  each one different ("Plan", "Plan 2", "Plan 3"). */
export function sheetNamesOf(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = raw.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Sheet";
    let n = base;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 31 - ` ${i}`.length)} ${i}`;
    used.add(n.toLowerCase());
    return n;
  });
}
