import "server-only";
import { isoOf } from "@/lib/domain/dates";
import { LV_CHAIN, boxLineOf, lvStageOf, rowsOfLine, type LvChainStage } from "@/lib/domain/lv";
import type { BoxLine } from "@/lib/domain/lines";
import type { LvTrackerRow } from "@/lib/tracking/trackerRows";
import { engineTraceLines, engineTracker } from "./tracking";
import { normMo } from "@/lib/domain/mo";

// The trace of one LV panel order (MO) or one panel code (BoM) — the
// panels' side of /trace. A transformer's trace is a pipeline of six
// components; a panel's is its orders on the chain and the papers that
// moved them, as the engine placed them (the old daily log's rows from
// before 09-12 are no longer read, #417).

export interface LvTraceEvent {
  ts: number;
  dateISO: string;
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
  /** Σ over the members, per stage, capped at each order's quantity. */
  pipeline: { stage: LvChainStage; done: number; required: number }[];
  requiredPanels: number;
  timeline: LvTraceEvent[];
}

export async function getLvTrace(scopeIn: { mo?: string; bom?: string }, line: BoxLine): Promise<LvTraceResult> {
  const mo = normMo(scopeIn.mo);
  const bom = (scopeIn.bom ?? "").trim().toUpperCase();
  const isMo = !!mo;

  // the Plan Tracker's own rows: the line's plan (LV or MB) counted by the engine;
  // a failed run is an error on the page, never zeros (D230)
  const boxRows = (await engineTracker())?.lv ?? [];
  const tracker = rowsOfLine(boxRows, line);
  // the two box lines share the papers' item codes: a row of the other line's order is that line's trace (ADR 0026)
  const otherMos = new Set(boxRows.filter((r) => boxLineOf(r.family) !== line).map((r) => r.mo.toUpperCase()));
  const members = tracker
    .filter((r) => (isMo ? r.mo.toUpperCase() === mo : r.bom.toUpperCase() === bom))
    .sort((a, b) => (a.mo < b.mo ? -1 : 1));
  // the papers as the engine placed them on these orders, and where the rest of each part's figure comes from (audit
  // LOG-5): the ledger adds up to the plan's figures, part by part and stage by stage
  const mos = new Set([...members.map((r) => r.mo.toUpperCase()), ...(isMo && !otherMos.has(mo) ? [mo] : [])]);
  const paperRows = await engineTraceLines(mos, "LV").catch(() => []);

  const pipeline = LV_CHAIN.map((stage) => ({
    stage,
    required: members.reduce((s, r) => s + r.state.required, 0),
    done: members.reduce((s, r) => s + Math.min(lvStageOf(r.state, stage), r.state.required || Infinity), 0),
  }));

  // the papers recorded (the Log), newest first; the lines no paper made (the opening, what a later stage carries)
  // have no day and come last
  const timeline: LvTraceEvent[] = paperRows.map((r) => {
    const dateISO = r.day === null ? "" : isoOf(r.day);
    return {
      ts: dateISO ? Date.parse(dateISO) + (r.shift === "Night" ? 12 * 3_600_000 : 0) : 0, dateISO, mo: r.mo,
      stage: r.stage, part: r.part || null, qty: r.qty, partsNo: r.partsNo, pieces: r.pieces, machine: r.machine, source: r.source,
    };
  }).sort((a, b) => b.ts - a.ts);

  return {
    line,
    scope: isMo ? "mo" : "bom",
    key: isMo ? mo : bom,
    bom: members[0]?.bom ?? bom,
    exists: members.length > 0 || paperRows.length > 0,
    members,
    pipeline,
    requiredPanels: pipeline[0]?.required ?? 0,
    timeline,
  };
}
