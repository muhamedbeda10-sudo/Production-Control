import "server-only";
import { isoOf } from "@/lib/domain/dates";
import { boxLineOf, rowsOfLine, type LvState } from "@/lib/domain/lv";
import { lvTraceCols, lvTraceProgress, type LvTraceCol } from "@/lib/domain/trackerView";
import { ledgerKindOf, ledgerOrdered, type LedgerKind } from "@/lib/domain/traceLedger";
import type { MbPart } from "@/lib/domain/meterBox";
import type { BoxLine } from "@/lib/domain/lines";
import type { LvTrackerRow } from "@/lib/tracking/trackerRows";
import { engineTraceLines, engineTracker, extraWorkOfMos } from "./tracking";
import { normMo } from "@/lib/domain/mo";

// The trace of one LV panel order (MO) or one panel code (BoM) — the
// panels' side of /trace. A transformer's trace is a pipeline of six
// components; a panel's is its orders on the chain and the papers that
// moved them, as the engine placed them (the old daily log's rows from
// before 09-12 are no longer read, #417).

export interface LvTraceEvent {
  dateISO: string;
  shift: string;
  /** A paper, a line no paper made (opening, carried from a later stage), or the order's extra work (#1156). */
  kind: LedgerKind;
  mo: string | null;
  stage: string;
  /** The part the row moved ("DM Box assy", "Skid"), null for a panel. */
  part: string | null;
  qty: number;
  /** A paper's Parts # and the pieces it wrote ("" / null on a line no paper made, #453). */
  partsNo: string;
  pieces: number | null;
  /** The machine the paper names ("" when none, #475). */
  machine: string;
  source: string;
}

export interface LvTraceResult {
  /** The box line traced: the LV panels or the meter boxes (ADR 0026). */
  line: BoxLine;
  scope: "mo" | "bom";
  key: string;
  bom: string;
  exists: boolean;
  members: LvTrackerRow[];
  /** The columns the orders have: the Plan Tracker's steps (#1156). */
  cols: LvTraceCol[];
  /** The orders as wholes (capped at each order's quantity) and each part over them (#1156). */
  progress: { whole: LvState; parts: { part: MbPart; state: LvState }[] };
  timeline: LvTraceEvent[];
}

export async function getLvTrace(scopeIn: { mo?: string; bom?: string }, line: BoxLine, day?: string | null): Promise<LvTraceResult> {
  const mo = normMo(scopeIn.mo);
  const bom = (scopeIn.bom ?? "").trim().toUpperCase();
  const isMo = !!mo;

  // the Plan Tracker's own rows: the line's plan (LV or MB) counted by the engine;
  // a failed run is an error on the page, never zeros (D230)
  const boxRows = (await engineTracker(day))?.lv ?? [];
  const tracker = rowsOfLine(boxRows, line);
  // the two box lines share the papers' item codes: a row of the other line's order is that line's trace (ADR 0026)
  const otherMos = new Set(boxRows.filter((r) => boxLineOf(r.family) !== line).map((r) => r.mo.toUpperCase()));
  const members = tracker
    .filter((r) => (isMo ? r.mo.toUpperCase() === mo : r.bom.toUpperCase() === bom))
    .sort((a, b) => (a.mo < b.mo ? -1 : 1));
  // the papers as the engine placed them on these orders, and where the rest of each part's figure comes from (audit
  // LOG-5): the ledger adds up to the plan's figures, part by part and stage by stage
  const mos = new Set([...members.map((r) => r.mo.toUpperCase()), ...(isMo && !otherMos.has(mo) ? [mo] : [])]);
  const [paperRows, extra] = await Promise.all([engineTraceLines(mos, "LV", day).catch(() => []), extraWorkOfMos(mos).catch(() => [])]);

  // the Ledger: the papers counted, then the lines no paper made, then the orders' extra work (lib/domain/traceLedger.ts)
  const timeline = ledgerOrdered<LvTraceEvent>([
    ...paperRows.map((r): LvTraceEvent => ({
      dateISO: r.day === null ? "" : isoOf(r.day), shift: r.shift, kind: ledgerKindOf(r.kind), mo: r.mo,
      stage: r.stage, part: r.part || null, qty: r.qty, partsNo: r.partsNo, pieces: r.pieces, machine: r.machine, source: r.source,
    })),
    ...extra.map((e): LvTraceEvent => ({
      dateISO: e.day, shift: e.shift, kind: "extra", mo: normMo(e.mo), stage: e.stage, part: e.part || null, qty: e.qty ?? 0,
      partsNo: "", pieces: null, machine: e.machine, source: [e.shift, `Extra work (${e.extra})`, e.note].filter(Boolean).join(" · "),
    })),
  ]);

  return {
    line,
    scope: isMo ? "mo" : "bom",
    key: isMo ? mo : bom,
    bom: members[0]?.bom ?? bom,
    exists: members.length > 0 || paperRows.length > 0 || extra.length > 0,
    members,
    cols: lvTraceCols(members),
    progress: lvTraceProgress(members),
    timeline,
  };
}
