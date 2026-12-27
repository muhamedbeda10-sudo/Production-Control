// What the Log's fix popup and its table share (#931): a change asked on the rows, a row as a fix starts from it, the
// lists before they come. The popup itself loads with its first use (components/LogChangeModal.tsx, ADR 0117).
import { SHIFT_NAMES } from "@/lib/domain/shifts";
import type { LogChange } from "@/lib/server/tracking";
import type { ExtraKind } from "@/lib/tracking/extraWork";
import type { FixField, FixPicks, LogEntry, LogFix } from "@/lib/tracking/recordingLog";

/** A row's fix, and the row as the page held it when it was asked (#1291). */
export interface SavedFix { id: number; fix: LogFix; was?: LogFix }
/** A change asked on the Log's rows: fix one (a cell changed in place gives its preset), fix several together (an undo
 *  gives each row's fix), void, put back; `saved` = the fixes as they were saved, which an
 *  undo starts from; `undo` marks Ctrl + Z's own, which is not undone again. */
export type Change =
  | { kind: "fix"; row: LogEntry; preset?: LogFix; saved?: SavedFix[] }
  | { kind: "fixes"; rows: LogEntry[]; fixes?: SavedFix[]; undo?: true; saved?: SavedFix[] }
  | { kind: "void"; ids: number[]; what: string; reason?: string; undo?: true }
  | { kind: "restore"; ids: number[]; what: string; undo?: true }
  /** What kind of work extra work rows were (#1327); each with its kind as the page held it;
   *  `to` = known already, an undo's; `saved` = the kind it took. */
  | { kind: "extra"; rows: { id: number; kind: string }[]; what: string; to?: ExtraKind; saved?: ExtraKind; undo?: true };

export const rowsWord = (n: number) => `${n} row${n === 1 ? "" : "s"}`;

export const fixOf = (e: LogEntry): LogFix => ({ day: e.day, shift: e.shift, stage: e.stage, machine: e.machine, fg: e.fg, part: e.part, qty: e.qty, mo: e.mo, bom: e.bom });
/** What undoes a fix just saved: each row back as it was, from the row as the fix left it. */
export const undoFixes = (rows: readonly LogEntry[], saved: readonly SavedFix[] | undefined): SavedFix[] => rows.map((r) => ({ id: r.id, fix: fixOf(r), was: saved?.find((s) => s.id === r.id)?.fix }));
/** A change with the fixes it was saved with, for its undo. */
export const savedAs = (c: Change, sent: LogChange): Change => (c.kind === "fix" && sent.kind === "fix" ? { ...c, saved: [{ id: sent.id, fix: sent.fix }] } : c.kind === "fixes" && sent.kind === "fixes" ? { ...c, saved: sent.fixes } : c.kind === "extra" && sent.kind === "extra" ? { ...c, saved: sent.to } : c);
export const SHIFT_PICKS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
/** The lists before they come (or when they cannot be read): the row's own values only. */
export const NO_PICKS: FixPicks = { stages: [], machines: [], orders: [], lineParts: { TR: [], LV: [], MB: [] }, bomParts: {} };
export const FIELD_NAME: Record<FixField, string> = { stage: "Stage", machine: "Machine", fg: "FG", part: "Part", mo: "MO", bom: "BoM" };


/** An MO picked brings its FG and BOM (an order has one). */
export const moFill = (picks: FixPicks | null, mo: string): Partial<LogFix> => {
  const o = picks?.orders.find((x) => x.mo === mo);
  return o ? { ...(o.fg ? { fg: o.fg } : {}), ...(o.bom ? { bom: o.bom } : {}) } : {};
};
