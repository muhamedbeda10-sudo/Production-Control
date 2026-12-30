// The facts (#974, ADR 0119): one engine run (a recorded day, whole day) flattened into rows that a report, a drill or
// a SQL query reads, so every reader carries the app's numbers. No figure of its own: each value is the run's (the
// Parts window's blocks, its Log checks and where it placed each paper). Pure; the server stores them per day
// (lib/server/facts.ts) and the report sources read them back.
import { logLines, logRowsOf, orderPartsOf, reportStageOf, type TrackOutput } from "./engine";
import { engineAllocation } from "./placedLog";
import { cellText } from "./cells";
import { DAY_STEPS, dashView } from "./dashboard";
import { partsNamesOf } from "./partsMap";
import type { DashLine } from "./engine/types";
import type { DeptPiece, NoOrderUnits } from "./engine";
import { serialOf } from "@/lib/domain/dates";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";

/** An MO x component x stage of the day: whole units to date and what the day added. Stage '' = the component is done
 *  at every stage (one row). */
export interface StageFact {
  line: ProductLine | null; month: string; orderKey: string; mo: string; soi: string; fg: string; bom: string; status: string; planned: number;
  /** The MO's own figures as the engine gives them: whole units done and achievement (null when it has none). */
  orderDone: number | null; achievement: number | null;
  component: string; stage: string; plan: number; done: number; left: number; nextUnit: number | null;
  madeDay: number; madeNight: number;
}
/** A Parts # (or a part by name) of an MO's component at a stage: its pieces to date. */
export interface PartFact {
  line: ProductLine | null; month: string; orderKey: string; mo: string; fg: string; status: string; component: string; stage: string;
  partsNo: number | null; part: string; key: boolean; perUnit: number; needed: number; done: number; left: number;
  /** Pieces short for the next whole unit (null when it holds nothing back), whether it is missing, the pieces that made no unit yet. */
  next: number | null; missing: boolean; loose: number;
}
/** A Log row of the day on one MO it was placed on (or on none: mo ''). `units` = the units the row gave the MO by
 *  itself; `unitsWith` = the units it made together with its other part rows (each of them lists them: never add). */
export interface PaperFact {
  logRow: number; rowNo: number | null; shift: string; stage: string; paperStage: string; machine: string; line: string;
  moWritten: string; fg: string; bom: string; partsNo: string; part: string; qty: number | null; pieces: number;
  check: string; counted: boolean; mo: string; units: number | null; unitsWith: number | null; placed: string; note: string;
}
type PartsMapRows = Parameters<typeof partsNamesOf>[0];

export interface DayFacts { stages: StageFact[]; parts: PartFact[]; papers: PaperFact[]; whole: ShiftFacts }

/** The shift a fact of the report day counts: '' = Day + Night, else the shift's word (as the papers write it). */
export type FactShiftWord = "" | "Day" | "Night";
/** The facts' shift word of a screen's shift (full = Day + Night = ''). */
export const FACT_SHIFT = { full: "", day: "Day", night: "Night" } as const satisfies Record<string, FactShiftWord>;
/** The report day's headline of a shift (the Dashboard's day block): machines and Log rows, the engine's flags, the MTR
 *  of the day (no shift: the whole day in each), the workers. */
export interface ShiftSummaryFact {
  machines: number; entries: number; issues: number; weldSteps: number; supplied: number; mtrLines: number;
  present: number; presentTR: number; presentLV: number; absent: number;
}
/** A day step's pieces: the shift's own, and the day's by shift (the Day vs Night split, the same in each shift). */
export interface ShiftStageFact { stage: string; pieces: number; dayPieces: number; nightPieces: number }
/** A Daily Report department cell of the shift (the engine's DeptCell); `shown` split by its kind; `figTitle` = its
 *  records' title when records are behind it. */
export interface DeptFact {
  group: DashLine; dept: string; stage: string; component: string; label: string; units: number | null; pieces: number;
  shownNum: number | null; shownText: string | null; counted: number | null; target: number | null; achieved: number | null; fig: string; figTitle: string | null;
  /** Units counted that moved no MO's stage, per shift (over an MO's plan, #1141). */
  overDay: number; overNight: number;
  /** Of the cell's units, those of models with no order on the plans yet, per BoM and shift (ADR 0139). */
  noOrder: NoOrderUnits[];
  /** Its pieces that made no whole unit by MO (else BoM) and part (Beda 21-12). */
  loose: DeptPiece[];
}
/** A Machine Logs row of the shift (the engine's MachineCell) with its Parts # named off the parts maps. */
export interface MachineFact {
  stage: string; machine: string; line: string; fgBom: string; mo: string; part: string; parts: string; dayPcs: number; nightPcs: number;
  key: string; figTitle: string | null; partNames: string | null;
}
/** A Log row behind a department cell or a Machine Logs row of the shift (the engine's SourceRecord). */
export interface RecordFact {
  kind: string; fig: string; title: string; logRow: number; recShift: string; stage: string; machine: string; mo: string; kva: string; fgBom: string;
  partsNo: string; part: string; parts: string; qty: number | null; pieces: number; counted: string;
}
/** A department's attendance of the shift. */
export interface AttendanceFact { area: string; dept: string; total: number; present: number; absent: number; vacation: number; rental: number; overtime: number; leadman: number }
export interface ShiftFacts {
  shift: FactShiftWord; summary: ShiftSummaryFact; stages: ShiftStageFact[]; depts: DeptFact[]; machines: MachineFact[]; records: RecordFact[]; attendance: AttendanceFact[];
}

const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The facts of one run. `rd` = its report day (serial), the day whose papers are listed; `rowNos[i]` = the stored row
 *  number of the i-th Log row (the engine's Log order), when known. */
export function factsOf(out: TrackOutput, log: readonly unknown[][], rd: number, rowNos: readonly number[] = [], pmap: PartsMapRows = []): DayFacts {
  const orders = new Map((out.result?.orders ?? []).map((o) => [String(o.key), o]));
  const stages: StageFact[] = [], parts: PartFact[] = [];
  for (const b of orderPartsOf(out)) {
    const line = screenLineOf(b.line), o = orders.get(b.key);
    const head = { line, month: b.month, orderKey: b.key, mo: b.mo, fg: b.fgBom, status: b.status };
    for (const c of b.components) for (const st of c.stages) {
      const row = { ...head, soi: b.soi, bom: b.bom, planned: b.plannedQty, orderDone: numOrNull(o?.done), achievement: numOrNull(o?.achievement), component: c.component };
      // a component done at every stage: its one '' row, and a row of each stage the day added units at, so every
      // per-stage reading sums to the Daily Report's cell (#1141)
      const at = st.stage === "" ? st.madeAt ?? [] : [];
      stages.push({ ...row, stage: st.stage, plan: st.plan, done: st.done, left: st.left, nextUnit: st.nextUnit, madeDay: at.length ? 0 : st.madeDay, madeNight: at.length ? 0 : st.madeNight });
      for (const m of at) if (m.madeDay || m.madeNight) stages.push({ ...row, stage: m.stage, plan: st.plan, done: st.plan, left: 0, nextUnit: null, madeDay: m.madeDay, madeNight: m.madeNight });
      for (const x of st.parts) parts.push({
        ...head, component: c.component, stage: st.stage, partsNo: x.no, part: x.name, key: x.key, perUnit: x.perUnit, needed: x.needed, done: x.done, left: x.left,
        next: x.next, missing: x.missing, loose: x.loose,
      });
    }
  }
  const lines = logLines(log as Parameters<typeof logLines>[0]), read = logRowsOf(out), checks = out.result?.logChecks ?? [];
  const placed = new Map<number, ReturnType<typeof engineAllocation>["rows"]>();
  for (const p of engineAllocation(out).rows) { const got = placed.get(p.i); if (got) got.push(p); else placed.set(p.i, [p]); }
  const papers: PaperFact[] = [];
  lines.forEach((r, i) => {
    if (typeof r.date !== "number" || Math.floor(r.date) !== rd || (r.qty === "" && !cellText(r.stage))) return; // a voided row reads blank
    const ck = checks[i];
    const base = {
      logRow: i, rowNo: rowNos[i] ?? null, shift: cellText(r.shift), stage: read[i]?.stage || cellText(r.stage), paperStage: cellText(r.stage), machine: cellText(r.machine),
      line: screenLineOf(ck?.line) ?? "", moWritten: cellText(r.mo), fg: cellText(r.fg), bom: cellText(r.bom), partsNo: cellText(r.partsNo), part: cellText(r.part),
      qty: numOrNull(r.qty), pieces: read[i]?.pieces ?? 0, check: ck?.check ?? "", counted: (ck?.check ?? "").startsWith("✓"), placed: ck?.placed ?? "",
    };
    const on = placed.get(i) ?? [];
    if (!on.length) { papers.push({ ...base, mo: "", units: null, unitsWith: null, note: "" }); return; }
    for (const p of on) papers.push({ ...base, mo: p.mo, units: p.shared ? null : p.qty, unitsWith: p.shared ? p.qty || null : null, note: p.note });
  });
  return { stages, parts, papers, whole: shiftFactsOf(out, "", pmap) };
}


/** An MO's stage rows as the Daily Report counts them: where its line's bending is read off its cutting (USS on the days before 29-12, ADR 0104, 0151),
 *  its Bending row carries what its Cutting added on the day, so the rows a Bending figure opens sum to it (#1243).
 *  `labelOf` = the order's plan line, `day` = the day read (YYYY-MM-DD). TR keeps its rows: its one Cutting / Bending department opens its Cutting. */
export function reportBending<T extends Pick<StageFact, "orderKey" | "component" | "stage" | "madeDay" | "madeNight"> & { line: string | null }>(stages: readonly T[], labelOf: (orderKey: string) => string, day: string): T[] {
  const reads = (st: T) => st.line !== "TR" && reportStageOf(labelOf(st.orderKey), "Bending", serialOf(day) ?? "") === "Cutting";
  const key = (st: T) => JSON.stringify([st.orderKey, st.component]);
  const cut = new Map(stages.filter((st) => st.stage === "Cutting" && reads(st)).map((st) => [key(st), st]));
  const own = new Set(stages.filter((st) => st.stage === "Bending").map(key));
  return stages.flatMap((st) => {
    if (!reads(st)) return [st];
    const c = cut.get(key(st));
    if (st.stage === "Bending") return [{ ...st, madeDay: c?.madeDay ?? 0, madeNight: c?.madeNight ?? 0 }];
    return st === c && !own.has(key(st)) && (st.madeDay || st.madeNight) ? [st, { ...st, stage: "Bending" }] : [st];
  });
}

/** An order's design: its BoM, else its FG (the LV and MB plans name no BoM). */
export const designOf = (o: { bom: string | null; fg: string }): string => (o.bom || o.fg).trim();

/** A design's units at a component's stage, over every MO of it (#1250: the report reads its figures by BoM, not by MO).
 *  An MO done at every stage has one row for them all (stage ''): it counts at each stage it holds no row of. */
export function designStages(stages: readonly Pick<StageFact, "orderKey" | "bom" | "fg" | "component" | "stage" | "plan" | "done" | "left">[]) {
  const orders = new Map<string, Map<string, Map<string, (typeof stages)[number]>>>();
  const keyOf = (st: { bom: string | null; fg: string; component: string }) => `${designOf(st).toLowerCase()}\u0000${st.component}`;
  for (const st of stages) {
    const mos = orders.get(keyOf(st)) ?? new Map<string, Map<string, (typeof stages)[number]>>();
    orders.set(keyOf(st), mos.set(st.orderKey, (mos.get(st.orderKey) ?? new Map()).set(st.stage, st)));
  }
  return (st: { bom: string | null; fg: string; component: string; stage: string }) => {
    const sum = { plan: 0, done: 0, left: 0 };
    for (const own of orders.get(keyOf(st))?.values() ?? []) {
      const at = own.get(st.stage) ?? own.get("");
      if (at) { sum.plan += at.plan; sum.done += at.done; sum.left += at.left; }
    }
    return sum;
  };
}

/** The facts of a run of one shift (#1104): what the report day's shift figures read (the Daily Report, Machine Logs,
 *  their records, the attendance, the day block). `out` = the run of that shift ('' = the whole day's); `pmap` = the
 *  parts maps the Parts # are named off. */
export function shiftFactsOf(out: TrackOutput, shift: FactShiftWord, pmap: PartsMapRows = []): ShiftFacts {
  const r = out.result, d = dashView(out, null).day; // the day block: no plan month in it
  const prod = r.production, title = new Map(prod.records.map((x) => [x.fig, x.title]));
  const named = partsNamesOf(pmap);
  return {
    shift,
    summary: {
      machines: d.machines, entries: d.entries, issues: d.issues, weldSteps: d.weldSteps, supplied: d.supplied, mtrLines: d.mtrLines,
      present: d.present, presentTR: d.presentTR, presentLV: d.presentLV, absent: d.absent,
    },
    stages: DAY_STEPS.map(([stage]) => ({ stage, pieces: d.pcs[stage] ?? 0, dayPieces: d.pcsDay[stage] ?? 0, nightPieces: d.pcsNight[stage] ?? 0 })),
    depts: prod.depts.map((d) => ({
      group: d.group, dept: d.dept, stage: d.stage, component: d.component, label: d.label, units: d.units, pieces: d.pieces,
      shownNum: typeof d.shown === "number" ? d.shown : null, shownText: typeof d.shown === "string" ? d.shown : null,
      counted: d.counted, target: d.target, achieved: d.achieved, fig: d.fig, figTitle: (d.fig && title.get(d.fig)) || null, overDay: d.overDay ?? 0, overNight: d.overNight ?? 0, noOrder: d.noOrder ?? [], loose: d.loose ?? [],
    })),
    machines: prod.machines.map((m) => {
      // the Parts # by their names off the parts maps, as the Log names them (#1061)
      const fgBom = String(m.fgBom ?? ""), [fg, bom] = fgBom.includes("·") ? fgBom.split("·").map((x) => x.trim()) : [fgBom, fgBom.replace(/^[A-Z]+-/, "")];
      const nos = String(m.parts ?? "").trim(), whole = !nos || /^whole$/i.test(nos);
      return {
        stage: m.stage, machine: m.machine, line: m.line, fgBom: m.fgBom, mo: m.mo, part: m.part, parts: m.parts, dayPcs: m.day, nightPcs: m.night, key: m.key,
        figTitle: title.get(m.key) ?? null, partNames: whole ? null : named({ bom, fg, part: String(m.part), partsNo: nos, stage: m.stage }) || nos,
      };
    }),
    records: prod.records.map((x) => ({
      kind: x.kind, fig: x.fig, title: x.title, logRow: x.logRow, recShift: x.shift, stage: x.stage, machine: x.machine, mo: x.mo, kva: x.kva, fgBom: x.fgBom,
      partsNo: x.partsNo, part: x.part, parts: x.parts, qty: x.qty, pieces: x.pieces, counted: x.counted,
    })),
    attendance: r.attendance.flatMap((x) => x.depts.map((d) => ({
      area: x.area, dept: String(d.dept), total: d.total, present: d.present, absent: d.absent, vacation: d.vacation, rental: d.rental, overtime: d.overtime, leadman: d.leadman,
    }))),
  };
}
