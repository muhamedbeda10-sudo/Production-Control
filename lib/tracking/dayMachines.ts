// The day's machines as Today lists them (#1326): what each made by day and by night against its usual day (R017), its
// state, what it made most of and what of it stands outside the orders. A station that writes no machine (welding,
// blasting, painting) is a row of its own, by line. No engine figure. Pure.
import { componentName } from "@/lib/domain/componentName";
import type { ProductLine } from "@/lib/domain/lines";
import { STOOD } from "./workRules";
import { inSheets, machineName, machineRowsOf, type MachineRow } from "./machineDays";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import type { LogEntry } from "./recordingLog";
import { OUTSIDE_LABEL, outsideOf } from "./rowPlaces";

/** Why a machine is looked at, the most telling first; `over` = pieces beyond the orders. */
export const MACHINE_STATES = ["little", "much", "stood", "over", "usual", "few", "none"] as const;
export type MachineState = (typeof MACHINE_STATES)[number];

export interface Amount { what: string; n: number }
export interface DayMachine extends Omit<MachineRow, "other" | "stopped"> {
  /** What its rows are found by: the machine's name, or the stage with its line. */
  key: string; station: { stage: string; line: ProductLine } | null;
  day: number | null; night: number | null; pieces: number | null;
  /** The day against its usual day: 0.5 = half more, -0.5 = half less. */
  diff: number | null; state: MachineState;
  most: Amount[];
  /** Beyond the orders by part, and the work on no plan ("188 brackets, repair"; sheets say so). */
  beyond: Amount[]; other: (Amount & { sheets: boolean; kind: string })[];
  /** Hours stopped over the last seven days. */
  stood: number;
}
type Row = Pick<LogEntry, "id" | "day" | "shift" | "stage" | "line" | "machine" | "qty" | "partsNo" | "voided" | "extra" | "part" | "note">;

const stationName = (stage: string, line: ProductLine) => `${stage} ${line}`;
/** The machine a row stands under, or the station that wrote no machine; null when neither is written. */
export const rowMachine = (r: Pick<Row, "machine" | "stage" | "line">): string | null => machineName(r.machine) || (r.stage ? stationName(r.stage, r.line) : null);

const totals = (xs: readonly Amount[]): Amount[] => {
  const by = new Map<string, number>();
  for (const x of xs) by.set(x.what, (by.get(x.what) ?? 0) + x.n);
  return [...by].filter(([, n]) => n > 0).map(([what, n]) => ({ what, n })).sort((a, b) => b.n - a.n || a.what.localeCompare(b.what));
};

/** `rows` = every recorded row; `today` = the day's own rows with where their pieces went; `days` = the days shown, the
 *  day asked last; `stops` = the hours stopped by day. */
export function dayMachines(rows: readonly Row[], today: readonly (Row & Pick<LogEntry, "went">)[], days: readonly string[], centre: (machine: string) => string, stops: readonly { day: string; machine: string; hours: number }[]): DayMachine[] {
  const day = days.at(-1) ?? "", from = days.at(-STOOD.days) ?? days[0] ?? "", stations = new Map<string, NonNullable<DayMachine["station"]>>();
  const named = rows.map((r) => {
    if (machineName(r.machine) || !r.stage || r.voided) return r;
    const machine = stationName(r.stage, r.line);
    stations.set(machine.toLowerCase(), { stage: r.stage, line: r.line });
    return { ...r, machine };
  });
  const recent = stops.filter((s) => s.day >= from && s.day <= day), mine = new Map<string, (Row & Pick<LogEntry, "went">)[]>();
  for (const r of today) { const m = !r.voided && r.day === day ? rowMachine(r)?.toLowerCase() : null; if (m) mine.set(m, [...(mine.get(m) ?? []), r]); }
  return machineRowsOf(named, days, centre, recent).map(({ other: _, stopped, ...m }): DayMachine => {
    const own = mine.get(m.machine.toLowerCase()) ?? [], plan = own.filter((r) => r.extra === undefined), extra = own.filter((r) => r.extra !== undefined);
    const made = (r: Row) => recordedPieces(r) ?? r.qty ?? 0, of = (shift: string) => { const some = plan.filter((r) => r.shift === shift); return some.length ? some.reduce((n, r) => n + made(r), 0) : null; };
    const today = m.days.at(-1), pieces = today?.pieces ?? null, beyond = totals(plan.map((r) => ({ what: componentName(r.part) || "Not named", n: r.went?.outside ?? 0 })));
    return {
      ...m, key: m.machine, station: stations.get(m.machine.toLowerCase()) ?? null, day: of("Day"), night: of("Night"), pieces, diff: pieces !== null && m.usual ? pieces / m.usual - 1 : null,
      most: totals(plan.map((r) => ({ what: componentName(r.part) || "Not named", n: made(r) }))), beyond, stood: stopped,
      other: extra.map((r) => ({ what: componentName(r.part) || "Not named", n: r.qty ?? 0, sheets: inSheets(r), kind: OUTSIDE_LABEL[outsideOf(r) ?? "other"] })),
      state: today?.far === "under" ? "little" : today?.far === "over" ? "much" : stopped >= STOOD.hours ? "stood" : beyond.length ? "over" : pieces === null ? "none" : m.usual === null ? "few" : "usual",
    };
  }).sort((a, b) => Number(a.state === "none") - Number(b.state === "none") || Number(!!a.station) - Number(!!b.station) || MACHINE_STATES.indexOf(a.state) - MACHINE_STATES.indexOf(b.state) || (b.pieces ?? 0) - (a.pieces ?? 0) || a.machine.localeCompare(b.machine, "en", { numeric: true }));
}

const some = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
/** What the machines come to: "2 machines made little, 2 stood long". The stations that write no machine are left out. */
export function machinesTitle(all: readonly DayMachine[]): string {
  const rows = all.filter((r) => !r.station);
  const n = (s: MachineState) => rows.filter((r) => r.state === s).length, worked = rows.filter((r) => r.pieces !== null).length;
  if (!worked) return "No paper of the day names a machine";
  const [little, much, stood, over] = [n("little"), n("much"), n("stood"), n("over")];
  const first = little || much || stood || over, says = [...some(little, "made little", "made little"), ...some(much, "made much", "made much"), ...some(stood, "stood long", "stood long"), ...some(over, "went over the orders", "went over the orders")];
  return says.length ? says.join(", ").replace(/^(\d+)/, `$1 ${first === 1 ? "machine" : "machines"}`) : "Every machine made its usual day";
}
