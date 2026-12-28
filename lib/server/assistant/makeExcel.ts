import "server-only";
import type { AskIn } from "@/lib/domain/assistant/ask";
import { Refused } from "@/lib/domain/assistant/ask";
import { AI_CHART_LIMITS, parseAiChart } from "@/lib/domain/aiChart";
import type { CellSeen, ChartSeen, SheetSeen } from "@/lib/domain/assistant/answer";
import { LOOK_LONG, SHEET_ROWS } from "@/lib/domain/assistant/lookUp";
import { inkOn, planBook, type MadeBlock, type MadeBookIn, type PlanSheet, type Rows } from "@/lib/domain/assistant/madeBook";
import { Spoken } from "@/lib/domain/assistant/spoken";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";
import { isoOf } from "@/lib/domain/dates";
import { prisma } from "@/lib/db";
import { madeBookBytes } from "@/lib/excel/madeBook";
import type { NativeChart } from "@/lib/excel/nativeCharts";
import { shownAs } from "@/lib/excel/shownAs";
import { columnLetter } from "@/lib/domain/sheetStyle";
import { clearOldFiles } from "@/lib/server/ai/apiFiles";
import { sha256Hex } from "@/lib/server/importFiles";
import { MADE_KIND } from "./madeFile";
import { lookRows } from "./lookUp";
import { wordsSent } from "./readFile";
import { setRows, type Desk } from "./tools";

// An Excel file made in the talk (#1384): the model says its shape and which rows, the app reads them, works the formulas
// out and writes the file. No row of it goes to the model: it is told the heads, how many rows and the key figures.

/** Reads of one file, and files of one answer. */
const READS_MOST = 12, FILES_MOST = 3;

export async function makeExcel(d: Desk, spec: MadeBookIn): Promise<string> {
  const blocks = spec.sheets.flatMap((s) => s.blocks), reads = blocks.filter((b) => b.kind === "table" && (b.sql || b.ask));
  if (reads.length > READS_MOST) throw new Refused("That is too many tables for one file. Leave some out, or make two files.");
  if (d.given.filter((g) => g.kind === "made").length >= FILES_MOST) throw new Refused("No more files fit under one answer.");
  const rows = new Map<MadeBlock, Rows>();
  for (const b of reads) rows.set(b, await readRows(d, { sql: b.sql, ask: b.ask as AskIn | undefined, name: b.name ?? b.text ?? "a table" }));
  const said = new Spoken(`${d.spoken}\n${await wordsSent(d)}`);
  const plan = planBook(spec, { rows, value: (s) => said.value(s, d.ledger), words: (s) => said.text(s, d.ledger), formula: (s) => said.formula(s, d.ledger) });
  const bytes = await madeBookBytes(plan.sheets), name = `${plan.title.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Production"}.xlsx`;
  await clearOldFiles();
  const file = await prisma.aiFile.create({ data: { userId: d.userId, name, kind: MADE_KIND, type: XLSX_TYPE, size: bytes.length, sha256: sha256Hex(Buffer.from(bytes)), data: new Uint8Array(bytes) }, select: { id: true } });
  d.given.push({ kind: "made", href: `/api/assistant?file=${file.id}`, title: plan.title, sheets: plan.sheets.filter((s) => !s.hidden).slice(0, SEEN_SHEETS).map((s) => seen(s, plan.sheets)) });
  const from = d.ledger.read({ title: "The Excel file under this answer", said: plan.title, href: null });
  return [
    `Made: "${d.ledger.text(d.names.hidden(plan.title, d.ledger, true), "the file's name", undefined, plan.title)}" stands under your answer with its picture and a button that downloads it. Say in one or two sentences what is in it, and that they can ask for any change.`,
    ...plan.told.slice(0, 12).map((s) => `- ${d.ledger.text(d.names.hidden(s.sheet, d.ledger, true), "a sheet", undefined, s.sheet)}: ${[
      ...s.tables.map((t) => `${d.ledger.text(t.name, "a table")} (${d.ledger.figure(t.rows, "int", "its rows", from)} rows: ${t.heads.map((h) => d.ledger.text(d.names.hidden(h, d.ledger, true), "a head", undefined, h)).join(", ")})`),
      ...s.figures.map((f) => `${d.ledger.text(d.names.hidden(f.name, d.ledger, true), "a figure's name", undefined, f.name)} ${typeof f.v === "number" ? d.ledger.figure(f.format === "day" ? isoOf(f.v) : f.v, f.format, f.name, from) : d.ledger.text(d.names.hidden(String(f.v ?? "empty"), d.ledger, true), f.name, undefined, String(f.v ?? "empty"))}`),
    ].join("; ") || "charts and words"}`),
    plan.untried ? "Its lists are too long to try each value in the formulas: put IFERROR around a division and make it again, unless it has one." : "",
    plan.told.length > 12 ? "and the sheets after them." : "",
  ].filter(Boolean).join("\n");
}

/** The rows of a table of a file or of a chart, by a query of the model. */
export async function readRows(d: Desk, { sql, ask, name: of }: { sql?: string; ask?: AskIn; name: string }, most = SHEET_ROWS): Promise<Rows> {
  if (sql && ask) throw new Refused(`"${of}" has both sql and ask: give one.`);
  if (ask) return setRows(d, ask, most);
  if (sql!.length > LOOK_LONG) throw new Refused("The query is too long.");
  const { table, more } = await lookRows(d, sql!, most);
  // a file that lacks rows without a word is a wrong file
  if (more) throw new Refused(`"${of}" has more rows than are taken. Narrow its days, or let the query count.`);
  return { columns: table.columns.map((c) => ({ ...c, label: c.id })), rows: table.rows };
}

const SEEN_SHEETS = 4, SEEN_ROWS = 16, SEEN_COLS = 10, DRAWN_CHARTS = 6;
/** The corner of a sheet as the chat draws it, before the file is opened. */
function seen(s: PlanSheet, all: readonly PlanSheet[]): SheetSeen {
  const keys = [...s.cells.keys()].map((k) => k.split(",").map(Number)), rows = Math.max(...keys.map(([r]) => r)), cols = Math.max(...keys.map(([, c]) => c));
  const under = new Set(s.merges.flatMap(([r, c, r2, c2]) => { const out: string[] = []; for (let y = r; y <= r2; y++) for (let x = c; x <= c2; x++) if (y !== r || x !== c) out.push(`${y},${x}`); return out; }));
  const wide = new Map(s.merges.map(([r, c, , c2]) => [`${r},${c}`, c2 - c + 1]));
  const cell = (r: number, c: number): CellSeen | null => {
    const k = `${r},${c}`, x = s.cells.get(k);
    if (under.has(k)) return null;
    if (!x) return { t: "" };
    const t = shownAs(x.v, x.fmt ?? "");
    return { t: t.slice(0, 80), ...(x.s.fill && { fill: x.s.fill }), ...(x.s.ink && { ink: x.s.ink }), ...(x.s.bold && { bold: true }), ...(x.s.align && { align: x.s.align }), ...(wide.has(k) && { wide: Math.min(wide.get(k)!, SEEN_COLS - c + 1) }) };
  };
  // the room a chart takes is empty cells here: one blank row stands for it, so that the table under it is seen
  const full = new Set(keys.map(([r]) => r)), shown: number[] = [];
  let r = 0;
  while (++r <= rows && shown.length < SEEN_ROWS) if (full.has(r) || (shown.length > 0 && full.has(r - 1) && r < rows)) shown.push(r);
  return { name: s.name, rtl: s.rtl, more: r <= rows || cols > SEEN_COLS, charts: s.charts.map((c) => c.title), drawn: s.charts.slice(0, DRAWN_CHARTS).flatMap((c) => drawnChart(s, all, c) ?? []), nums: shown, cols: Array.from({ length: Math.min(cols, SEEN_COLS) }, (_, c) => ({ n: columnLetter(c + 1), w: s.widths[c] ?? 10 })), rows: shown.map((y) => Array.from({ length: Math.min(cols, SEEN_COLS) }, (_, c) => cell(y, c + 1))) };
}

const columnOf = (letters: string): number => [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0);
/** A chart of the file as the app's own chart kit draws it, off the cells it reads; none when the kit has no such shape. */
function drawnChart(s: PlanSheet, all: readonly PlanSheet[], c: NativeChart): ChartSeen | null {
  const cells = (all.find((x) => x.name === c.source) ?? s).cells, at = (row: number, col: string) => cells.get(`${row},${columnOf(col)}`), series = c.series.filter((y) => !y.hidden);
  const text = (row: number, col: string, fmt?: string) => { const x = at(row, col); return x ? shownAs(x.v, fmt ?? x.fmt ?? "") : ""; }, num = (row: number, col: string) => { const v = at(row, col)?.v; return typeof v === "number" ? v : null; };
  const rows = Array.from({ length: c.to - c.from + 1 }, (_, i) => c.from + i), names = series.map((y) => text(y.nameRow, y.col)), pct = /%/.test(c.numFmt ?? ""), of = (n: number | null) => (n === null ? null : pct ? Math.round(n * 1000) / 10 : n), base = { title: c.title, unit: pct ? "%" : "" };
  const input = c.form === "scatter"
    ? { ...base, type: "scatter", xLabel: text(series[0].nameRow, series[0].xCol!), yLabel: names[0], points: rows.map((r) => ({ name: text(r, c.catCol), x: num(r, series[0].xCol!), y: num(r, series[0].col), size: null, group: "" })) }
    : { ...base, type: c.form === "doughnut" ? "pie" : c.form, data: rows.map((r) => ({ name: text(r, c.catCol, c.catFmt), ...Object.fromEntries(series.map((y, i) => [names[i], of(num(r, y.col))])) })), series: c.form === "combo" ? series.map((y, i) => ({ key: names[i], kind: y.kind })) : names, stacked: c.stacked ?? false, horizontal: c.horizontal ?? false, labels: c.labels ?? true };
  const said = JSON.stringify(input), fill = c.colors ?? series.map((y) => y.color);
  const most = c.form === "scatter" ? AI_CHART_LIMITS.scatter : c.form === "radar" ? AI_CHART_LIMITS.radarAxes : c.form === "doughnut" ? Infinity : AI_CHART_LIMITS.points;
  const cut = rows.length > most || series.length > (c.form === "scatter" ? 1 : c.form === "radar" ? AI_CHART_LIMITS.overlapping : AI_CHART_LIMITS.series);
  return "error" in parseAiChart(said) ? null : { ...(cut && { cut }), input: said, fill: fill.map((x) => `#${x}`), ink: fill.map((x) => `#${inkOn(x)}`) };
}
