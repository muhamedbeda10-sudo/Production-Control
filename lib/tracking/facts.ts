// The facts (#974, ADR 0119): one engine run (a recorded day, whole day) flattened into rows that a report, a drill or
// a SQL query reads, so every reader carries the app's numbers. No figure of its own: each value is the run's (the
// Parts window's blocks, its Log checks and where it placed each paper). Pure; the server stores them per day
// (lib/server/facts.ts) and the report sources read them back.
import { logLines, logRowsOf, orderPartsOf, type TrackOutput } from "./engine";
import { engineAllocation } from "./placedLog";
import { cellText } from "./cells";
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
export interface DayFacts { stages: StageFact[]; parts: PartFact[]; papers: PaperFact[] }

const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The facts of one run. `rd` = its report day (serial), the day whose papers are listed; `rowNos[i]` = the stored row
 *  number of the i-th Log row (the engine's Log order), when known. */
export function factsOf(out: TrackOutput, log: readonly unknown[][], rd: number, rowNos: readonly number[] = []): DayFacts {
  const orders = new Map((out.result?.orders ?? []).map((o) => [String(o.key), o]));
  const stages: StageFact[] = [], parts: PartFact[] = [];
  for (const b of orderPartsOf(out)) {
    const line = screenLineOf(b.line), o = orders.get(b.key);
    const head = { line, month: b.month, orderKey: b.key, mo: b.mo, fg: b.fgBom, status: b.status };
    for (const c of b.components) for (const st of c.stages) {
      stages.push({
        ...head, soi: b.soi, bom: b.bom, planned: b.plannedQty, orderDone: numOrNull(o?.done), achievement: numOrNull(o?.achievement),
        component: c.component, stage: st.stage, plan: st.plan, done: st.done, left: st.left, nextUnit: st.nextUnit, madeDay: st.madeDay, madeNight: st.madeNight,
      });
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
  return { stages, parts, papers };
}
