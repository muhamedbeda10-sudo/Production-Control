import "server-only";
import type { AskIn } from "@/lib/domain/assistant/ask";
import { Refused } from "@/lib/domain/assistant/ask";
import type { CellSeen, SheetSeen } from "@/lib/domain/assistant/answer";
import { LOOK_LONG, SHEET_ROWS } from "@/lib/domain/assistant/lookUp";
import { planBook, type MadeBlock, type MadeBookIn, type PlanSheet, type Rows } from "@/lib/domain/assistant/madeBook";
import { Spoken } from "@/lib/domain/assistant/spoken";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";
import { isoOf } from "@/lib/domain/dates";
import { formatNumber } from "@/lib/domain/format";
import { formatValue } from "@/lib/domain/reports/template";
import { prisma } from "@/lib/db";
import { madeBookBytes } from "@/lib/excel/madeBook";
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
  for (const b of reads) rows.set(b, await read(d, b));
  const said = new Spoken(`${d.spoken}\n${await wordsSent(d)}`);
  const plan = planBook(spec, { rows, value: (s) => said.value(s, d.ledger), words: (s) => said.text(s, d.ledger), formula: (s) => said.formula(s, d.ledger) });
  const bytes = await madeBookBytes(plan.sheets), name = `${plan.title.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Production"}.xlsx`;
  await clearOldFiles();
  const file = await prisma.aiFile.create({ data: { userId: d.userId, name, kind: MADE_KIND, type: XLSX_TYPE, size: bytes.length, sha256: sha256Hex(Buffer.from(bytes)), data: new Uint8Array(bytes) }, select: { id: true } });
  d.given.push({ kind: "made", href: `/api/assistant?file=${file.id}`, title: plan.title, sheets: plan.sheets.filter((s) => !s.hidden).slice(0, SEEN_SHEETS).map(seen) });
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

async function read(d: Desk, b: MadeBlock): Promise<Rows> {
  const of = b.name ?? b.text ?? "a table";
  if (b.sql && b.ask) throw new Refused(`"${of}" has both sql and ask: give one.`);
  if (b.ask) return setRows(d, b.ask as AskIn, SHEET_ROWS);
  if (b.sql!.length > LOOK_LONG) throw new Refused("The query is too long.");
  const { table, more } = await lookRows(d, b.sql!, SHEET_ROWS);
  // a file that lacks rows without a word is a wrong file
  if (more) throw new Refused(`"${of}" has more rows than a file takes. Narrow its days, or let the query count.`);
  return { columns: table.columns.map((c) => ({ ...c, label: c.id })), rows: table.rows };
}

const SEEN_SHEETS = 4, SEEN_ROWS = 16, SEEN_COLS = 9;
/** The corner of a sheet as the chat draws it, before the file is opened. */
function seen(s: PlanSheet): SheetSeen {
  const keys = [...s.cells.keys()].map((k) => k.split(",").map(Number)), rows = Math.max(...keys.map(([r]) => r)), cols = Math.max(...keys.map(([, c]) => c));
  const under = new Set(s.merges.flatMap(([r, c, r2, c2]) => { const out: string[] = []; for (let y = r; y <= r2; y++) for (let x = c; x <= c2; x++) if (y !== r || x !== c) out.push(`${y},${x}`); return out; }));
  const wide = new Map(s.merges.map(([r, c, , c2]) => [`${r},${c}`, c2 - c + 1]));
  const cell = (r: number, c: number): CellSeen | null => {
    const k = `${r},${c}`, x = s.cells.get(k);
    if (under.has(k)) return null;
    if (!x) return { t: "" };
    const f = x.fmt ?? "", t = typeof x.v !== "number" ? String(x.v ?? "") : /[dmy]{3}/.test(f) ? formatValue(isoOf(x.v), "day") : f.includes("%") ? formatValue(x.v, "pct") : `${formatNumber(x.v, /\.00/.test(f) ? 2 : /\.0/.test(f) ? 1 : 0)}${/"([^"]*)"/.exec(f)?.[1] ?? ""}`;
    return { t: t.slice(0, 80), ...(x.s.fill && { fill: x.s.fill }), ...(x.s.ink && { ink: x.s.ink }), ...(x.s.bold && { bold: true }), ...(x.s.align && { align: x.s.align }), ...(wide.has(k) && { wide: Math.min(wide.get(k)!, SEEN_COLS - c + 1) }) };
  };
  // the room a chart takes is empty cells here: one blank row stands for it, so that the table under it is seen
  const full = new Set(keys.map(([r]) => r)), shown: number[] = [];
  let r = 0;
  while (++r <= rows && shown.length < SEEN_ROWS) if (full.has(r) || (shown.length > 0 && full.has(r - 1) && r < rows)) shown.push(r);
  return { name: s.name, rtl: s.rtl, more: r <= rows || cols > SEEN_COLS, charts: s.charts.map((c) => c.title), rows: shown.map((y) => Array.from({ length: Math.min(cols, SEEN_COLS) }, (_, c) => cell(y, c + 1))) };
}
