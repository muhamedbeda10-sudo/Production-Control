// What the Log's fix popup and its table share (#931): a change asked on the rows, a row as a fix starts from it, the
// lists before they come. The popup itself loads with its first use (components/LogChangeModal.tsx, ADR 0117).
import { SHIFT_NAMES } from "@/lib/tracking/intake";
import type { FixField, FixPicks, LogEntry, LogFix } from "@/lib/tracking/recordingLog";

/** A change asked on the Log's rows: fix one (a cell changed in place gives its preset), fix several together (an undo
 *  gives each row's fix), void, put back; `undo` marks Ctrl + Z's own, which is not undone again. */
export type Change =
  | { kind: "fix"; row: LogEntry; preset?: LogFix }
  | { kind: "fixes"; rows: LogEntry[]; fixes?: { id: number; fix: LogFix }[]; undo?: true }
  | { kind: "void"; ids: number[]; what: string; reason?: string; undo?: true }
  | { kind: "restore"; ids: number[]; what: string; undo?: true };

export const rowsWord = (n: number) => `${n} row${n === 1 ? "" : "s"}`;

export const fixOf = (e: LogEntry): LogFix => ({ day: e.day, shift: e.shift, stage: e.stage, machine: e.machine, fg: e.fg, part: e.part, qty: e.qty, mo: e.mo, bom: e.bom });
export const SHIFT_PICKS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
/** The lists before they come (or when they cannot be read): the row's own values only. */
export const NO_PICKS: FixPicks = { stages: [], machines: [], orders: [], lineParts: { TR: [], LV: [], MB: [] }, bomParts: {} };
export const FIELD_NAME: Record<FixField, string> = { stage: "Stage", machine: "Machine", fg: "FG", part: "Part", mo: "MO", bom: "BoM" };


/** An MO picked brings its FG and BOM (an order has one). */
export const moFill = (picks: FixPicks | null, mo: string): Partial<LogFix> => {
  const o = picks?.orders.find((x) => x.mo === mo);
  return o ? { ...(o.fg ? { fg: o.fg } : {}), ...(o.bom ? { bom: o.bom } : {}) } : {};
};
