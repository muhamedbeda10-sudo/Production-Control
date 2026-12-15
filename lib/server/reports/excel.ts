import "server-only";
import ExcelJS from "exceljs";
import { addNativeCharts, type NativeChart, type NativeSeries } from "@/lib/excel/nativeCharts";
import { columnLetter } from "@/lib/domain/sheetStyle";
import { formatDateTime } from "@/lib/domain/format";
import type { BlockView, Cell, CellTone, ChartView, ColumnView, TableView, TileView } from "@/lib/domain/reports/run";
import type { Format } from "@/lib/domain/reports/spec";
import type { SectionView } from "./view";

// A report's Excel file (ADR 0107, #802; Beda 15-12): one sheet per page, written from the same views the screen draws,
// so the file holds what the tab shows (every row of a table, not only its first page). House look: a green title band
// with the report's filters, each section under its ruled heading, tiles as cards, tables with ATC green heads, banded
// rows, their colours and a Total row, numbers as numbers in the app's formats; a chart as its figures and Excel's own
// chart over them (bar, line, area, combo, pie). A figure's link to a screen leads to the app; a link to a page of the
// same report (a drill: a figure to the records behind it) leads inside the file, to that page's sheet and the rows of
// its table the link's filter words pick (selected as a range when they stand together).

const BRAND = "1A8150", BRAND_DARK = "136041", HEAD_INK = "FFFFFF", RULE = "D1D5DB", MUTED = "6B7280", BAND = "F3F4F6", ZEBRA = "F9FAFB", INK = "111827";
const SERIES = ["1A8150", "2A78D6", "EB6834", "4A3AA7", "EDA100", "E87BA4"];
const LINE_HEX: Record<string, string> = { TR: "1A8150", LV: "2A78D6", MB: "4A3AA7" };
const TONE_FILL: Partial<Record<CellTone, string>> = { "pct-0": "FBD9D3", "pct-1": "FDE5CF", "pct-2": "FFF2CC", "pct-3": "E6F0D8", "pct-4": "DCEFE4" };
const TONE_INK: Partial<Record<CellTone, string>> = { "pct-0": "9C2006", "pct-1": "9C2006", "pct-2": "7F6000", "pct-3": "136041", "pct-4": "136041", ok: "136041", bad: "9C2006", warn: "7F6000", muted: MUTED };
const BADGE_INK: Record<string, string> = { danger: "9C2006", success: "136041", info: "1D4ED8", warning: "7F6000", neutral: "374151" };
const NUM_FMT: Partial<Record<Format, string>> = { int: "#,##0", num: "#,##0.##", pct: "0%", hours: '0.0" h"', sign: "+#,##0;-#,##0;0", day: "ddd d mmm yyyy" };
const LINK_INK = "1D4ED8";

const argb = (hex: string) => `FF${hex}`;
const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });
const rule: Partial<ExcelJS.Border> = { style: "thin", color: { argb: argb(RULE) } };
const brandRule: Partial<ExcelJS.Border> = { style: "medium", color: { argb: argb(BRAND) } };
const boxed: Partial<ExcelJS.Borders> = { top: rule, bottom: rule, left: rule, right: rule };
/** An Excel sheet's name: at most 31 characters, none of \ / ? * [ ] :, unique in the file. */
const sheetName = (t: string, used: Set<string>) => {
  const base = t.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet";
  let n = base, k = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 28)} ${k++}`;
  used.add(n.toLowerCase());
  return n;
};
const quoted = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`;
const literal = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** A page of the report as the file writes it. */
export interface BookPage { id: string; title: string; sections: SectionView[] }

/** A link to a page of the same report, written once every sheet is (its rows are known then). */
interface Drill { ws: ExcelJS.Worksheet; r: number; col: number; v: unknown; t: string; page: string; params: [string, string][]; hash: string }
/** A table as written: its page, its id, its filter words and each row's values of them with its sheet row. */
interface Written { page: string; id: string; params: string[]; head: number; cols: number; rows: { f: Record<string, string>; r: number }[] }

/** What every sheet of one file shares: the app's address, the report's word, its pages' sheets and the links inside it. */
class Book {
  drills: Drill[] = [];
  tables: Written[] = [];
  sheets = new Map<string, string>();
  constructor(readonly base: string, readonly slug: string) {}

  /** The page and filter words of a link to a page of this report, or null (a screen of the app). */
  inside(h: string): { page: string; params: [string, string][]; hash: string } | null {
    const u = new URL(h, "http://app.local");
    const page = u.searchParams.get("page");
    if (u.pathname !== `/reports/${this.slug}` || !page || !this.sheets.has(page)) return null;
    return { page, params: [...u.searchParams].filter(([k, v]) => k !== "page" && v !== ""), hash: u.hash.slice(1) };
  }

  /** Each drill to the rows its words pick on the target page: the table named by the link (else the first whose
   *  filters take its words), the matching rows as a range when they stand together, else the first; no match = the table. */
  resolve() {
    for (const d of this.drills) {
      const sheet = this.sheets.get(d.page)!, tables = this.tables.filter((t) => t.page === d.page);
      const keys = d.params.map(([k]) => k);
      const t = (d.hash ? tables.find((x) => x.id === d.hash || x.id.startsWith(`${d.hash}-`)) : undefined)
        ?? tables.find((x) => keys.some((k) => x.params.includes(k))) ?? tables[0];
      let at = "A1";
      if (t) {
        const want = d.params.filter(([k]) => t.params.includes(k));
        const hits = t.rows.filter((r) => want.every(([k, v]) => r.f[k] === v));
        const last = columnLetter(Math.max(1, t.cols)), a = hits[0]?.r, z = hits[hits.length - 1]?.r;
        at = !hits.length ? `A${t.head}` : z - a + 1 === hits.length ? `A${a}:${last}${z}` : `A${a}`;
      }
      const x = d.ws.getCell(d.r, d.col), to = `#${quoted(sheet)}!${at}`;
      x.value = { formula: `HYPERLINK(${literal(to)},${typeof d.v === "number" ? d.v : literal(d.t)})`, result: typeof d.v === "number" ? d.v : d.t };
    }
  }
}

class SheetWriter {
  row = 1;
  widths: number[] = [];
  charts: NativeChart[] = [];
  /** Rows dressed once the sheet's width is known: the title band and the sections' ruled headings. */
  bands: { r: number; kind: "title" | "sub" | "section" }[] = [];
  constructor(readonly ws: ExcelJS.Worksheet, readonly book: Book, readonly page: string) {}

  width(col: number, text: string, cap = 48) { this.widths[col] = Math.max(this.widths[col] ?? 8, Math.min(cap, text.length + 2)); }

  title(text: string, note: string) {
    const c = this.ws.getCell(this.row, 1);
    c.value = text;
    c.font = { bold: true, size: 16, color: { argb: argb(HEAD_INK) } };
    c.alignment = { vertical: "middle", indent: 1 };
    this.ws.getRow(this.row).height = 30;
    this.bands.push({ r: this.row++, kind: "title" });
    const n = this.ws.getCell(this.row, 1);
    n.value = note;
    n.font = { size: 9, color: { argb: argb(BRAND_DARK) } };
    n.alignment = { vertical: "middle", indent: 1 };
    this.ws.getRow(this.row).height = 18;
    this.bands.push({ r: this.row++, kind: "sub" });
    this.row++;
  }

  section(text: string, note?: string) {
    const c = this.ws.getCell(this.row, 1);
    c.value = text;
    c.font = { bold: true, size: 13, color: { argb: argb(INK) } };
    this.ws.getRow(this.row).height = 22;
    this.bands.push({ r: this.row++, kind: "section" });
    if (note) { const n = this.ws.getCell(this.row++, 1); n.value = note; n.font = { italic: true, size: 9, color: { argb: argb(MUTED) } }; }
    this.row++;
  }

  heading(text: string) {
    const c = this.ws.getCell(this.row++, 1);
    c.value = text;
    c.font = { bold: true, size: 11, color: { argb: argb(BRAND) } };
  }

  /** One figure in its format, its tone and its link (a screen of the app, or a page of the report: a drill). */
  cell(r: number, col: number, c: Cell, format: Format, zebra = false) {
    const x = this.ws.getCell(r, col);
    const empty = c.v === null || c.v === undefined || c.v === "";
    const inside = c.h && !empty ? this.book.inside(c.h) : null;
    const url = c.h && !inside ? `${this.book.base}${c.h}` : null;
    if (empty) x.value = c.t === "—" ? null : c.t;
    else if (typeof c.v === "number") {
      x.value = url ? { formula: `HYPERLINK(${literal(url)},${c.v})`, result: c.v } : c.v;
      if (NUM_FMT[format]) x.numFmt = NUM_FMT[format]!;
    } else if (format === "day" && typeof c.v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.v)) {
      x.value = new Date(`${c.v}T00:00:00Z`);
      x.numFmt = NUM_FMT.day!;
    } else x.value = url ? { text: c.t, hyperlink: url } : c.t;
    if (inside) this.book.drills.push({ ws: this.ws, r, col, v: c.v, t: c.t, ...inside });
    const linked = !!(url || inside);
    const ink = c.b ? BADGE_INK[c.b] : c.n ? TONE_INK[c.n] : linked ? LINK_INK : undefined;
    x.font = { size: 10, ...(ink ? { color: { argb: argb(ink) } } : {}), ...(c.b || c.n === "ok" || c.n === "bad" ? { bold: true } : {}), ...(linked && !c.n && !c.b ? { underline: true } : {}) };
    if (c.n && TONE_FILL[c.n]) x.fill = solid(TONE_FILL[c.n]!);
    else if (zebra) x.fill = solid(ZEBRA);
    x.border = boxed;
    x.alignment = { horizontal: typeof c.v === "number" ? "center" : "left", vertical: "middle", wrapText: false, indent: typeof c.v === "number" ? 0 : 1 };
    this.width(col, c.t);
  }

  head(r: number, labels: string[]) {
    labels.forEach((l, i) => {
      const x = this.ws.getCell(r, i + 1);
      x.value = l;
      x.font = { bold: true, size: 10, color: { argb: argb(HEAD_INK) } };
      x.fill = solid(BRAND);
      x.border = boxed;
      x.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      this.width(i + 1, l.slice(0, 22));
    });
    this.ws.getRow(r).height = 30;
  }

  table(v: TableView) {
    if (v.title) this.heading(v.title);
    // a column's detail line (the SOI under the MO) goes in its own column beside it
    const cols: { c: ColumnView; k: number; sub: boolean }[] = [];
    v.columns.forEach((c, k) => { if (c.screenOnly) return; cols.push({ c, k, sub: false }); if (v.rows.some((r) => r.cells[k].s)) cols.push({ c, k, sub: true }); });
    const head = this.row;
    this.head(head, cols.map(({ c, sub }) => (sub ? `${c.label} · detail` : c.label)));
    const written: Written = { page: this.page, id: v.id, params: v.filters.map((f) => f.param), head, cols: cols.length, rows: [] };
    this.book.tables.push(written);
    this.row++;
    if (!v.rows.length) { this.ws.getCell(this.row, 1).value = v.empty; this.ws.getCell(this.row, 1).font = { italic: true, color: { argb: argb(MUTED) } }; this.row++; }
    v.rows.forEach((r, n) => {
      cols.forEach(({ c, k, sub }, i) => {
        const cell = r.cells[k];
        if (sub) this.cell(this.row, i + 1, { v: cell.s ?? null, t: cell.s ?? "" }, "text", n % 2 === 1);
        else this.cell(this.row, i + 1, cell, cell.f ?? c.format, n % 2 === 1);
      });
      written.rows.push({ f: r.f, r: this.row });
      this.row++;
    });
    // Excel's filter buttons on the sheet's first table of more than one row (a sheet holds one AutoFilter)
    if (v.rows.length > 1 && !this.ws.autoFilter) this.ws.autoFilter = { from: { row: head, column: 1 }, to: { row: head + v.rows.length, column: cols.length } };
    if (v.total) {
      cols.forEach(({ c, k, sub }, i) => {
        this.cell(this.row, i + 1, sub ? { v: null, t: "" } : v.total![k], c.format);
        const x = this.ws.getCell(this.row, i + 1);
        x.font = { ...x.font, bold: true };
        x.fill = solid(BAND);
        x.border = { ...boxed, top: brandRule };
      });
      this.row++;
    }
    this.row++;
  }

  /** Tiles as cards side by side: the label over the figure over its detail, each card boxed under a green rule. */
  tiles(items: TileView[]) {
    const r = this.row;
    items.forEach((t, i) => {
      const col = i + 1;
      const label = this.ws.getCell(r, col);
      label.value = t.label;
      label.font = { bold: true, size: 9, color: { argb: argb(MUTED) } };
      label.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      this.cell(r + 1, col, { v: t.v, t: t.t, ...(t.h ? { h: t.h } : {}), n: t.n }, t.format);
      const v = this.ws.getCell(r + 1, col);
      v.font = { ...v.font, bold: true, size: 18, ...(t.n ? {} : { color: { argb: argb(t.h ? LINK_INK : INK) } }) };
      v.alignment = { horizontal: "center", vertical: "middle" };
      const detail = [t.sub, t.alert].filter(Boolean).join(" · ");
      const s = this.ws.getCell(r + 2, col);
      s.value = detail || null;
      s.font = { size: 9, color: { argb: argb(t.alert ? "9C2006" : MUTED) } };
      s.alignment = { horizontal: "center", vertical: "top", wrapText: true };
      label.border = { left: rule, right: rule, top: brandRule };
      v.border = { left: rule, right: rule };
      s.border = { left: rule, right: rule, bottom: rule };
      this.widths[col] = Math.max(this.widths[col] ?? 8, 18);
    });
    this.ws.getRow(r).height = 28;
    this.ws.getRow(r + 1).height = 30;
    this.ws.getRow(r + 2).height = 30;
    this.row = r + 4;
  }

  chart(v: ChartView) {
    for (const ch of v.charts) {
      const title = ch.title || v.title || "Chart";
      this.heading(title);
      // a split by series is written wide (a column per series), as Excel's chart reads it
      let head = ch.head, data = ch.data;
      if (ch.split) {
        const xs: string[] = [], ss: string[] = [], at = new Map<string, number | null>();
        for (const [x, s, y] of ch.data) { const a = String(x), b = String(s); if (!xs.includes(a)) xs.push(a); if (!ss.includes(b)) ss.push(b); at.set(`${a}\u0000${b}`, typeof y === "number" ? y : null); }
        head = [ch.head[0], ...ss];
        data = xs.map((x) => [x, ...ss.map((s) => at.get(`${x}\u0000${s}`) ?? null)]);
      }
      // a target line: its column beside the figures (a dashed line in Excel's chart)
      const input = JSON.parse(ch.input) as { targets?: { value: number; label: string }[]; stacked?: unknown; horizontal?: boolean; labels?: boolean };
      const targets = (input.targets ?? []).slice(0, 2);
      const labels = [...head, ...targets.map((t) => t.label)];
      this.head(this.row, labels);
      const nameRow = this.row, from = ++this.row;
      data.forEach((d, n) => {
        [...d, ...targets.map((t) => t.value)].forEach((x, i) => this.cell(this.row, i + 1, { v: x, t: x === null ? "" : String(x) }, typeof x === "number" ? ch.format : "text", n % 2 === 1));
        this.row++;
      });
      if (!v.native || !data.length) { this.row++; continue; }
      const series: NativeSeries[] = [];
      for (let i = 1; i < head.length; i++) {
        const kind = v.form === "line" ? "line" : v.form === "area" ? "area" : v.form === "combo" && series.length > 0 ? "line" : "bar";
        series.push({ col: columnLetter(i + 1), nameRow, kind, color: ch.line && LINE_HEX[ch.line] && i === 1 ? LINE_HEX[ch.line] : SERIES[(i - 1) % SERIES.length] });
      }
      targets.forEach((_, i) => series.push({ col: columnLetter(head.length + i + 1), nameRow, kind: "line", color: INK, dashed: true }));
      const rows = Math.max(14, Math.min(22, data.length + 6));
      this.charts.push({
        form: v.form === "pie" ? "pie" : series.some((x) => x.kind === "line") && series.some((x) => x.kind === "bar") ? "combo" : (v.form as NativeChart["form"]),
        title, catCol: "A", from, to: this.row - 1, series, numFmt: NUM_FMT[ch.format] ?? "#,##0.##", stacked: input.stacked === "percent" ? "percent" : !!input.stacked, horizontal: !!input.horizontal, labels: input.labels !== false,
        at: { col: labels.length + 1, row: nameRow - 1, cols: 8, rows },
      });
      this.row = Math.max(this.row, nameRow - 1 + rows) + 1;
    }
  }

  block(v: BlockView) {
    switch (v.kind) {
      case "table": return this.table(v);
      case "chart": return this.chart(v);
      case "tiles": return this.tiles(v.items);
      case "cards": {
        const stats = v.cards[0]?.stats.map((s) => s.label) ?? [], meters = v.cards[0]?.meters.map((m) => m.label) ?? [];
        this.head(this.row, ["", ...stats, ...meters, "Notes"]); this.row++;
        v.cards.forEach((c, n) => {
          this.cell(this.row, 1, { v: c.title, t: c.title, ...(c.h ? { h: c.h } : {}) }, "text", n % 2 === 1);
          const t = this.ws.getCell(this.row, 1);
          t.font = { ...t.font, bold: true, ...(c.line && LINE_HEX[c.line] ? { color: { argb: argb(LINE_HEX[c.line]) } } : {}) };
          c.stats.forEach((s, i) => this.cell(this.row, 2 + i, { v: s.v, t: s.t, ...(s.h ? { h: s.h } : {}), n: s.n }, s.format, n % 2 === 1));
          c.meters.forEach((m, i) => this.cell(this.row, 2 + stats.length + i, { v: m.v, t: m.t, ...(m.h ? { h: m.h } : {}) }, "pct", n % 2 === 1));
          const notes = [c.sub, c.badge?.t, ...c.notes, ...c.links.map((l) => l.t)].filter(Boolean).join(" · ");
          this.cell(this.row, 2 + stats.length + meters.length, { v: notes || null, t: notes }, "text", n % 2 === 1);
          this.row++;
        });
        this.row++;
        return;
      }
      case "meters":
        this.head(this.row, ["", "Share", "Figures", "Detail"]); this.row++;
        v.items.forEach((m, n) => {
          this.cell(this.row, 1, { v: m.label, t: m.label, ...(m.h ? { h: m.h } : {}) }, "text", n % 2 === 1);
          this.cell(this.row, 2, { v: m.v, t: m.t, n: m.n }, "pct", n % 2 === 1);
          this.cell(this.row, 3, { v: m.text ?? null, t: m.text ?? "" }, "text", n % 2 === 1);
          this.cell(this.row, 4, { v: m.sub ?? null, t: m.sub ?? "" }, "text", n % 2 === 1);
          this.row++;
        });
        this.row++;
        return;
      case "notes":
        if (!v.items.length && v.empty) { const x = this.ws.getCell(this.row++, 1); x.value = v.empty; x.font = { italic: true, size: 9, color: { argb: argb(MUTED) } }; }
        for (const n of v.items) {
          const r = this.row++, x = this.ws.getCell(r, 1), text = `• ${n.t}`;
          const inside = n.h ? this.book.inside(n.h) : null, url = n.h && !inside ? `${this.book.base}${n.h}` : null;
          x.value = url ? { text, hyperlink: url } : text;
          if (inside) this.book.drills.push({ ws: this.ws, r, col: 1, v: text, t: text, ...inside });
          x.font = { size: 10, color: { argb: argb(TONE_INK[n.n] ?? INK) }, ...(url || inside ? { underline: true } : {}) };
        }
        this.row++;
        return;
      case "text": {
        const x = this.ws.getCell(this.row, 1); x.value = v.t; x.font = { italic: true, size: 9, color: { argb: argb(MUTED) } }; x.alignment = { wrapText: false }; this.row += 2;
        return;
      }
    }
  }

  /** The title band and the sections' rules across the sheet's width, the columns' widths, the print set-up. */
  finish(title: string) {
    const last = Math.max(6, this.widths.length - 1);
    for (const b of this.bands)
      for (let c = 1; c <= last; c++) {
        const x = this.ws.getCell(b.r, c);
        if (b.kind === "section") x.border = { bottom: brandRule };
        else x.fill = solid(b.kind === "title" ? BRAND : "E3F2EA");
      }
    this.widths.forEach((wd, i) => { if (i > 0) this.ws.getColumn(i).width = Math.max(wd, i === 1 ? 16 : 9); });
    this.ws.headerFooter.oddFooter = `&L&8ATC Production Control&C&8${title.replace(/&/g, "&&")}&R&8Page &P of &N`;
    this.ws.pageSetup.printTitlesRow = "1:2";
  }
}

/** The report's file: a sheet per page, the charts Excel's own, the drills inside the file. `base` = the app's address,
 *  for the figures' links to its screens; `slug` = the report's word, which names its own pages in a link. */
export async function reportWorkbookOf(a: { title: string; slug: string; scope: string; filters: string; pages: readonly BookPage[]; base: string; madeAt: Date; by: string | null }): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATC Production Control";
  wb.created = a.madeAt;
  const book = new Book(a.base, a.slug), used = new Set<string>(), charts = new Map<string, NativeChart[]>();
  const names = a.pages.map((p) => sheetName(p.title, used));
  a.pages.forEach((p, i) => book.sheets.set(p.id, names[i]));
  a.pages.forEach((p, i) => {
    const ws = wb.addWorksheet(names[i], {
      views: [{ state: "frozen", ySplit: 2, showGridLines: false }],
      properties: { tabColor: { argb: argb(i === 0 ? BRAND : "9CA3AF") } },
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 } },
    });
    const w = new SheetWriter(ws, book, p.id);
    const title = `${a.title}${a.pages.length > 1 ? ` · ${p.title}` : ""} — ${a.scope}`;
    w.title(title, `${a.filters} · made ${formatDateTime(a.madeAt)}${a.by ? ` by ${a.by}` : ""} · ATC Production Control`);
    for (const s of p.sections) {
      if (s.title) w.section(s.title, s.note);
      if (s.failed.length) { const x = ws.getCell(w.row++, 1); x.value = `Could not be read: ${s.failed.join(", ")}`; x.font = { bold: true, color: { argb: argb("9C2006") } }; }
      for (const v of s.views) w.block(v);
    }
    w.finish(title);
    charts.set(names[i], w.charts);
  });
  book.resolve();
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  return addNativeCharts(bytes, charts);
}
