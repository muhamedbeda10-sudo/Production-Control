import "server-only";
import ExcelJS from "exceljs";
import { addNativeCharts, type NativeChart, type NativeSeries } from "@/lib/excel/nativeCharts";
import { columnLetter } from "@/lib/domain/sheetStyle";
import { formatDateTime } from "@/lib/domain/format";
import type { BlockView, Cell, CellTone, ChartView, ColumnView, TableView } from "@/lib/domain/reports/run";
import type { Format } from "@/lib/domain/reports/spec";
import type { SectionView } from "./view";

// A report's Excel file (ADR 0107, #802; Beda 15-12): one sheet per page, written from the same views the screen draws,
// so the file holds what the tab shows (every row of a table, not only its first page). Each section under its title;
// a table with its heads, numbers as numbers in the app's formats, its colours and every figure's link (to the screen
// behind it); a chart as its figures and Excel's own chart over them (bar, line, area, combo, pie), the other forms as
// their toned table. House look: ATC green heads, thin rules, a title band with the report's filters.

const BRAND = "1A8150", HEAD_INK = "FFFFFF", RULE = "D1D5DB", MUTED = "6B7280", BAND = "F3F4F6";
const SERIES = ["1A8150", "2A78D6", "EB6834", "4A3AA7", "EDA100", "E87BA4"];
const LINE_HEX: Record<string, string> = { TR: "1A8150", LV: "2A78D6", MB: "4A3AA7" };
const TONE_FILL: Partial<Record<CellTone, string>> = { "pct-0": "FBD9D3", "pct-1": "FDE5CF", "pct-2": "FFF2CC", "pct-3": "E6F0D8", "pct-4": "DCEFE4" };
const TONE_INK: Partial<Record<CellTone, string>> = { "pct-0": "9C2006", "pct-1": "9C2006", "pct-2": "7F6000", "pct-3": "136041", "pct-4": "136041", ok: "136041", bad: "9C2006", warn: "7F6000", muted: MUTED };
const BADGE_INK: Record<string, string> = { danger: "9C2006", success: "136041", info: "1D4ED8", warning: "7F6000", neutral: "374151" };
const NUM_FMT: Partial<Record<Format, string>> = { int: "#,##0", num: "#,##0.##", pct: "0%", hours: '0.0" h"', sign: "+#,##0;-#,##0;0", day: "ddd d mmm yyyy" };

const argb = (hex: string) => `FF${hex}`;
const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });
const rule: Partial<ExcelJS.Border> = { style: "thin", color: { argb: argb(RULE) } };
const boxed: Partial<ExcelJS.Borders> = { top: rule, bottom: rule, left: rule, right: rule };
/** An Excel sheet's name: at most 31 characters, none of \ / ? * [ ] :, unique in the file. */
const sheetName = (t: string, used: Set<string>) => {
  const base = t.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet";
  let n = base, k = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 28)} ${k++}`;
  used.add(n.toLowerCase());
  return n;
};

/** A page of the report as the file writes it. */
export interface BookPage { title: string; sections: SectionView[] }

class SheetWriter {
  row = 1;
  widths: number[] = [];
  charts: NativeChart[] = [];
  constructor(readonly ws: ExcelJS.Worksheet, readonly base: string) {}

  width(col: number, text: string) { this.widths[col] = Math.max(this.widths[col] ?? 8, Math.min(48, text.length + 2)); }

  heading(text: string, size: number, note?: string) {
    const c = this.ws.getCell(this.row, 1);
    c.value = text;
    c.font = { bold: true, size, color: { argb: argb(size > 13 ? "111827" : BRAND) } };
    this.ws.getRow(this.row).height = size > 13 ? 24 : 20;
    this.row++;
    if (note) { const n = this.ws.getCell(this.row, 1); n.value = note; n.font = { italic: true, size: 9, color: { argb: argb(MUTED) } }; this.row++; }
  }

  /** One figure in its format, its tone and its link. */
  cell(r: number, col: number, c: Cell, format: Format) {
    const x = this.ws.getCell(r, col);
    const empty = c.v === null || c.v === undefined || c.v === "";
    const url = c.h ? `${this.base}${c.h}` : null;
    if (empty) x.value = c.t === "—" ? null : c.t;
    else if (typeof c.v === "number") {
      x.value = url ? { formula: `HYPERLINK("${url.replace(/"/g, '""')}",${c.v})`, result: c.v } : c.v;
      if (NUM_FMT[format]) x.numFmt = NUM_FMT[format]!;
    } else if (format === "day" && typeof c.v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.v)) {
      x.value = new Date(`${c.v}T00:00:00Z`);
      x.numFmt = NUM_FMT.day!;
    } else x.value = url ? { text: c.t, hyperlink: url } : c.t;
    const ink = c.b ? BADGE_INK[c.b] : c.n ? TONE_INK[c.n] : url ? "1D4ED8" : undefined;
    x.font = { ...(ink ? { color: { argb: argb(ink) } } : {}), ...(c.b || c.n === "ok" || c.n === "bad" ? { bold: true } : {}), ...(url && !c.n && !c.b ? { underline: true } : {}) };
    if (c.n && TONE_FILL[c.n]) x.fill = solid(TONE_FILL[c.n]!);
    x.border = boxed;
    x.alignment = { horizontal: typeof c.v === "number" ? "center" : "left", vertical: "middle", wrapText: false, indent: typeof c.v === "number" ? 0 : 1 };
    this.width(col, c.t);
  }

  head(r: number, labels: string[]) {
    labels.forEach((l, i) => {
      const x = this.ws.getCell(r, i + 1);
      x.value = l;
      x.font = { bold: true, color: { argb: argb(HEAD_INK) } };
      x.fill = solid(BRAND);
      x.border = boxed;
      x.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      this.width(i + 1, l.slice(0, 22));
    });
    this.ws.getRow(r).height = 30;
  }

  table(v: TableView) {
    if (v.title) this.heading(v.title, 11);
    // a column's detail line (the SOI under the MO) goes in its own column beside it
    const cols: { c: ColumnView; k: number; sub: boolean }[] = [];
    v.columns.forEach((c, k) => { if (c.screenOnly) return; cols.push({ c, k, sub: false }); if (v.rows.some((r) => r.cells[k].s)) cols.push({ c, k, sub: true }); });
    this.head(this.row, cols.map(({ c, sub }) => (sub ? `${c.label} · detail` : c.label)));
    const top = ++this.row;
    if (!v.rows.length) { this.ws.getCell(this.row, 1).value = v.empty; this.ws.getCell(this.row, 1).font = { italic: true, color: { argb: argb(MUTED) } }; this.row++; }
    for (const r of v.rows) {
      cols.forEach(({ c, k, sub }, i) => {
        const cell = r.cells[k];
        if (sub) this.cell(this.row, i + 1, { v: cell.s ?? null, t: cell.s ?? "" }, "text");
        else this.cell(this.row, i + 1, cell, cell.f ?? c.format);
      });
      this.row++;
    }
    if (v.total) {
      cols.forEach(({ c, k, sub }, i) => {
        const t = v.total![k];
        this.cell(this.row, i + 1, sub ? { v: null, t: "" } : t, c.format);
        const x = this.ws.getCell(this.row, i + 1);
        x.font = { bold: true };
        x.fill = solid(BAND);
      });
      this.row++;
    }
    if (v.rows.length > 1) this.ws.autoFilter = this.ws.autoFilter ?? { from: { row: top - 1, column: 1 }, to: { row: top - 1 + v.rows.length, column: cols.length } };
    this.row++;
  }

  chart(v: ChartView) {
    for (const ch of v.charts) {
      const title = ch.title || v.title || "Chart";
      this.heading(title, 11);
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
      for (const d of data) {
        [...d, ...targets.map((t) => t.value)].forEach((x, i) => this.cell(this.row, i + 1, { v: x, t: x === null ? "" : String(x) }, typeof x === "number" ? ch.format : "text"));
        this.row++;
      }
      if (!v.native || !data.length) { this.row++; continue; }
      const series: NativeSeries[] = [];
      for (let i = 1; i < head.length; i++) {
        const kind = v.form === "line" ? "line" : v.form === "area" ? "area" : v.form === "combo" && series.length > 0 ? "line" : "bar";
        series.push({ col: columnLetter(i + 1), nameRow, kind, color: ch.line && LINE_HEX[ch.line] && i === 1 ? LINE_HEX[ch.line] : SERIES[(i - 1) % SERIES.length] });
      }
      targets.forEach((_, i) => series.push({ col: columnLetter(head.length + i + 1), nameRow, kind: "line", color: "111827", dashed: true }));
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
      case "tiles":
        this.head(this.row, ["Figure", "Value", "Detail"]); this.row++;
        for (const t of v.items) {
          this.cell(this.row, 1, { v: t.label, t: t.label }, "text");
          this.cell(this.row, 2, { v: t.v, t: t.t, ...(t.h ? { h: t.h } : {}), n: t.n }, t.format);
          this.cell(this.row, 3, { v: [t.sub, t.alert].filter(Boolean).join(" · ") || null, t: [t.sub, t.alert].filter(Boolean).join(" · "), ...(t.alert ? { n: "bad" as const } : {}) }, "text");
          this.row++;
        }
        this.row++;
        return;
      case "cards": {
        const stats = v.cards[0]?.stats.map((s) => s.label) ?? [], meters = v.cards[0]?.meters.map((m) => m.label) ?? [];
        this.head(this.row, ["", ...stats, ...meters, "Notes"]); this.row++;
        for (const c of v.cards) {
          this.cell(this.row, 1, { v: c.title, t: c.title, ...(c.h ? { h: c.h } : {}) }, "text");
          c.stats.forEach((s, i) => this.cell(this.row, 2 + i, { v: s.v, t: s.t, ...(s.h ? { h: s.h } : {}), n: s.n }, s.format));
          c.meters.forEach((m, i) => this.cell(this.row, 2 + stats.length + i, { v: m.v, t: m.t, ...(m.h ? { h: m.h } : {}) }, "pct"));
          const notes = [c.sub, c.badge?.t, ...c.notes, ...c.links.map((l) => l.t)].filter(Boolean).join(" · ");
          this.cell(this.row, 2 + stats.length + meters.length, { v: notes || null, t: notes }, "text");
          this.row++;
        }
        this.row++;
        return;
      }
      case "meters":
        this.head(this.row, ["", "Share", "Figures", "Detail"]); this.row++;
        for (const m of v.items) {
          this.cell(this.row, 1, { v: m.label, t: m.label, ...(m.h ? { h: m.h } : {}) }, "text");
          this.cell(this.row, 2, { v: m.v, t: m.t, n: m.n }, "pct");
          this.cell(this.row, 3, { v: m.text ?? null, t: m.text ?? "" }, "text");
          this.cell(this.row, 4, { v: m.sub ?? null, t: m.sub ?? "" }, "text");
          this.row++;
        }
        this.row++;
        return;
      case "notes":
        for (const n of v.items) { const x = this.ws.getCell(this.row++, 1); x.value = n.t; x.font = { size: 9, color: { argb: argb(MUTED) } }; }
        if (v.items.length) this.row++;
        return;
      case "text": {
        const x = this.ws.getCell(this.row, 1); x.value = v.t; x.alignment = { wrapText: false }; this.row += 2;
        return;
      }
    }
  }
}

/** The report's file: a sheet per page, the charts Excel's own. `base` = the app's address, for the figures' links. */
export async function reportWorkbookOf(a: { title: string; scope: string; filters: string; pages: readonly BookPage[]; base: string; madeAt: Date; by: string | null }): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATC Production Control";
  wb.created = a.madeAt;
  const used = new Set<string>(), charts = new Map<string, NativeChart[]>();
  for (const p of a.pages) {
    const name = sheetName(p.title, used);
    const ws = wb.addWorksheet(name, { views: [{ showGridLines: false }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    const w = new SheetWriter(ws, a.base);
    w.heading(`${a.title}${a.pages.length > 1 ? ` · ${p.title}` : ""} — ${a.scope}`, 16, `${a.filters} · made ${formatDateTime(a.madeAt)}${a.by ? ` by ${a.by}` : ""} · ATC Production Control`);
    w.row++;
    for (const s of p.sections) {
      if (s.title) w.heading(s.title, 13, s.note);
      if (s.failed.length) { const x = ws.getCell(w.row++, 1); x.value = `Could not be read: ${s.failed.join(", ")}`; x.font = { bold: true, color: { argb: argb("9C2006") } }; }
      for (const v of s.views) w.block(v);
    }
    w.widths.forEach((wd, i) => { if (i > 0) ws.getColumn(i).width = Math.max(wd, i === 1 ? 14 : 8); });
    charts.set(name, w.charts);
  }
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  return addNativeCharts(bytes, charts);
}
