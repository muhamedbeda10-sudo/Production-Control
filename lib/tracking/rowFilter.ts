// What narrows the recorded rows to those a link names (the words of /records, ADR 0134): one rule for the list of rows
// and for the panel that shows a figure's rows beside another page (ADR 0145). Pure.
import { componentName } from "@/lib/domain/componentName";
import { paperOfKey } from "@/lib/domain/paperCells";
import type { LogEntry } from "./recordingLog";

/** Every word of a row the search looks in. */
export const wordsOfRow = (e: LogEntry): string[] => [e.day, e.shift, e.stage, e.machine, e.fg, e.bom, e.part, componentName(e.part), e.partsNo, e.partsName ?? "", String(e.qty ?? ""), e.mo, e.placed, e.extra ?? "", e.source, e.note, e.by ?? "", ...(e.review ?? [])];
export const rowSays = (e: LogEntry, text: string): boolean => { const needle = text.trim().toLowerCase(); return !needle || wordsOfRow(e).some((x) => x.toLowerCase().includes(needle)); };

export interface RowWords { q?: string; stage?: string; output?: string; lineOf?: string; shift?: string; kind?: string; cell?: string; paper?: string }
/** The rows an address of /records names, the voided ones aside: `output` = a stage the report counts. */
export function rowsNamed(rows: readonly LogEntry[], w: RowWords): LogEntry[] {
  const stages = [...(w.stage ? w.stage.split(",") : []), ...(w.output ? [w.output] : [])], of = paperOfKey(w.cell ?? ""), shift = w.shift?.toLowerCase();
  return rows.filter((e) => !e.voided && (!w.lineOf || e.line === w.lineOf) && (!stages.length || stages.includes(e.stage)) && (shift !== "day" && shift !== "night" ? true : e.shift.toLowerCase() === shift)
    && (w.kind !== "extra" || e.extra !== undefined) && (!of || (e.dept === of.dept && e.shift === of.shift)) && (!w.paper || String(e.recording ?? "") === w.paper) && rowSays(e, w.q ?? ""));
}
