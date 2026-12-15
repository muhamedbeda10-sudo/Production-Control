// Machine output (Beda 12-12, #454): what each machine made over a period, part by part, from the recorded production
// rows (the Log). Sums and filters only: a row's pieces are as the paper wrote them; voided rows are left out. The Log's
// Day summary shows one day by department; this is any period, by machine and part (one item per distinct part number).
import { filterMatch } from "@/lib/domain/filterAddress";
import { shopOf, type ProductLine, type ShopLine } from "@/lib/domain/lines";
import { partNos } from "@/lib/domain/rules/partNumbers";
import type { LogEntry } from "./recordingLog";

/** One part a machine made over the period. */
export interface MachinePart {
  stage: string;
  /** The component (Core, Tank, DM Box assy…), and the one item per distinct part number ("" when none). */
  part: string;
  partsNo: string;
  /** The FG codes the rows named. */
  fgs: string[];
  pieces: number;
  rows: number;
  /** Days with a row of it; pieces a day = pieces / days. */
  days: number;
  /** Extra work (ADR 0090): the kind of a line on no plan (Recut, Repair…); its own line, never merged with the plan's. */
  extra?: string;
}

/** One machine over the period: its parts, most pieces first. */
export interface MachineOutput {
  shop: ShopLine;
  machine: string;
  stages: string[];
  pieces: number;
  rows: number;
  days: number;
  shifts: number;
  parts: MachinePart[];
}

export interface MachineOutputFilter {
  from: string | null;
  to: string | null;
  /** A product line: its rows only (the machine stays under its shop). */
  line?: ProductLine | "";
  machine?: string;
  stage?: string;
  /** A search: a machine whose name hits keeps all its parts, else only the parts that hit (part, Parts #, stage, FG). */
  q?: string;
}

/** The machines, and the totals the screen shows over them (the days with a row of a part shown). */
export interface MachineOutputView { machines: MachineOutput[]; pieces: number; parts: number; days: number }

/** The machine a row names; a stage worked with no machine on its papers (Painting, Welding) is a machine of its own,
 *  "Painting (no machine)", so it never lumps every stage together. */
const NO_MACHINE = " (no machine)";
export const machineOf = (e: Pick<LogEntry, "machine" | "stage">): string => e.machine.trim() || `${e.stage || "No stage"}${NO_MACHINE}`;

/** A row in the period (days as YYYY-MM-DD; null ends are open). */
const inPeriod = (day: string, from: string | null, to: string | null) => (!from || day >= from) && (!to || day <= to);

/** The machines' output over a period, by shop and machine (machineOf), the named machines first. */
export function machineOutput(entries: readonly LogEntry[], f: MachineOutputFilter): MachineOutputView {
  const byMachine = new Map<string, { m: MachineOutput; days: Set<string>; shifts: Set<string>; parts: Map<string, MachinePart & { daySet: Set<string> }> }>();
  const needle = (f.q ?? "").trim().toLowerCase();
  const hit = (x: string) => x.toLowerCase().includes(needle);
  const allDays = new Set<string>();
  let pieces = 0;
  for (const e of entries) {
    if (!isOutputRow(e) || !inPeriod(e.day, f.from, f.to)) continue;
    const shop = shopOf(e.line), machine = machineOf(e);
    if ((f.line && e.line !== f.line) || !filterMatch(f.machine ?? "", machine) || !filterMatch(f.stage ?? "", e.stage)) continue;
    // Search before aggregating: a matching FG must not bring in a different FG's days and quantities.
    const numbers = partNos(e.partsNo);
    if (!numbers) continue;
    const parts = numbers.length ? numbers.map(String) : [""];
    const wholeRow = !needle || [machine, e.part, e.stage, e.fg, e.extra ?? ""].some(hit) || (needle === e.partsNo.toLowerCase());
    const kept = wholeRow ? parts : parts.filter(hit);
    if (!kept.length) continue;
    const mk = `${shop}|${machine}`;
    let g = byMachine.get(mk);
    if (!g) byMachine.set(mk, (g = { m: { shop, machine, stages: [], pieces: 0, rows: 0, days: 0, shifts: 0, parts: [] }, days: new Set(), shifts: new Set(), parts: new Map() }));
    const qty = e.qty as number;
    g.m.rows++;
    g.days.add(e.day);
    allDays.add(e.day);
    g.shifts.add(`${e.day}|${e.shift}`);
    if (e.stage && !g.m.stages.includes(e.stage)) g.m.stages.push(e.stage);
    for (const partsNo of kept) {
      const pk = `${e.stage}|${e.part.toLowerCase()}|${partsNo}|${e.extra ?? ""}`;
      let p = g.parts.get(pk);
      if (!p) g.parts.set(pk, (p = { stage: e.stage, part: e.part, partsNo, fgs: [], pieces: 0, rows: 0, days: 0, daySet: new Set(), ...(e.extra ? { extra: e.extra } : {}) }));
      p.pieces += qty;
      g.m.pieces += qty;
      pieces += qty;
      p.rows++;
      p.daySet.add(e.day);
      if (e.fg && !p.fgs.includes(e.fg)) p.fgs.push(e.fg);
    }
  }
  const machines = [...byMachine.values()].map(({ m, days, shifts, parts }) => ({
    ...m, days: days.size, shifts: shifts.size,
    parts: [...parts.values()].map(({ daySet, ...p }) => ({ ...p, days: daySet.size }))
      .sort((a, b) => b.pieces - a.pieces || a.part.localeCompare(b.part) || a.partsNo.localeCompare(b.partsNo, undefined, { numeric: true })),
  })).sort((a, b) => b.shop.localeCompare(a.shop) || Number(a.machine.endsWith(NO_MACHINE)) - Number(b.machine.endsWith(NO_MACHINE)) || b.pieces - a.pieces || a.machine.localeCompare(b.machine));
  return { machines, pieces, parts: machines.reduce((n, m) => n + m.parts.length, 0), days: allDays.size };
}

/** The rows a machine output reads: counted (not voided, a number) and dated. */
export const isOutputRow = (e: LogEntry): boolean => !e.voided && typeof e.qty === "number" && /^\d{4}-\d{2}-\d{2}$/.test(e.day);

/** The machines and stages of some rows (the filters' choices), of one line or all. */
export function machineOutputChoices(entries: readonly LogEntry[], line: ProductLine | "" = ""): { machines: string[]; stages: string[] } {
  const machines = new Set<string>(), stages = new Set<string>();
  for (const e of entries) {
    if (!isOutputRow(e) || (line && e.line !== line)) continue;
    machines.add(machineOf(e));
    if (e.stage) stages.add(e.stage);
  }
  return { machines: [...machines].sort(), stages: [...stages].sort() };
}
