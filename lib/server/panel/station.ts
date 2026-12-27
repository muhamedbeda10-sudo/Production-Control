import "server-only";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { componentName } from "@/lib/domain/componentName";
import { resolveLine, type ProductLine } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import { typeOf } from "@/lib/domain/orderCalls";
import { STATION_LABEL, type Station, type StationRow } from "@/lib/domain/stationList";
import type { BoardCell, BoardRow } from "@/lib/domain/orderBoard";
import { bottlenecksView } from "@/lib/server/componentFlow";
import { logError } from "@/lib/server/errorLog";
import { boardOfRun } from "@/lib/server/orderBoard";
import { lateList, ordersByStation, wordsOf } from "@/lib/server/ordersByStation";
import { engineTracker, paperDay } from "@/lib/server/tracking";
import { kindRows, type KindRow } from "@/lib/tracking/workRules";
import { RECORDED_AS, STATION_STAGE } from "@/lib/tracking/panelSays";
import { cellDays, type CellDay } from "./cellDays";

// A station and a type beside another page (ADR 0145): what waits there as Orders by station counts it, the days of work
// it is at the pace of Plans, what it made as the Daily report has it. No figure of its own.

export interface StationPart {
  part: string; waits: number; orders: number;
  /** Working days of work at the pace; null = too few papers of it there to say (R023). Undefined = its queue is not known. */ days?: number | null; /** The recorded days it was made on here, of those the pace is over. */ papers?: { on: number; of: number };
  /** The orders its units wait on, as the station's list has them. */ rows: Pick<StationRow, "mo" | "ready" | "left" | "late" | "product">[];
}
export interface StationPanel { kind: "station"; line: ProductLine; day: string; station: Station; name: string; parts: StationPart[]; late: number; orders: number; toMake: number; /** What it made of the part that waits longest. */ made: { part: string; days: CellDay[] } | null }

const isStation = (s: string): s is Station => Object.hasOwn(STATION_LABEL, s);
/** A name of a component on a list and in the facts: "Arrester" and "Arrester Bracket". */
const same = (a: string, b: string) => { const [x, y] = [a.toLowerCase(), b.toLowerCase()]; return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `); };

const daysOf = (q?: { daysToClear: number | null; paperDays: number; ofDays: number }) => (q ? { days: q.daysToClear, papers: { on: q.paperDays, of: q.ofDays } } : {});

export async function stationPanel(q: URLSearchParams, d: PageDay): Promise<StationPanel | null> {
  const line = resolveLine(q.get("line")), at = q.get("at") ?? "";
  if (!isStation(at)) return null;
  const asOf = await paperDay(d.day);
  const [feed, flow] = await Promise.all([ordersByStation(line, d.day), bottlenecksView(asOf).catch((e: unknown) => { logError("[panel] the queues failed", e); return null; })]);
  if (!feed) return null;
  const rows = feed.list.rows.filter((r) => r.station === at && r.ready > 0), count = feed.list.stations.find((s) => s.station === at), stage = RECORDED_AS[STATION_STAGE[at]];
  const queue = (flow?.rows ?? []).filter((r) => r.line === line && r.stage.toLowerCase() === stage.toLowerCase());
  const by = new Map<string, StationRow[]>();
  for (const r of rows) if (!r.toMake) by.set(r.part, [...(by.get(r.part) ?? []), r]);
  const parts = [...by].map(([part, mine]): StationPart => ({
    part, waits: mine.reduce((n, r) => n + r.ready, 0), orders: new Set(mine.map((r) => r.mo)).size, ...daysOf(queue.find((x) => same(componentName(x.component), part))),
    rows: [...mine].sort((a, b) => b.ready - a.ready).map(({ mo, ready, left, late, product }) => ({ mo, ready, left, late, product })),
  })).sort((a, b) => (b.days ?? -1) - (a.days ?? -1) || b.waits - a.waits);
  // the component that waits longest with a pace, else the one with the most units
  const top = parts.find((p) => p.days != null) ?? parts[0], made = top ? await cellDays({ line, stage, component: top.part }, addDaysISO(d.day, -13), d.day) : [];
  return { kind: "station", line, day: d.day, station: at, name: at === "Cut" ? "Cutting" : STATION_LABEL[at], parts, late: count?.late ?? 0, orders: count?.orders ?? 0, toMake: count?.toMake ?? 0, made: top && made.length ? { part: top.part, days: made.slice(-8) } : null };
}

export interface TypeOrder { mo: string; bom: string; left: number; required: number; made: number; due: string | null; daysLate: number | null; held: BoardRow["held"]; heldPart: string; /** Each component's units through its last making stage, and the stage it is held at. */ cells: Record<string, { done: number; need: number; holds: BoardCell["holds"] }> }
export interface TypePanel { kind: "type"; line: ProductLine; day: string; type: string; sum: KindRow; columns: { key: string; label: string }[]; orders: TypeOrder[] }

export async function typePanel(q: URLSearchParams, d: PageDay): Promise<TypePanel | null> {
  const [l, ...rest] = (q.get("type") ?? "").split("|"), line = resolveLine(l), type = rest.join("|");
  const [run, late] = await Promise.all([engineTracker(d.day), lateList(d.day)]);
  if (!run || !late || !type) return null;
  const { board } = boardOfRun(run, line, d.day), words = wordsOf(late.filter((o) => o.line === line));
  const rows = board.rows.filter((r) => r.required > 0 && r.held !== "closed" && typeOf(line, r.kva).toLowerCase() === type.toLowerCase());
  if (!rows.length) return null;
  const lateOf = (r: BoardRow) => words.get(r.mo.toUpperCase());
  const orders = rows.map((r): TypeOrder => ({
    mo: r.mo, bom: r.bom, left: r.left, required: r.required, made: r.made, due: r.due, daysLate: lateOf(r)?.daysLate ?? null, held: r.held, heldPart: r.heldPart,
    cells: Object.fromEntries(Object.entries(r.cells).map(([k, c]) => [k, { done: c.segments.filter((s) => s.stage !== "Delivered").at(-1)?.done ?? c.done, need: c.need, holds: c.holds }])),
  })).sort((a, b) => (b.daysLate ?? 0) - (a.daysLate ?? 0) || b.left - a.left || a.mo.localeCompare(b.mo));
  return {
    kind: "type", line, day: d.day, type: typeOf(line, rows[0].kva), orders, columns: board.columns.filter((c) => rows.some((r) => r.cells[c.key])),
    sum: kindRows(rows.map((r) => ({ kind: type, held: r.held, required: r.required, made: r.made, left: r.left, late: !!lateOf(r) })))[0],
  };
}
