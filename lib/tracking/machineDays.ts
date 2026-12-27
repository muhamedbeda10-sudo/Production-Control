// Each machine's last days against its own usual day (R017, docs/system.md): pieces of the plans' parts as the papers
// write them, other work beside them, and the hours it stood. No engine figure. Pure.
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import type { LogEntry } from "./recordingLog";

/** Its usual day = the median of its last worked days before the day; far = under half of it or over double. */
export const USUAL = { days: 10, least: 5, under: 0.5, over: 2, shown: 7 } as const;

export type Far = "under" | "over" | null;
export interface MachineDay { day: string; pieces: number | null; far: Far }
export interface MachineRow {
  machine: string; centre: string; usual: number | null;
  /** The last days shown, the day itself last; null = no paper that day. */
  days: MachineDay[];
  /** Work on no plan on the day, as its papers wrote it. */
  other: { pieces: number; sheets: number };
  /** Hours stopped over the days shown. */
  stopped: number;
}
type Row = Pick<LogEntry, "day" | "machine" | "qty" | "partsNo" | "voided" | "extra" | "part" | "note">;

/** The machine a paper names, without what stands in brackets behind it ("Punch 4 (SMB doors)" is Punch 4). */
export const machineName = (name: string) => name.replace(/\s*\(.*\)\s*$/, "").trim().replace(/\s+/g, " ");
const keyOf = (name: string) => machineName(name).toLowerCase();
/** An extra row counted in sheets says so in its item or note. */
export const inSheets = (r: Pick<LogEntry, "part" | "note">) => /\bsheets?\b/i.test(`${r.part} ${r.note}`);

export function medianOf(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export const farOf = (pieces: number | null, usual: number | null): Far =>
  (pieces === null || usual === null || usual <= 0 ? null : pieces < usual * USUAL.under ? "under" : pieces > usual * USUAL.over ? "over" : null);

/** `days` = the days shown, oldest first, the day asked last. `centre` names a machine's work centre by its name. */
export function machineRowsOf(rows: readonly Row[], days: readonly string[], centre: (machine: string) => string, stops: readonly { machine: string; hours: number }[]): MachineRow[] {
  const day = days.at(-1) ?? "", name = new Map<string, string>(), made = new Map<string, Map<string, number>>(), other = new Map<string, MachineRow["other"]>(), stood = new Map<string, number>();
  const seen = (machine: string) => { const k = keyOf(machine); if (!name.has(k)) name.set(k, machineName(machine)); return k; };
  for (const r of rows) {
    if (r.voided || !machineName(r.machine) || r.day > day) continue;
    const k = seen(r.machine);
    if (r.extra !== undefined) {
      if (r.day !== day) continue;
      const o = other.get(k) ?? { pieces: 0, sheets: 0 };
      o[inSheets(r) ? "sheets" : "pieces"] += r.qty ?? 0;
      other.set(k, o);
      continue;
    }
    const by = made.get(k) ?? new Map<string, number>();
    by.set(r.day, (by.get(r.day) ?? 0) + (recordedPieces(r) ?? r.qty ?? 0));
    made.set(k, by);
  }
  for (const s of stops) if (machineName(s.machine)) { const k = seen(s.machine); stood.set(k, (stood.get(k) ?? 0) + s.hours); }
  return [...name].map(([k, machine]): MachineRow => {
    const by = made.get(k) ?? new Map<string, number>();
    const before = [...by].filter(([d]) => d < day).sort((a, b) => b[0].localeCompare(a[0])).slice(0, USUAL.days).map(([, n]) => n);
    const usual = before.length >= USUAL.least ? medianOf(before) : null;
    return { machine, centre: centre(machine), usual, days: days.map((d) => { const pieces = by.get(d) ?? null; return { day: d, pieces, far: farOf(pieces, usual) }; }), other: other.get(k) ?? { pieces: 0, sheets: 0 }, stopped: stood.get(k) ?? 0 };
  }).filter((m) => m.days.some((d) => d.pieces !== null) || m.other.pieces + m.other.sheets > 0 || m.stopped > 0)
    // what is far from its usual on the day first, then the busiest
    .sort((a, b) => Number(!!b.days.at(-1)?.far) - Number(!!a.days.at(-1)?.far) || (b.usual ?? 0) - (a.usual ?? 0) || a.machine.localeCompare(b.machine));
}
