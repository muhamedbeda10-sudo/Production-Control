import "server-only";
import ExcelJS from "exceljs";
import { addNativeCharts, type NativeChart, type NativeSeries } from "@/lib/excel/nativeCharts";
import { columnLetter } from "@/lib/domain/sheetStyle";
import { formatDateTime } from "@/lib/domain/format";
import { isProductLine } from "@/lib/domain/lines";
import type { BlockView, Cell, CellTone, ChartView, ColumnView, TableView, TileView } from "@/lib/domain/reports/run";
import type { Format, ReportLook } from "@/lib/domain/reports/spec";
import { accentHex, excelLookOf, type ExcelLook } from "@/lib/domain/reports/look";
import type { SectionView } from "./view";

// A report's Excel file (ADR 0107, #802; Beda 15-12): one sheet per page, written from the same views the screen draws,
// so the file holds what the tab shows (every row of a table, not only its first page). House look: a green title band
// with the report's filters, each section under its ruled heading, tiles as cards, tables with ATC green heads, banded
// rows, their colours and a Total row, numbers as numbers in the app's formats; a chart as its figures and Excel's own
// chart over them (bar, line, area, combo, pie). A figure's link to a screen leads to the app; a link to a page of the
// same report (a drill: a figure to the records behind it) leads inside the file, to that page's sheet and the rows of
// its table the link's filter words pick (selected as a range when they stand together).

// Its look (font, sizes, colours, row heights) is the definition's (`look.excel`, lib/domain/reports/look.ts, #823):
// a change of it is an API edit. The tones (a share's heat, a level, a status) keep their fixed colours.
const RULE = "D1D5DB", MUTED = "6B7280", BAND = "F3F4F6", INK = "111827";
const TONE_FILL: Partial<Record<CellTone, string>> = { "pct-0": "FBD9D3", "pct-1": "FDE5CF", "pct-2": "FFF2CC", "pct-3": "E6F0D8", "pct-4": "DCEFE4" };
const TONE_INK: Partial<Record<CellTone, string>> = { "pct-0": "9C2006", "pct-1": "9C2006", "pct-2": "7F6000", "pct-3": "136041", "pct-4": "136041", ok: "136041", bad: "9C2006", warn: "7F6000", muted: MUTED };
/** A finding's level cell (Blocked, Needs review, Ready). */
const LEVEL_FILL: Partial<Record<CellTone, string>> = { bad: "FBD9D3", warn: "FFF2CC", ok: "DCEFE4" };
const BADGE_INK: Record<string, string> = { danger: "9C2006", success: "136041", info: "1D4ED8", warning: "7F6000", neutral: "374151" };
const NUM_FMT: Partial<Record<Format, string>> = { int: "#,##0", num: "#,##0.##", pct: "0%", hours: '0.0" h"', sign: "+#,##0;-#,##0;0", day: "ddd d mmm yyyy" };


const argb = (hex: string) => `FF${hex}`;
const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });
const rule: Partial<ExcelJS.Border> = { style: "thin", color: { argb: argb(RULE) } };
const ruleOf = (hex: string): Partial<ExcelJS.Border> => ({ style: "medium", color: { argb: argb(hex) } });
const boxed: Partial<ExcelJS.Borders> = { top: rule, bottom: rule, left: rule, right: rule };
/** An Excel sheet's name: at most 31 characters, none of \ / ? * [ ] :, unique in the file. */
const sheetName = (t: string, used: Set<string>) => {
  const base = t.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet";
  let n = base, k = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 28)} ${k++}`;
  used.add(n.toLowerCase());
  return n;
};
/** A link to the app as a HYPERLINK formula, so every viewer draws it in the cell's own font (a hyperlink field turns web
 *  blue and underlined in some); Excel takes at most 255 characters a text there, a longer address or text stays a hyperlink. */
const linkValue = (url: string, text: string): ExcelJS.CellValue =>
  url.length <= 250 && text.length <= 250 ? { formula: `HYPERLINK(${literal(url)},${literal(text)})`, result: text } : { text, hyperlink: url };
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
  constructor(readonly base: string, readonly slug: string, readonly look: ExcelLook) {}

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
      // a formula's text is at most 255 characters: a longer one (a finding) stays a link of the cell
      x.value = typeof d.v !== "number" && d.t.length > 250 ? { text: d.t, hyperlink: to }
        : { formula: `HYPERLINK(${literal(to)},${typeof d.v === "number" ? d.v : literal(d.t)})`, result: typeof d.v === "number" ? d.v : d.t };
    }
  }
}

class SheetWriter {
  row = 1;
  widths: number[] = [];
  charts: NativeChart[] = [];
  /** Rows dressed once the sheet's width is known: the title band and the sections' ruled headings. */
  bands: { r: number; kind: "title" | "sub" | "section"; accent?: string }[] = [];
  /** Rows holding a wrapped text: Excel sizes them; every other table row is the look's height. */
  wrapped = new Set<number>();
  /** Table rows, sized once the sheet is written (a compact table's a little lower). */
  bodyRows: { r: number; compact: boolean }[] = [];
  /** Columns a definition gave a width (characters): they keep it. */
  fixed: number[] = [];
  /** A finding's words, spread from their column to the sheet's last and wrapped (its lines counted then). */
  spreads: { r: number; col: number; text: string }[] = [];
  readonly L: ExcelLook;
  constructor(readonly ws: ExcelJS.Worksheet, readonly book: Book, readonly page: string) { this.L = book.look; }

  width(col: number, text: string, cap = 48) { this.widths[col] = Math.max(this.widths[col] ?? 8, Math.min(cap, text.length + 2)); }

  title(text: string, note: string) {
    const c = this.ws.getCell(this.row, 1);
    c.value = text;
    c.font = { bold: true, size: this.L.titleSize, color: { argb: argb(this.L.headInk) } };
    c.alignment = { vertical: "middle", indent: 1 };
    this.ws.getRow(this.row).height = Math.max(24, this.L.titleSize * 1.9);
    this.bands.push({ r: this.row++, kind: "title" });
    const n = this.ws.getCell(this.row, 1);
    n.value = note;
    n.font = { size: this.L.size - 1, color: { argb: argb(this.L.brandDark) } };
    n.alignment = { vertical: "middle", indent: 1 };
    this.ws.getRow(this.row).height = 18;
    this.bands.push({ r: this.row++, kind: "sub" });
    this.row++;
  }

  section(text: string, note?: string, accent?: string) {
    const c = this.ws.getCell(this.row, 1);
    c.value = text;
    c.font = { bold: true, size: this.L.size + 3, color: { argb: argb(accent ?? INK) } };
    this.ws.getRow(this.row).height = 22;
    this.bands.push({ r: this.row++, kind: "section", ...(accent ? { accent } : {}) });
    if (note) { const n = this.ws.getCell(this.row++, 1); n.value = note; n.font = { italic: true, size: this.L.size - 1, color: { argb: argb(MUTED) } }; }
    this.row++;
  }

  heading(text: string) {
    const c = this.ws.getCell(this.row++, 1);
    c.value = text;
    c.font = { bold: true, size: this.L.size + 1, color: { argb: argb(this.L.brand) } };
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
    } else x.value = url ? linkValue(url, c.t) : c.t;
    if (inside) this.book.drills.push({ ws: this.ws, r, col, v: c.v, t: c.t, ...inside });
    const linked = !!(url || inside);
    const ink = c.b ? BADGE_INK[c.b] : c.n ? TONE_INK[c.n] : linked ? this.L.brandDark : undefined;
    x.font = { size: this.L.size, ...(ink ? { color: { argb: argb(ink) } } : {}), ...(c.b || c.n === "ok" || c.n === "bad" || (linked && typeof c.v === "number") ? { bold: true } : {}) };
    if (c.n && TONE_FILL[c.n]) x.fill = solid(TONE_FILL[c.n]!);
    else if (zebra && this.L.zebra !== "FFFFFF") x.fill = solid(this.L.zebra);
    x.border = boxed;
    const long = typeof c.v !== "number" && c.t.length > this.L.wrapAt;
    x.alignment = { horizontal: typeof c.v === "number" ? "center" : "left", vertical: "middle", wrapText: long, indent: typeof c.v === "number" ? 0 : 1 };
    if (long) this.wrapped.add(r);
    this.width(col, c.t);
  }

  head(r: number, labels: string[]) {
    labels.forEach((l, i) => {
      const x = this.ws.getCell(r, i + 1);
      x.value = l;
      x.font = { bold: true, size: this.L.size, color: { argb: argb(this.L.headInk) } };
      x.fill = solid(this.L.brand);
      x.border = boxed;
      x.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      this.width(i + 1, l.slice(0, 22));
    });
    this.ws.getRow(r).height = this.L.headHeight;
  }

  table(v: TableView) {
    if (v.title) this.heading(v.title);
    // a column's detail line (the SOI under the MO) goes in its own column beside it
    const cols: { c: ColumnView; k: number; sub: boolean }[] = [];
    v.columns.forEach((c, k) => { if (c.screenOnly) return; cols.push({ c, k, sub: false }); if (v.rows.some((r) => r.cells[k].s)) cols.push({ c, k, sub: true }); });
    const head = this.row;
    this.head(head, cols.map(({ c, sub }) => (sub ? `${c.label} · detail` : c.label)));
    cols.forEach(({ c, sub }, i) => { if (c.width && !sub) this.fixed[i + 1] = Math.max(this.fixed[i + 1] ?? 0, c.width); });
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
      this.bodyRows.push({ r: this.row, compact: v.density === "compact" });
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
        x.border = { ...boxed, top: ruleOf(this.L.brand) };
      });
      this.row++;
    }
    this.row++;
  }

  /** Tiles as cards side by side: the label over the figure over its detail, each card boxed under a green rule. */
  /** (The screen's separate cards and joined strip are one row of boxed tiles here: the sheet's columns are its tables'.) */
  tiles(items: TileView[]) {
    const r = this.row;
    items.forEach((t, i) => {
      const col = i + 1;
      const accent = t.accent ? accentHex(this.L, t.accent) : this.L.brand;
      const label = this.ws.getCell(r, col);
      label.value = t.label;
      label.font = { bold: true, size: this.L.size - 1, color: { argb: argb(this.L.brandDark) } };
      label.fill = solid(this.L.band);
      label.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      this.cell(r + 1, col, { v: t.v, t: t.t, ...(t.h ? { h: t.h } : {}), n: t.n }, t.format);
      const v = this.ws.getCell(r + 1, col);
      v.font = { ...v.font, bold: true, size: this.L.tileSize, ...(t.n ? {} : { color: { argb: argb(INK) } }) };
      v.alignment = { horizontal: "center", vertical: "middle" };
      const detail = [t.sub, t.alert].filter(Boolean).join(" · ");
      const s = this.ws.getCell(r + 2, col);
      s.value = detail || null;
      s.font = { size: this.L.size - 1, color: { argb: argb(t.alert ? "9C2006" : MUTED) } };
      s.alignment = { horizontal: "center", vertical: "top", wrapText: true };
      label.border = { left: rule, right: rule, top: ruleOf(accent) };
      v.border = { left: rule, right: rule };
      v.fill = solid("FFFFFF");
      s.border = { left: rule, right: rule, bottom: rule };
      this.widths[col] = Math.max(this.widths[col] ?? 8, 18);
    });
    this.ws.getRow(r).height = 28;
    this.ws.getRow(r + 1).height = Math.max(24, this.L.tileSize * 1.6);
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
        const own = v.colors?.[i - 1];
        series.push({ col: columnLetter(i + 1), nameRow, kind, color: own ? accentHex(this.L, own, ch.line) : this.L.series[(i - 1) % this.L.series.length] });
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
          t.font = { ...t.font, bold: true, ...(c.line && isProductLine(c.line) ? { color: { argb: argb(this.L.lines[c.line]) } } : {}) };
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
      case "notes": {
        // the day's checks: a small table, the level in its colour, the area, the finding across the sheet (wrapped)
        if (!v.items.length) {
          if (v.empty) { const x = this.ws.getCell(this.row++, 1); x.value = `✓ ${v.empty}`; x.font = { bold: true, size: 10, color: { argb: argb(TONE_INK.ok!) } }; this.row++; }
          return;
        }
        const badge = v.items.some((n) => n.b), lead = v.items.some((n) => n.lead), at = 1 + (badge ? 1 : 0) + (lead ? 1 : 0);
        this.head(this.row, [...(badge ? ["Level"] : []), ...(lead ? ["About"] : []), "Finding"]);
        this.ws.getRow(this.row).height = 22;
        this.spreads.push({ r: this.row++, col: at, text: "" });
        v.items.forEach((n, k) => {
          const r = this.row++;
          if (badge) {
            this.cell(r, 1, { v: n.b ?? null, t: n.b ?? "", n: n.n }, "text");
            const fill = LEVEL_FILL[n.n]; if (fill) this.ws.getCell(r, 1).fill = solid(fill);
          }
          if (lead) { this.cell(r, badge ? 2 : 1, { v: n.lead ?? null, t: n.lead ?? "" }, "text", k % 2 === 1); const x = this.ws.getCell(r, badge ? 2 : 1); x.font = { ...x.font, bold: true }; }
          this.cell(r, at, { v: n.t, t: n.t, ...(n.h ? { h: n.h } : {}) }, "text", k % 2 === 1);
          const x = this.ws.getCell(r, at);
          x.font = { size: 10, color: { argb: argb(INK) } };
          x.alignment = { horizontal: "left", vertical: "middle", wrapText: true, indent: 1 };
          this.widths[at] = Math.max(this.widths[at] ?? 8, 12); // its width comes from the columns it spreads over
          this.spreads.push({ r, col: at, text: n.t });
        });
        this.row++;
        return;
      }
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
        if (b.kind === "section") x.border = { bottom: ruleOf(b.accent ?? this.L.brand) };
        else x.fill = solid(b.kind === "title" ? this.L.brand : this.L.band);
      }
    this.widths.forEach((wd, i) => { if (i > 0) this.ws.getColumn(i).width = this.fixed[i] ?? Math.max(wd, i === 1 ? 16 : 9); });
    this.fixed.forEach((wd, i) => { if (i > 0 && wd) this.ws.getColumn(i).width = wd; });
    for (const sp of this.spreads) {
      const to = Math.max(last, sp.col), room = Array.from({ length: to - sp.col + 1 }, (_, k) => this.ws.getColumn(sp.col + k).width ?? 9).reduce((a, b) => a + b, 0);
      if (to > sp.col) this.ws.mergeCells(sp.r, sp.col, sp.r, to);
      if (sp.text) this.ws.getRow(sp.r).height = Math.max(this.L.rowHeight, Math.ceil(sp.text.length / Math.max(20, room * 1.05)) * (this.L.size + 3) + 5);
    }
    for (const b of this.bodyRows) if (!this.wrapped.has(b.r)) this.ws.getRow(b.r).height = b.compact ? Math.max(12, this.L.rowHeight - 3) : this.L.rowHeight;
    // one font on every cell
    this.ws.eachRow((row) => row.eachCell((c) => { if (!c.font?.name) c.font = { ...c.font, name: this.L.font }; }));
    this.ws.headerFooter.oddFooter = `&L&8ATC Production Control&C&8${title.replace(/&/g, "&&")}&R&8Page &P of &N`;
    this.ws.pageSetup.printTitlesRow = "1:2";
  }
}

/** The report's file: a sheet per page, the charts Excel's own, the drills inside the file. `base` = the app's address,
 *  for the figures' links to its screens; `slug` = the report's word, which names its own pages in a link. */
export async function reportWorkbookOf(a: { title: string; slug: string; scope: string; filters: string; pages: readonly BookPage[]; base: string; madeAt: Date; by: string | null; look?: ReportLook }): Promise<Uint8Array> {
  const look = excelLookOf(a.look);
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATC Production Control";
  wb.created = a.madeAt;
  const book = new Book(a.base, a.slug, look), used = new Set<string>(), charts = new Map<string, NativeChart[]>();
  const names = a.pages.map((p) => sheetName(p.title, used));
  a.pages.forEach((p, i) => book.sheets.set(p.id, names[i]));
  a.pages.forEach((p, i) => {
    const ws = wb.addWorksheet(names[i], {
      views: [{ state: "frozen", ySplit: 2, showGridLines: false }],
      properties: { tabColor: { argb: argb(i === 0 ? look.brand : "9CA3AF") } },
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 } },
    });
    const w = new SheetWriter(ws, book, p.id);
    const title = `${a.title}${a.pages.length > 1 ? ` · ${p.title}` : ""} — ${a.scope}`;
    w.title(title, `${a.filters} · made ${formatDateTime(a.madeAt)}${a.by ? ` by ${a.by}` : ""} · ATC Production Control`);
    for (const s of p.sections) {
      if (s.title) w.section(s.title, s.note, s.accent ? accentHex(look, s.accent) : undefined);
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
