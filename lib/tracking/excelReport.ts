// The report as an Excel file: the same file the planning sheet made (Code.gs makeReportFile_ + Excel.gs, Beda 09-12
// 13:07 'a report out of the app, the same form, as Excel'; the button sits on the Dashboard only, card 13:37).
// The file is the sheet's own export, cleaned once (data/tracking/report-template.xlsx; its maker script is gone, H5 S7) with the
// app's numbers written in: the same tabs, look, charts and pickers. As on the sheet, the report tabs are INDEX formulas
// over a hidden store ('Report Rows' + 'Report Index') holding every recorded day of the report month x every shift, plus
// the month's Dashboard, so the day / shift / month pickers work in Excel with nothing running (rsFormula_, xlStore_).
// Those formulas read the store through the workbook's names, so each stays short and the file light (#616).
// Details and the TX / MB / LV Plan tabs hold the newest day's values; the Search tab is rebuilt over the new rows.
// The xlsx XML is edited in place (lib/tracking/xlsxSheet.ts): a library that rewrites the file would drop its charts.
import JSZip from "jszip";
import { ENG, type Cell, type Dash, type DashRaw, type DayRaw, type Grid, type PlanCols, type TrackInputs, type TrackOutput } from "./engine";
import { SHIFTS, dayText } from "./days";
import { XSheet, xmlCellText, colName, colNum, esc, sharedStrings, sharedXml, textXml, unesc, type XCell } from "./xlsxSheet";

/** 'Dec-2026': the month a day belongs to (the engine's). */
export const monthLabel = (d: number): string => ENG.monthLabel(d);
const SHIFT_NAMES = SHIFTS.map((s) => s.engine);
const RS_W = 26;
const NO_MONTH = "Month: —";

// Report.gs RS_VIEWS_: the order matters, a view's lookup row in 'Report Index' G:J is its place here (+2).
interface RsView { part: string; tab?: string; sh?: string | null; dy?: string; r0: number; c0: number; w: number; fixed?: number; dash?: boolean }
const V = (part: string, tab?: string, sh?: string | null, r0 = 0, c0 = 1, w = 0, x: Partial<RsView> = {}): RsView => ({ part, tab, sh, r0, c0, w, ...x });
const RS_VIEWS: RsView[] = [
  V("DR", "Daily Report", "I1", 12, 1, 26), V("DRS", "Daily Report", "I1", 6, 3, 7, { fixed: 5 }),
  V("MS"), V("MST"), // gone tabs keep their place
  V("MC", "Machine Logs", "B2", 4, 1, 10), V("MCT", "Machine Logs", "B2", 2, 5, 1, { fixed: 1 }), // MC: 10 wide in the file (its empty col K goes)
  V("MT", "MTR", "B2", 4, 1, 11), V("MTT", "MTR", "B2", 2, 5, 1, { fixed: 1 }),
  V("DASH", "Dashboard", "B2", 1, 1, 22, { dash: true }),
  V("PR"), V("SO"), V("SOT"),
  V("DL", "Delayed MOs", null, 4, 1, 17), V("DLT", "Delayed MOs", null, 2, 5, 1, { fixed: 1 }),
  V("DMI", "MO Items", "I1", 3, 1, 26),
  V("PG"), V("PGT"), // Paper gaps: not in the file
  V("PC", "Pieces", null, 4, 1, 14), V("PCT", "Pieces", null, 2, 5, 1, { fixed: 1 }),
  V("SR", "Sources", "B2", 4, 1, 12), V("SRT", "Sources", "B2", 2, 5, 1, { fixed: 1 }),
];
// the parts the file stores (Excel.gs XL_TABS_), the views whose store holds links (Report.gs RS_LINKED_)
const ST_PARTS = ["DASH", "DR", "DRS", "MC", "MCT", "DL", "DLT", "MT", "MTT", "DMI", "PC", "PCT", "SR", "SRT"];
const LINKED = new Set(["DR", "DMI", "PC", "DL", "SR"]);
const WHOLE_DAY = new Set(RS_VIEWS.filter((v) => v.sh === null).map((v) => v.part));
const LINK = '=HYPERLINK("#gid=';

// ---------- the blocks of one computed report (Report.gs rsParts_, rsDashGrid_) ----------

type Sep = { r0: number; n: number; cols: number[] };
function flagged(b: { body: Grid; seps: Sep[] }): Grid {
  const body = b.body.map((r) => { const x = r.slice(0, RS_W - 1); while (x.length < RS_W - 1) x.push(""); x.push(""); return x; });
  for (const s of b.seps) { // flag column Z = the section's column layout (the tints); headers centred, one word per cell
    const c = s.cols, n = c.length, flag = c.join("-");
    for (let i = s.r0; i < s.r0 + s.n && i < body.length; i++) body[i][RS_W - 1] = flag;
    if (n < 3 || !body[s.r0]) continue;
    for (const g of [[c[n - 3], c[n - 2]], [c[n - 2], c[n - 1]]]) {
      const row = body[s.r0], mid = Math.floor((g[0] + g[1] - 1) / 2);
      if (mid !== g[0] && row[g[0]] !== "" && row[mid] === "") { row[mid] = row[g[0]]; row[g[0]] = ""; }
      const ws = String(row[mid]).split(" "), st = mid - Math.floor((ws.length - 1) / 2);
      if (ws.length > 1 && st >= g[0] && st + ws.length <= g[1] && ws.every((_, k) => st + k === mid || row[st + k] === "")) ws.forEach((x, k) => { row[st + k] = x; });
    }
  }
  return body;
}

function dashGrid(d: Dash | null | undefined): Grid {
  const g: Cell[][] = [];
  const at = (r: number, c: number, v: Cell) => { while (g.length < r) g.push([]); const row = g[r - 1]; while (row.length < c) row.push(""); row[c - 1] = v; };
  if (d?.blocks) {
    at(2, 7, d.top);
    for (const b of d.blocks) b[2].forEach((row, i) => row.forEach((v, j) => at(b[0] + i, b[1] + j, v)));
  }
  return g.map((r) => { const x = r.slice(0, 22); while (x.length < 22) x.push(""); return x; });
}

export function reportParts(rep: TrackOutput): Record<string, Grid> {
  const p: Record<string, Grid> = {};
  p.DR = flagged(rep.dr);
  if (rep.dr.mo) p.DMI = flagged(rep.dr.mo);
  p.DRS = rep.dr.summary;
  p.MC = rep.mc.rows; p.MCT = [[rep.mc.top]];
  p.MT = rep.mtr.rows; p.MTT = [[rep.mtr.top]];
  p.DASH = dashGrid(rep.dash);
  if (rep.dl) { p.DL = rep.dl.rows; p.DLT = [[rep.dl.top]]; }
  if (rep.pcs) { p.PC = rep.pcs.rows; p.PCT = [[rep.pcs.top]]; }
  if (rep.src) { p.SR = rep.src.rows; p.SRT = [[rep.src.top]]; }
  return p;
}

// ---------- links: the engine's '=HYPERLINK("#gid=…&range=B5:L13","text")' as a link to the tab by name ----------

const GID_TAB: Record<number, string> = { [ENG.DET_GID]: "Details", [ENG.PCS_GID]: "Pieces", [ENG.SRC_GID]: "Sources" };
// Only a link exactly as the engine builds one becomes a formula: '=HYPERLINK("#gid=<n>&range=<A1>[:<A1>]",' then a
// number, or a text in quotes (its quotes doubled, its line breaks as "&CHAR(10)&"), then ')'. Any other text, a remark
// typed into a plan that starts the same way included, is written as the text it is (audit SEC-12).
const LINK_RE = /^=HYPERLINK\("#gid=\d+&range=[A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?",(?:"(?:[^"]|"")*"(?:&CHAR\(10\)&"(?:[^"]|"")*")*|-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\)$/;
export const isLink = (v: unknown): v is string => typeof v === "string" && v.startsWith(LINK) && LINK_RE.test(v);
/** The text (or number) a link shows. */
export function linkShown(v: string): XCell {
  const t = /","((?:[^"]|""|"&CHAR\(10\)&")*)"\)$/.exec(v);
  if (t) return t[1].split('"&CHAR(10)&"').map((x) => x.replace(/""/g, '"')).join("\n");
  const n = /,\s*(-?[\d.]+)\)$/.exec(v);
  return n ? Number(n[1]) : v;
}
const linkFormula = (v: string) => v.replace(/#gid=(\d+)&range=/, (m, g) => (GID_TAB[+g] ? `#${GID_TAB[+g]}!` : m));
/** Where a link goes: '#Details!B5:L13' (a tab the file does not know: Pieces, as the sheet's view formula did). */
function linkTarget(v: string): string {
  const [, gid, range] = /^=HYPERLINK\("#gid=(\d+)&range=([^"]*)"/.exec(v)!;
  return `#${GID_TAB[+gid] ?? "Pieces"}!${range}`;
}

// ---------- the inputs of the file: every recorded day of the report month x every shift ----------

/** One day x shift of the file: its blocks and the Dashboard numbers its month is summed from (not the whole engine
 *  result: a month of them would hold hundreds of MB). */
export interface BookRun { day: number; shift: string; parts: Record<string, Grid>; dashRaw: DashRaw; failed: number; checks: number }
export const bookRun = (day: number, shift: string, out: TrackOutput): BookRun => {
  const { checks } = out.result;
  return { day, shift, parts: reportParts(out), dashRaw: out.dash.raw, failed: checks.filter((c) => !c.ok).length, checks: checks.length };
};

/** The consistency check of every day x shift in the file, as the sheet's file (Report.gs checkRows_): each run's own
 *  check, then the day chain per shift. True when one of them failed: the file's name then says so (Code.gs). */
export function bookCheckFailed(runs: BookRun[]): boolean {
  if (runs.some((r) => r.failed > 0)) return true;
  const byShift = new Map<string, DayRaw[]>();
  for (const r of runs) if (r.dashRaw) byShift.set(r.shift, [...(byShift.get(r.shift) ?? []), { rd: r.day, raw: r.dashRaw }]);
  return [...byShift.values()].some((raws) => ENG.chainCheck(raws).some((row) => row[1] !== "OK"));
}
interface Entry { base: string; shift: string; month?: boolean; ps: Record<string, Grid> }

/** The store's entries (days newest first, each with its three shifts; then the months' Dashboards, as Code.gs, unless
 *  `withMonths` is off: a file of one day has no month to sum). */
function bookEntries(runs: BookRun[], allDays: number[], withMonths = true): { entries: Entry[]; days: number[]; months: string[] } {
  const rd = runs[0].day, lb = ENG.monthLabel(rd), entries: Entry[] = [], raws: Record<string, DayRaw[]> = {}, days: number[] = [];
  for (const r of runs) {
    if (!days.includes(r.day)) days.push(r.day);
    entries.push({ base: dayText(r.day), shift: r.shift, ps: r.parts });
    (raws[r.shift] ??= []).push({ rd: r.day, raw: r.dashRaw });
  }
  const own = new Set(allDays.map((d) => ENG.monthLabel(d)));
  const months = withMonths ? ENG.monthsSort([lb, ...ENG.planMonths(runs[0].dashRaw).filter((pm) => !own.has(pm))]) : [];
  for (const sh of SHIFT_NAMES) for (const pm of months) {
    const md = raws[sh]?.length ? ENG.monthDash(raws[sh], pm) : null;
    if (md) entries.push({ base: pm, shift: sh, month: true, ps: { DASH: dashGrid(md) } });
  }
  return { entries, days, months };
}

// ---------- the workbook ----------

class Book {
  zip: JSZip; sst: string[] = []; part: Record<string, string> = {}; open = new Map<string, XSheet>();
  /** The texts this file adds to the shared strings (the store's), each once, and how many cells use them. */
  private added = new Map<string, number>(); private addedRefs = 0; private ss = "";
  constructor(zip: JSZip) { this.zip = zip; }
  async init() {
    const t = (p: string) => this.zip.file(p)!.async("string");
    const [wb, rels, ss] = await Promise.all([t("xl/workbook.xml"), t("xl/_rels/workbook.xml.rels"), this.zip.file("xl/sharedStrings.xml")?.async("string") ?? ""]);
    this.ss = ss;
    const target = Object.fromEntries([...rels.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
    for (const m of wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) this.part[unesc(m[1])] = "xl/" + target[m[2]].replace(/^\/?xl\//, "");
    this.sst = sharedStrings(ss);
  }
  has(tab: string) { return !!this.part[tab]; }
  async sheet(tab: string): Promise<XSheet> {
    let s = this.open.get(tab);
    if (!s) { s = new XSheet(await this.zip.file(this.part[tab])!.async("string")); this.open.set(tab, s); }
    return s;
  }
  text(s: XSheet, r: number, c: number) { return xmlCellText(s.cell(r, c), this.sst); }
  /** A text cell kept once in the shared strings: the store repeats the same texts (MOs, parts, marks) on every day. */
  sharedText(s: XSheet, r: number, c: number, t: string) {
    let i = this.added.get(t);
    if (i === undefined) { i = this.sst.length; this.sst.push(t); this.added.set(t, i); }
    this.addedRefs++;
    s.row(r).cells.set(c, sharedXml(colName(c) + r, i));
  }
  save() {
    for (const [tab, s] of this.open) this.zip.file(this.part[tab], s.toXml());
    if (!this.added.size) return;
    const si = [...this.added.keys()].map((t) => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join("");
    this.zip.file("xl/sharedStrings.xml", this.ss
      .replace(/(<sst\b[^>]*?\scount=")(\d+)"/, (_, a: string, n: string) => `${a}${+n + this.addedRefs}"`)
      .replace(/(<sst\b[^>]*?\suniqueCount=")\d+"/, `$1${this.sst.length}"`)
      .replace("</sst>", si + "</sst>"));
  }
}

/** A value at a cell: a link becomes its formula, text stays text (never read as a formula), '' empties the cell. */
/** A template row's look: its row attributes and the styles of `w` cells from column `c0`. */
type RowLook = { attrs: string; st: string[] };
function rowLook(s: XSheet, r: number, c0: number, w: number): RowLook {
  return { attrs: s.rows.get(r)?.attrs ?? "", st: Array.from({ length: w }, (_, j) => s.styleAt(r, c0 + j)) };
}

function put(s: XSheet, r: number, c: number, v: Cell | null | undefined, style?: string) {
  const st = style ?? s.styleAt(r, c);
  if (isLink(v)) s.setFormula(r, c, linkFormula(v), linkShown(v), st);
  else if (typeof v === "number" || typeof v === "boolean") s.set(r, c, v, st);
  else s.row(r).cells.set(c, textXml(colName(c) + r, v == null ? "" : String(v), st));
}

/** Conditional formats (and the like) that run to a view's last row: they follow it when the view grows. */
function extendRanges(tail: string, from: number, to: number): string {
  if (to <= from) return tail;
  return tail.replace(/(<conditionalFormatting [^>]*sqref=")([^"]*)"/g, (_, a: string, sq: string) =>
    a + sq.replace(/([A-Z]+)(\d+):([A-Z]+)(\d+)/g, (m, c1, r1, c2, r2) => (+r2 >= from && +r2 < to ? `${c1}${r1}:${c2}${to}` : m)) + '"');
}

function mergedHidden(tail: string): Set<string> {
  const out = new Set<string>();
  for (const m of tail.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g)) {
    const c1 = colNum(m[1]), r1 = +m[2], c2 = colNum(m[3]), r2 = +m[4];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) out.add(`${r},${c}`);
  }
  return out;
}

// The workbook's names: the store's values and links, each view's block (Report Index I / J of its row) and the Search
// tab's query. Every view and search formula reads them by name, so each is short: the file's size is mostly its
// formulas, written once per cell (#584), and the names keep it light (#616).
const STORE_VALUES = "RptValues", STORE_LINKS = "RptLinks", FIND_TEXT = "SearchFor";
const viewName = (v: RsView, what: "At" | "N") => `View${v.part}${what}`;
/** A view's cell in 'Report Index' (its row = its place in RS_VIEWS + 2): I its block's first store row, J its length. */
const indexCell = (col: "I" | "J", i: number) => `'Report Index'!$${col}$${i + 2}`;
function workbookNames(): string {
  const n = (name: string, ref: string) => `<definedName name="${name}">${esc(ref)}</definedName>`;
  return [
    n(STORE_VALUES, `'Report Rows'!$B:$${colName(RS_W + 1)}`), n(STORE_LINKS, `'Report Rows'!$${colName(RS_W + 2)}:$${colName(2 * RS_W + 1)}`),
    n(FIND_TEXT, "Search!$C$4"),
    ...RS_VIEWS.flatMap((v, i) => (ST_PARTS.includes(v.part) ? [n(viewName(v, "At"), indexCell("I", i)), n(viewName(v, "N"), indexCell("J", i))] : [])),
  ].join("");
}

/** The view formula (Report.gs rsFormula_), the same text in every cell of the view: the store's value at the cell's
 *  place in the picked block, as a link where the store holds one (a linked view's links sit to the right of the values). */
export function viewFormula(v: RsView): string {
  const at = `${viewName(v, "At")}+ROW()-${v.r0},COLUMN()${v.c0 > 1 ? `-${v.c0 - 1}` : ""}`;
  const val = `INDEX(${STORE_VALUES},${at})`, link = `INDEX(${STORE_LINKS},${at})`;
  const cell = LINKED.has(v.part) ? `IF(${link}="",${val},HYPERLINK(${link},${val}))` : val;
  return `=IF(ROW()-${v.r0}>=${viewName(v, "N")},"",IF(${val}="","",${cell}))`;
}

const HELPERS = new Set(["Report Rows", "Report Index", "Lists", "Search Rows"]);
const XL_SEARCH_TABS = ["Daily Report", "MO Items", "Pieces", "Sources", "Details", "Machine Logs", "Delayed MOs", "MTR", "TX Plan", "MB Plan", "LV Plan"];
const XL_SEARCH_K = 50, SUB_ROWS = 400; // the sheet keeps 400 rows for the sub-items

export interface BookData {
  template: Uint8Array;
  inp: TrackInputs;
  /** Newest day first, each day with its three shifts (the newest day's whole day first). */
  runs: BookRun[];
  /** The engine's result for the newest day, whole day: Details and the plan tabs are its values. */
  newest: TrackOutput;
  /** Every recorded day (ENG.logDays), newest first. */
  allDays: number[];
  /** The months' Dashboards (the Dashboard's month picker); off for a file of one day (#785). Default on. */
  months?: boolean;
}

/** The report file (.xlsx bytes). */
export async function reportBook(d: BookData): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(d.template), book = new Book(zip);
  await book.init();
  const newest = d.newest, rd = d.runs[0].day, day = dayText(rd), shift0 = SHIFT_NAMES[0];
  const { entries, days, months } = bookEntries(d.runs, d.allDays, d.months ?? true);

  // the store: one block per entry x part (Excel.gs xlStore_)
  const store = new Map<string, { at: number; rows: Grid }>(), blocks: Record<string, Grid[]> = {};
  const rr = await book.sheet("Report Rows");
  rr.rows.clear();
  let next = 2;
  for (const o of entries) for (const p of ST_PARTS) {
    if (o.month && p !== "DASH") continue;
    if (WHOLE_DAY.has(p) && o.shift !== shift0) continue;
    const rows: Grid = o.ps[p]?.length ? o.ps[p] : [[""]], linked = LINKED.has(p);
    const key = `${o.base}|${o.shift}|${p}`;
    store.set(key, { at: next, rows }); (blocks[p] ??= []).push(rows);
    for (const r of rows) {
      for (let c = 0; c < RS_W; c++) {
        const v = r[c];
        if (v === "" || v === undefined || v === null) continue;
        if (linked && isLink(v)) { // a link: the text it shows, and its target to the right
          book.sharedText(rr, next, c + 2, String(linkShown(v)));
          book.sharedText(rr, next, c + 2 + RS_W, linkTarget(v));
        } else if (typeof v === "string") book.sharedText(rr, next, c + 2, v); // any other link text stays text
        else put(rr, next, c + 2, v, "");
      }
      next++;
    }
  }

  const ix = await book.sheet("Report Index");
  for (const [r, row] of ix.rows) if (r >= 2) for (const c of [1, 2, 3]) row.cells.delete(c);
  [...store].forEach(([k, b], n) => { put(ix, n + 2, 1, k, ""); ix.set(n + 2, 2, b.at, ""); ix.set(n + 2, 3, b.rows.length, ""); });
  const keyOf = (v: RsView) => `${day}|${shift0}|${v.part}`; // the picks the file opens on (newest day, whole day, no month)
  RS_VIEWS.forEach((v, i) => {
    if (!ST_PARTS.includes(v.part)) return;
    const k = keyOf(v), b = store.get(k), r = i + 2;
    ix.reshow(r, 8, k); ix.reshow(r, 9, b?.at ?? 0); ix.reshow(r, 10, b?.rows.length ?? 0);
  });

  // pickers: the lists, Daily Report I1 / N1 (every tab's pickers follow them), the Dashboard's month
  const dayList = days.map(dayText), monList = [NO_MONTH, ...months.map((m) => "Month: " + m)];
  const ls = await book.sheet("Lists");
  ls.rows.clear();
  for (let i = 0; i < Math.max(SHIFT_NAMES.length, dayList.length, monList.length); i++) {
    [SHIFT_NAMES[i], dayList[i], monList[i]].forEach((v, c) => { if (v) put(ls, i + 1, c + 1, v, ""); });
  }
  const dr = await book.sheet("Daily Report");
  put(dr, 1, 9, shift0); put(dr, 1, 14, day);
  const dash = await book.sheet("Dashboard");
  put(dash, 2, 5, NO_MONTH);

  // the views: formulas as far as the longest block of the file, the rest of the template's view emptied
  for (const [i, v] of RS_VIEWS.entries()) {
    if (!v.tab || !ST_PARTS.includes(v.part) || !book.has(v.tab)) continue;
    const s = await book.sheet(v.tab), f = viewFormula(v), mark = indexCell("J", i), ours = viewName(v, "N");
    const def = store.get(keyOf(v))?.rows;
    const shown = (r: number, c: number): XCell => {
      const k = r - v.r0, x = def && k < def.length ? def[k][c - v.c0] : "";
      if (x === "" || x === undefined || x === null) return "";
      return LINKED.has(v.part) && isLink(x) ? String(linkShown(x)) : (x as XCell);
    };
    const isView = (r: number, c: number) => { const x = s.cell(r, c); return !!x && (x.includes(mark) || x.includes(ours)); }; // the template's formula, or ours
    if (v.dash) {
      const hid = mergedHidden(s.tail), at = new Set<string>();
      for (const [r, row] of s.rows) for (const c of row.cells.keys()) if (isView(r, c)) at.add(`${r},${c}`);
      for (const b of blocks.DASH ?? []) b.forEach((row, k) => row.forEach((x, j) => {
        const r = k + 1, c = j + 1, cx = s.cell(r, c);
        if (x === "" || hid.has(`${r},${c}`) || (r === 2 && c <= 5) || (cx && /<f[ >]/.test(cx) && !isView(r, c))) return;
        at.add(`${r},${c}`);
      }));
      for (const rc of at) { const [r, c] = rc.split(",").map(Number); s.setFormula(r, c, f, shown(r, c)); }
      continue;
    }
    let last = v.r0 - 1;
    for (const [r] of s.rows) if (r >= v.r0 && r > last && isView(r, v.c0)) last = r;
    const mx = v.fixed ?? Math.max(1, ...(blocks[v.part] ?? []).map((b) => b.length));
    const end = v.r0 + mx - 1, ref = Math.max(last, v.r0);
    for (let r = last + 1; r <= end && last >= v.r0; r++) s.row(r).attrs = s.rows.get(last)!.attrs;
    s.fillFormula(v.r0, v.c0, end, v.c0 + v.w - 1, f, shown, (r, c) => s.styleAt(r <= last ? r : ref, c));
    for (let r = end + 1; r <= last; r++) for (let c = v.c0; c < v.c0 + v.w; c++) if (isView(r, c)) s.clear(r, c);
    s.tail = extendRanges(s.tail, last, end);
  }

  // Details: one page per MO, the newest day's values (D160); each row styled like the template's row of its kind
  if (book.has("Details") && newest.det) {
    const s = await book.sheet("Details"), last = s.maxRow, look = new Map<string, RowLook>();
    for (const r of [...s.rows.keys()].sort((a, b) => a - b)) {
      if (r < 4) continue;
      const tag = book.text(s, r, 1);
      if (tag && !look.has(tag)) look.set(tag, rowLook(s, r, 0, 15));
    }
    for (const r of [...s.rows.keys()]) if (r >= 4) s.rows.delete(r);
    const rows = newest.det.rows as Grid, fallback = look.get("R") ?? look.values().next().value;
    rows.forEach((row, k) => {
      const r = 4 + k, lk = look.get(String(row[0])) ?? fallback;
      s.row(r).attrs = lk?.attrs ?? "";
      for (let c = 1; c <= 14; c++) put(s, r, c, row[c - 1], lk?.st[c] ?? "");
    });
    put(s, 2, 5, String(newest.det.top ?? ""));
    s.tail = extendRanges(s.tail, last, 3 + rows.length);
  }

  // the plan tabs: the engine's values over the typed plan, the newest day (Code.gs plan loop, planValues_, subItems_)
  for (const line of ["TX", "MB", "LV"] as const) {
    const tab = `${line} Plan`;
    if (!book.has(tab)) continue;
    const s = await book.sheet(tab), P: PlanCols = newest.PLAN[line], po = newest.plans[line] ?? {}, pl = newest.planLinks[line] ?? {};
    const src = d.inp.plans[line] ?? [], fresh = alignPlan(book, s, P);
    const typed = (r: number, row: Cell[] | undefined) => {
      if (fresh.has(r)) { s.row(r).attrs = s.rows.get(4)?.attrs ?? ""; for (const c of s.rows.get(4)?.cells.keys() ?? []) put(s, r, c, "", s.styleAt(4, c)); }
      (row ?? []).forEach((v, c) => put(s, r, c + 1, v));
    };
    for (let i = 0; i < P.lastData - 3; i++) {
      const r = 4 + i;
      typed(r, src[3 + i]); // the order as typed on the plan, then the engine's values over it
      (po.grid?.[i] ?? []).forEach((v: Cell, j: number) => put(s, r, P.doneFrom + 1 + j, pl.grid?.[i]?.[j] || v));
      if (pl.mo?.[i]?.[0]) put(s, r, P.mo + 1, pl.mo[i][0]);
      if (line === "TX") {
        put(s, r, P.status! + 1, po.status?.[i]?.[0] ?? "");
        (po.sum?.[i] ?? []).forEach((v: Cell, j: number) => put(s, r, P.sumCol + 1 + j, v));
      } else {
        if (po.dk?.[i]) { put(s, r, P.qty + 2, po.dk[i][0]); put(s, r, P.qty + 3, po.dk[i][1]); }
        if (po.sum?.length && P.totRow >= 0) (po.sum[i] ?? []).forEach((v: Cell, j: number) => put(s, r, P.sumCol + 1 + j, v));
      }
    }
    if (line !== "TX" && P.totRow >= 0) {
      typed(P.totRow + 1, src[P.totRow]);
      (po.tot ?? []).forEach((v: Cell, j: number) => put(s, P.totRow + 1, P.totFrom! + 1 + j, v));
      if (po.sum?.length) (po.sumTot ?? []).forEach((v: Cell, j: number) => put(s, P.totRow + 1, P.sumCol + 1 + j, v));
    }
    if (line !== "TX" && po.sub?.start) subItems(book, s, po.sub.start, po.sub.rows as Grid);
    for (let c = 12; c >= 1; c--) { // the title says the day the plan cells stand at
      const t = book.text(s, 1, c);
      if (t) { if (/done up to /.test(t)) put(s, 1, c, t.replace(/done up to .*$/, "done up to " + dayText(d.allDays[0] ?? rd))); break; }
    }
  }

  await searchTabs(book);

  // every picker formula (='Daily Report'!I1 / N1) shows the day + shift the file opens on
  for (const [tab, s] of book.open) {
    if (HELPERS.has(tab)) continue;
    for (const row of s.rows.values()) for (const [c, x] of row.cells) {
      const m = x.includes("'Daily Report'!") && /<f>'Daily Report'!\$?([IN])\$?1<\/f>/.exec(x);
      if (m) s.reshow(row.r, c, m[1] === "I" ? shift0 : day);
    }
  }
  for (const v of RS_VIEWS) { // the lists' lengths in the pickers' drop-downs
    if (!v.tab || !book.has(v.tab)) continue;
    const s = await book.sheet(v.tab);
    s.tail = s.tail.replace(/Lists!\$B\$1:\$B\$\d+/g, `Lists!$B$1:$B$${Math.max(1, dayList.length)}`).replace(/Lists!\$C\$1:\$C\$\d+/g, `Lists!$C$1:$C$${monList.length}`);
  }

  book.save();
  const names = workbookNames(), wb = (await zip.file("xl/workbook.xml")!.async("string"))
    .replace(/<calcPr[^>]*\/>/, '<calcPr fullCalcOnLoad="1"/>')
    .replace(/<\/definedNames>|(?=<calcPr)/, (m) => (m ? names + m : `<definedNames>${names}</definedNames>`));
  zip.file("xl/workbook.xml", wb);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

/** The template's plan rows made to fit the plan now: when orders were added or taken off since the template was made,
 *  the rows under the orders (TOT, sub-items) move with them, ranges and merges too. Returns the new order rows. */
function alignPlan(book: Book, s: XSheet, P: PlanCols): Set<number> {
  let from: number, delta: number;
  if (P.totRow >= 0) { // MB / LV: the TOT row is the one merged over A:E
    const tot = [...s.tail.matchAll(/<mergeCell ref="A(\d+):E\1"\/>/g)].map((m) => +m[1]).find((r) => r > 3);
    if (!tot) return new Set();
    from = tot; delta = P.totRow + 1 - tot;
  } else { // TX: the orders run to the last row with a key
    let last = 3;
    for (const r of s.rows.keys()) if (r > last && book.text(s, r, P.key + 1)) last = r;
    from = last + 1; delta = P.lastData - last;
  }
  s.shiftRows(from, delta);
  return new Set(Array.from({ length: Math.max(0, delta) }, (_, k) => from + k));
}

const SUB_TITLE = "SUB-ITEMS PER MO";
/** MB / LV sub-items under the plan (Code.gs subItems_): each row styled like the template's row of its kind. */
function subItems(book: Book, s: XSheet, start: number, rows: Grid) {
  const C0 = 5, W = 11, hid = mergedHidden(s.tail), merged = (r: number) => hid.has(`${r},${C0 + 3}`);
  // the template's own rows, read by their shape: T the title, M an MO band (G:O merged), H its header, R its items, E a gap
  const t0 = [...s.rows.keys()].find((r) => book.text(s, r, C0) === SUB_TITLE) ?? start;
  const look: Record<string, number> = { T: t0 };
  for (let r = t0 + 1; r < t0 + SUB_ROWS; r++) {
    if (merged(r)) { look.M ??= r; look.H ??= r + 1; look.R ??= r + 2; continue; }
    if (look.M && r > look.M + 1 && !s.cell(r, C0)?.match(/<v>|<is>/)) { look.E ??= r; break; }
  }
  const ex: Record<string, RowLook> = Object.fromEntries(Object.entries(look).map(([t, r]) => [t, rowLook(s, r, C0, W)]));
  const top = Math.min(start, t0); // the block is the last thing on the tab: written again from its first row down
  for (const r of [...s.rows.keys()]) if (r >= top) s.rows.delete(r);
  const adds: string[] = [];
  rows.forEach((row, i) => {
    const r = start + i, tag = String(row[0]), e = ex[tag] ?? ex.E ?? ex.R;
    s.row(r).attrs = e?.attrs ?? "";
    for (let j = 0; j < W; j++) put(s, r, C0 + j, row[j + 1] ?? "", e?.st[j] ?? "");
    if (tag === "M") adds.push(`<mergeCell ref="G${r}:O${r}"/>`);
  });
  s.tail = s.tail.replace(/<mergeCell ref="G(\d+):O\1"\/>/g, (m, r) => (+r >= top ? "" : m)).replace("</mergeCells>", adds.join("") + "</mergeCells>");
  s.recountMerges();
}

/** The Search tab over the file's rows (Code.gs xlSearch_): a hidden helper counts the matching rows of each tab. */
async function searchTabs(book: Book) {
  if (!book.has("Search") || !book.has("Search Rows")) return;
  const tabs = XL_SEARCH_TABS.filter((n) => book.has(n)), s = await book.sheet("Search"), hp = await book.sheet("Search Rows"), R0 = 8;
  hp.rows.clear();
  for (const [i, n] of tabs.entries()) {
    const sh = await book.sheet(n), N = Math.max(sh.maxRow, 2);
    const cols = Math.max(...[...sh.head.matchAll(/<col [^>]*max="(\d+)"/g)].map((m) => +m[1]), 2), C = Math.min(cols, 14);
    const q = `'${n.replace(/'/g, "''")}'!`, hc = colName(i + 1), last = colName(Math.max(C, 2)), cc = 2 + i;
    hp.set(1, i + 1, 0, "");
    for (let r = 2; r <= N + 1; r++) { // the rows found so far, + 1 when a cell of the tab's row r - 1 holds the text
      hp.setFormula(r, i + 1, `IF(${FIND_TEXT}="",0,${hc}${r - 1}+(SUMPRODUCT(--ISNUMBER(SEARCH(${FIND_TEXT},${q}A${r - 1}:${last}${r - 1})))>0))`, 0, "");
    }
    const tot = `'Search Rows'!$${hc}$${N + 1}`, col = `'Search Rows'!$${hc}$1:$${hc}$${N + 1}`;
    s.setFormula(7, cc, `IF($C$4="","",${tot})`, "");
    for (let k = 1; k <= XL_SEARCH_K; k++) {
      const rr = `(MATCH(${k},${col},0)-1)`;
      const txt = [2, 3, 4].filter((x) => x <= C).map((x) => `INDEX(${q}$${colName(x)}$1:$${colName(x)}$${N},${rr})`).join('&"  "&');
      s.setFormula(R0 + k - 1, cc, `IF(OR($C$4="",${k}>${tot}),"",HYPERLINK("#${q}B"&${rr}&":${last}"&${rr},"row "&${rr}&"   "&LEFT(TRIM(${txt}),48)))`, "");
    }
  }
}
