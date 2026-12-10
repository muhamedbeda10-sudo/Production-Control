import "server-only";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { LV_CHAIN, LV_ITEM, boxLineOf, lvStageOf, rowsOfLine, type LvChainStage } from "@/lib/domain/lv";
import type { BoxLine } from "@/lib/domain/lines";
import { lvItemLabel } from "@/lib/domain/meterBox";
import { ledgerItemWhere } from "./line";
import type { LvTrackerRow } from "@/lib/tracking/trackerRows";
import { engineTraceLines, engineTracker } from "./tracking";
import { isoOf } from "@/lib/tracking/days";

// The trace of one LV panel order (MO) or one panel code (BoM) — the
// panels' side of /trace. A transformer's trace is a pipeline of six
// components; a panel's is its orders on the chain, the ledger rows that
// moved them, and who recorded what.

export interface LvTraceEvent {
  ts: number;
  dateISO: string;
  kind: "output" | "correction";
  mo: string | null;
  stage: string;
  /** The part the row moved ("DM Box assy", "Skid"), "Whole box" / "Whole panel" for a
   *  box made part by part recorded whole, null for a panel. */
  part: string | null;
  qty: number;
  by: string | null;
  source: string;
  note: string | null;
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
  contributors: { name: string; qty: number }[];
  ledgerCount: number;
}

export async function getLvTrace(scopeIn: { mo?: string; bom?: string }, line: BoxLine = "LV"): Promise<LvTraceResult> {
  const mo = (scopeIn.mo ?? "").trim().toUpperCase();
  const bom = (scopeIn.bom ?? "").trim().toUpperCase();
  const isMo = !!mo;

  const [boxRows, ledger] = await Promise.all([
    // the Plan Tracker's own rows: the line's plan (LV or MB) counted by the engine (09-12); the old registry only before it
    // a failed run is an error on the page, never the emptied old registry shown as zeros (D230)
    engineTracker().then((t) => t?.lv ?? []),
    prisma.handoverEntry.findMany({
      where: { ...(isMo ? { mo } : { bom }), ...ledgerItemWhere(line) },
      orderBy: [{ date: "desc" }, { id: "desc" }],
    }),
  ]);
  const tracker = rowsOfLine(boxRows, line);
  // the two box lines share the ledger's item codes: a row of the other line's order is that line's trace (ADR 0026)
  const otherMos = new Set(boxRows.filter((r) => boxLineOf(r.family) !== line).map((r) => r.mo.toUpperCase()));
  const ofLine = (m: string | null | undefined) => !m || !otherMos.has(m.toUpperCase());
  const handover = ledger.filter((h) => ofLine(h.mo));
  const members = tracker
    .filter((r) => (isMo ? r.mo.toUpperCase() === mo : r.bom.toUpperCase() === bom))
    .sort((a, b) => (a.mo < b.mo ? -1 : 1));
  const resolvedBom = members[0]?.bom ?? handover[0]?.bom ?? bom;
  // the papers as the engine placed them on these orders, and where the rest of each part's figure comes from (audit
  // LOG-5): the ledger adds up to the plan's figures, part by part and stage by stage
  const paperRows = await engineTraceLines(new Set([...members.map((r) => r.mo.toUpperCase()), ...(isMo && ofLine(mo) ? [mo] : [])]), "LV").catch(() => []);

  const pipeline = LV_CHAIN.map((stage) => ({
    stage,
    required: members.reduce((s, r) => s + r.state.required, 0),
    done: members.reduce((s, r) => s + Math.min(lvStageOf(r.state, stage), r.state.required || Infinity), 0),
  }));

  const kindOf = new Map(members.map((m) => [m.mo, m.mbKind]));
  // the press a punching row implied before the press was its own step
  // (source "split") is no record of its own — as on the transformers' trace
  const recorded = handover.filter((h) => h.source !== "split");
  // the papers recorded (the Log), newest first, before the old daily log's rows; the lines no paper made (the opening,
  // what a later stage carries) after them
  const papers: LvTraceEvent[] = paperRows.map((r) => {
    const dateISO = r.day === null ? "" : isoOf(r.day);
    return {
      ts: dateISO ? Date.parse(dateISO) + (r.shift === "Night" ? 12 * 3_600_000 : 0) : 0, dateISO, kind: "output" as const, mo: r.mo,
      stage: r.stage, part: r.part || null, qty: r.qty, by: null, source: r.source, note: null,
    };
  }).sort((a, b) => b.ts - a.ts);
  const timeline: LvTraceEvent[] = [...papers, ...recorded.map((h): LvTraceEvent => ({
    ts: h.date.getTime(),
    dateISO: toISODate(h.date),
    kind: h.qty < 0 ? "correction" : "output",
    mo: h.mo ?? null,
    stage: h.dept,
    part: (() => {
      const kind = h.mo ? kindOf.get(h.mo) ?? null : null;
      return kind || h.item !== LV_ITEM ? lvItemLabel(h.item, kind) : null;
    })(),
    qty: h.qty,
    by: h.createdBy,
    source: h.source,
    note: h.note,
  }))];

  const byPerson = new Map<string, number>();
  for (const h of recorded) {
    if (h.qty <= 0 || !h.createdBy) continue;
    byPerson.set(h.createdBy, (byPerson.get(h.createdBy) ?? 0) + h.qty);
  }

  return {
    line,
    scope: isMo ? "mo" : "bom",
    key: isMo ? mo : bom,
    bom: resolvedBom,
    exists: members.length > 0 || handover.length > 0 || paperRows.length > 0,
    members,
    pipeline,
    requiredPanels: pipeline[0]?.required ?? 0,
    timeline,
    contributors: [...byPerson.entries()].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty),
    ledgerCount: paperRows.length + recorded.length,
  };
}
