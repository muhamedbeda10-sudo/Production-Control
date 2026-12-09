import type { Cell, Grid } from "./engine";

// The Dashboard page (Beda 09-12 17:23: its own page, the sheet Dashboard's concept in the app's look, every figure a
// link): the engine's dashboard numbers (Engine.gs buildDash's raw, out.dash.raw) read into plain figures. A plan month
// picked = the plan blocks of the MOs planned in that month only (raw.byMon, D120); the report day's figures stay the day's.

export type DashLine = "TX" | "LV" | "MB";
export const DASH_LINES: readonly { key: DashLine; name: string; tracker: "TR" | "LV" }[] = [
  { key: "TX", name: "Transformers", tracker: "TR" },
  { key: "LV", name: "LV panels", tracker: "LV" },
  { key: "MB", name: "Meter boxes", tracker: "LV" },
];
export const DASH_STAGES = ["Cutting", "Bending", "Welding", "Painting", "Delivery"] as const;
// the cells of each stage in a raw.dDone row: the share and its 'units / planned' text
const STAGE_CELLS: readonly [number, number][] = [[1, 3], [4, 6], [7, 8], [9, 11], [12, 14]];

interface RawLine { none?: boolean; req?: number; dn?: number; left?: number; ach?: number; mk?: number; mkD?: number; mkN?: number; nMO?: number; open?: number; del?: number; done?: number; prog?: number }
interface RawScope { lines: RawLine[]; dDone: Grid; fixed: [number, number, Grid][] }
export interface DashRaw extends RawScope {
  rd: number | ""; wk?: number | ""; shf?: string;
  mach: string[]; logN: number; logIss: number; wSteps: number;
  pcs: Record<string, number>; pcsSh: Record<string, [number, number]>;
  mtrQ: number; mtrN: number; att: { TR: [number, number]; LV: [number, number] }; tgt: number[];
  byMon?: Record<string, RawScope>;
}

export interface DashLineView {
  key: DashLine; name: string; tracker: "TR" | "LV"; none: boolean;
  planned: number; mos: number; open: number; done: number; remaining: number; achievement: number | null;
  delayed: number; inProgress: number; finished: number;
  madeToday: number; madeDay: number; madeNight: number; target: number;
}
export interface DashStage { share: number | null; text: string }
export interface DashHeat { line: DashLine; rows: { name: string; cells: (number | null)[] }[]; stages: string[] }
export interface DashDelayed { key: DashLine; mo: string; soi: string; line: string; planned: number; done: number; left: number; due: string; daysLate: number | null; achieved: number | null; product: string; why: string; open: string }
export interface DashView {
  month: string | null;
  lines: DashLineView[];
  stages: { line: DashLine; name: string; cells: DashStage[] }[];
  heat: DashHeat[];
  delayed: DashDelayed[];
  day: { machines: number; entries: number; issues: number; pcs: Record<string, number>; pcsDay: Record<string, number>; pcsNight: Record<string, number>; weldSteps: number; supplied: number; mtrLines: number; present: number; presentTR: number; presentLV: number; absent: number };
}

const num = (c: Cell | undefined): number => (typeof c === "number" && Number.isFinite(c) ? c : 0);
const share = (c: Cell | undefined): number | null => (typeof c === "number" && Number.isFinite(c) ? c : null);
const str = (c: Cell | undefined) => (c === undefined || c === null ? "" : String(c));

/** The plan months the Dashboard can show ('Dec-2026', 'Nov-2026'), newest first. */
export function dashMonths(raw: DashRaw, sort: (labels: string[]) => string[]): string[] {
  return sort(Object.keys(raw.byMon ?? {}));
}

export function dashView(raw: DashRaw, month: string | null): DashView {
  const scope: RawScope = (month && raw.byMon?.[month]) || raw;
  const at = (r: number, c: number) => scope.fixed.find((b) => b[0] === r && b[1] === c)?.[2] ?? [];
  const lines = DASH_LINES.map(({ key, name, tracker }, i): DashLineView => {
    const L = scope.lines[i] ?? { none: true }, day = raw.lines[i] ?? {};
    const planned = L.req ?? 0;
    return {
      key, name, tracker, none: !!L.none || planned === 0,
      planned, mos: L.nMO ?? 0, open: L.open ?? 0, done: L.dn ?? 0, remaining: L.left ?? Math.max(0, planned - (L.dn ?? 0)),
      achievement: planned > 0 ? (L.ach ?? L.dn ?? 0) / planned : null,
      delayed: L.del ?? 0, inProgress: L.prog ?? 0, finished: L.done ?? 0,
      // made on the report day: of the picked month's MOs when a month is picked
      madeToday: (month ? L.mk : day.mk) ?? 0, madeDay: (month ? L.mkD : day.mkD) ?? 0, madeNight: (month ? L.mkN : day.mkN) ?? 0,
      target: num(raw.tgt[i]),
    };
  });
  const stages = scope.dDone.map((r, i) => ({
    line: DASH_LINES[i]?.key ?? "TX", name: str(r[0]),
    cells: STAGE_CELLS.map(([p, t]) => ({ share: share(r[p]), text: str(r[t]) })),
  })).filter((s) => s.name);
  const heatOf = (line: DashLine, g: Grid, from: number, stages: string[]): DashHeat => ({
    line, stages, rows: g.filter((r) => str(r[0])).map((r) => ({ name: str(r[0]), cells: stages.map((_, k) => share(r[from + k])) })),
  });
  const heat = [
    heatOf("TX", at(63, 2), 1, ["Cut", "Bend", "Weld", "Paint", "Delivery"]),
    heatOf("MB", at(63, 10), 2, ["Cut", "Bend", "Weld", "Paint"]),
    heatOf("LV", at(73, 2), 1, ["Cut", "Bend", "Weld", "Paint"]),
  ].filter((h) => h.rows.length);
  // the delayed MOs: two rows each (the MO, then why it is late + what is still open)
  const d = at(80, 2), delayed: DashDelayed[] = [];
  for (let k = 0; k + 1 < d.length; k += 2) {
    const a = d[k], b = d[k + 1];
    if (!str(a[0]) || str(a[0]) === "No delayed MOs") continue;
    const line = str(a[3]);
    delayed.push({
      key: line === "TX" ? "TX" : line === "MB" || /MB$/.test(line) ? "MB" : "LV", mo: str(a[0]), soi: str(a[1]), line: str(a[3]), planned: num(a[4]), done: num(a[5]), left: num(a[6]), due: str(a[7]),
      daysLate: typeof a[8] === "number" ? a[8] : null, achieved: share(a[9]), product: str(a[10]), why: str(b[0]), open: str(b[1]),
    });
  }
  const sh = (s: string, k: 0 | 1) => raw.pcsSh[s]?.[k] ?? 0;
  const STEPS = ["Cutting", "Bending", "Welding", "Painting"];
  return {
    month, lines, stages, heat, delayed,
    day: {
      machines: raw.mach.length, entries: raw.logN, issues: raw.logIss, pcs: raw.pcs,
      pcsDay: Object.fromEntries(STEPS.map((s) => [s, sh(s, 0)])), pcsNight: Object.fromEntries(STEPS.map((s) => [s, sh(s, 1)])),
      weldSteps: raw.wSteps, supplied: raw.mtrQ, mtrLines: raw.mtrN,
      present: raw.att.TR[0] + raw.att.LV[0], presentTR: raw.att.TR[0], presentLV: raw.att.LV[0], absent: raw.att.TR[1] + raw.att.LV[1],
    },
  };
}
