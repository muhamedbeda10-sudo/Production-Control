import "server-only";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { componentName } from "@/lib/domain/componentName";
import { figureTitle, sameFigure } from "@/lib/domain/figureTitle";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import { prisma } from "@/lib/db";
import { factRowNos, shiftFacts } from "@/lib/server/facts";
import { photosFeed, recordsFeed } from "@/lib/server/recordsPage";
import type { RecordingPapers } from "@/lib/server/tracking";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { rowsNamed, type RowWords } from "@/lib/tracking/rowFilter";
import { cellDays, lineOfGroup, type CellDay } from "./cellDays";

// The recorded rows behind a figure, beside the page it was pressed on (ADR 0145): a cell of the Daily report with its
// target and its days, a machine's line, or the rows a link of Records names. The figure itself is the page's own.

export interface FigureRow { id: number; day: string; shift: string; stage: string; machine: string; part: string; partsNo: string; partsName: string; pieces: number; mo: string; bom: string; recording: number | null; place: LogEntry["place"]; line: ProductLine; extra: boolean }
export type Sum = [name: string, pieces: number];
export interface FigurePanel {
  kind: "figure" | "rows"; day: string; to: string; line: ProductLine | null; stage: string; component: string;
  /** The report's own figure: its units, the pieces short of a unit, its target. Null = the rows alone. */
  value: { n: number; unit: "units" | "pieces"; loose: number; target: number | null } | null;
  shift: "" | "Day" | "Night"; byShift: { Day: number; Night: number }; /** The same two in the figure's own unit. */ days: CellDay[];
  /** What all its rows add up to, each list the most first. */ sums: { rows: number; pieces: number; orders: Sum[]; /** What each of those orders makes, and its line: they may be of several. */ named: Record<string, { bom: string; line: ProductLine }>; parts: Sum[]; machines: Sum[] };
  /** The rows, the first ones of a long list. */ rows: FigureRow[]; photos: Record<number, RecordingPapers>;
}

const rowOf = (e: LogEntry): FigureRow => ({ id: e.id, day: e.day, shift: e.shift, stage: e.stage, machine: e.machine, part: componentName(e.part), partsNo: e.partsNo, partsName: e.partsName ?? "", pieces: (e.extra !== undefined ? e.qty : recordedPieces(e) ?? e.qty) ?? 0, mo: e.placedMo || e.mo, bom: e.bom || e.fg, recording: e.recording, place: e.place, line: e.line, extra: e.extra !== undefined });
const piecesOf = (rows: readonly FigureRow[], shift: string) => rows.reduce((n, r) => n + (r.shift.toLowerCase() === shift ? r.pieces : 0), 0);
const sumBy = (rows: readonly FigureRow[], of: (r: FigureRow) => string): Sum[] => { const by = new Map<string, number>(); for (const r of rows) by.set(of(r), (by.get(of(r)) ?? 0) + r.pieces); return [...by].sort((a, b) => b[1] - a[1]); };
/** The most rows a panel is sent; what they add up to is of all of them. */
const MOST = 400;
const listed = (rows: readonly FigureRow[]): Pick<FigurePanel, "rows" | "sums"> => ({ rows: rows.slice(0, MOST), sums: { rows: rows.length, pieces: rows.reduce((n, r) => n + r.pieces, 0), orders: sumBy(rows, (r) => r.mo), named: Object.fromEntries(rows.filter((r) => r.mo).map((r) => [r.mo, { bom: r.bom, line: r.line }])), parts: sumBy(rows, (r) => r.part), machines: sumBy(rows, (r) => r.machine) } });
const only = <T>(xs: readonly T[]): T | null => { const s = new Set(xs); return s.size === 1 ? xs[0] : null; };
const photosOf = async (rows: readonly FigureRow[]) => (await photosFeed(rows.map((r) => r.recording).filter((x, i, a) => a.indexOf(x) === i).slice(0, 6))).photos;

/** A figure of the Daily report or of a machine's line, by the title the report gives it. */
export async function figurePanel(q: URLSearchParams, d: PageDay, photos: boolean): Promise<FigurePanel | null> {
  // a machine's title names no day and no shift: they are the page's
  const mc = q.get("fig") ? "" : q.get("mc") ?? "", title = q.get("fig") || mc, named = figureTitle(title), at = mc && d.shift !== "full" ? { ...named, shift: d.shift === "day" ? "Day" as const : "Night" as const } : named, day = at.day ?? d.day, f = await shiftFacts(day, at.shift);
  if (!f) return null;
  // the report writes a title with its components by their one name; the facts keep the engine's own
  const is = (t: string | null) => t !== null && sameFigure(t, title);
  const cell = f.depts.find((x) => is(x.figTitle)), machine = f.machines.find((x) => is(x.figTitle)), records = f.records.filter((r) => is(r.title));
  if (!cell && !machine && !records.length) return null;
  const [rowNos, feed] = await Promise.all([factRowNos(day, records.map((r) => r.logRow)), recordsFeed(day, day)]);
  // every origin: the numbers come off the facts, which hold only what the engine read
  const ids = new Set((await prisma.trackRow.findMany({ where: { tab: "log", rowNo: { in: rowNos } }, select: { id: true } })).map((r) => r.id));
  const rows = (feed?.entries ?? []).filter((e) => ids.has(e.id)).map(rowOf);
  const line = cell ? lineOfGroup(cell.group) : machine ? screenLineOf(machine.line) : only(rows.map((r) => r.line)), stage = cell?.stage ?? machine?.stage ?? only(rows.map((r) => r.stage)) ?? "", component = componentName(cell?.label ?? machine?.part ?? "") || only(rows.map((r) => r.part)) || "";
  const shown = cell && typeof cell.shownNum === "number" ? cell.shownNum : cell?.units ?? null, sum = rows.reduce((n, r) => n + r.pieces, 0);
  // each shift's share in the figure's own unit is the run of that shift
  const [byDay, byNight] = cell && shown !== null && !at.shift ? await Promise.all((["Day", "Night"] as const).map(async (s) => (await shiftFacts(day, s))?.depts.find((x) => x.group === cell.group && x.stage === cell.stage && x.component === cell.component && x.dept === cell.dept)?.units ?? null)) : [null, null];
  return {
    kind: "figure", day, to: day, line, stage, component, shift: at.shift,
    value: cell ? { n: shown ?? cell.pieces, unit: shown !== null ? "units" : "pieces", loose: shown !== null ? cell.pieces : 0, target: cell.target } : { n: machine ? machine.dayPcs + machine.nightPcs : sum, unit: "pieces", loose: 0, target: null },
    byShift: byDay !== null && byNight !== null ? { Day: byDay, Night: byNight } : { Day: piecesOf(rows, "day"), Night: piecesOf(rows, "night") },
    days: cell && line ? await cellDays({ line, stage: cell.stage, component: cell.component }, addDaysISO(day, -9), day) : [], ...listed(rows), photos: photos ? await photosOf(rows) : {},
  };
}

/** The rows a link of Records names: a stage of a day, a department's paper, a search. */
export async function rowsPanel(q: URLSearchParams, d: PageDay): Promise<FigurePanel | null> {
  const of = (k: string) => q.get(k) ?? undefined, to = q.get("to") || q.get("day") || d.day, from = q.get("from") || to, output = from === to ? of("output") : undefined;
  const feed = await recordsFeed(from, to, output);
  if (!feed) return null;
  const lineOf = PRODUCT_LINES.find((l) => l === q.get("lineOf")), words: RowWords = { q: of("q"), stage: of("stage"), output, lineOf, shift: of("shift") ?? d.shift, kind: of("kind"), cell: of("cell"), paper: of("paper") };
  const named = rowsNamed([...(words.kind === "extra" ? [] : feed.entries), ...feed.extra], words), rows = named.map(rowOf);
  const line = lineOf ?? only(rows.map((r) => r.line)), stage = only(rows.map((r) => r.stage)) ?? "", component = only(rows.map((r) => r.part)) ?? "";
  return {
    kind: "rows", day: feed.from, to: feed.to, line, stage, component, value: null, shift: "", byShift: { Day: piecesOf(rows, "day"), Night: piecesOf(rows, "night") },
    days: [], ...listed(rows), photos: await photosOf(rows),
  };
}
