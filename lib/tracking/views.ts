// The production report's screens (app cutover from the planning sheet, S2-S3): the same views the sheet's report tabs
// show, read off the engine's result as they are (one logic), drawn by the app. Pure: no database, no React.
//
// A view is rows whose first cell names the row's kind (S section, H header, R record…); the rest are its cells. A cell
// can be a link the sheet writes as =HYPERLINK("#gid=900119&range=B4:L76","21 units + 54 pcs"): a block of the Sources,
// Details or Pieces tab. The block's rows are its sheet rows less 4 (those tabs start their rows at sheet row 4).
import type { Cell, Grid, TrackInputs, TrackOutput } from "./engine";
import { delayedExtras } from "./paperChecks";

export type ViewId = "dashboard" | "tx-plan" | "mb-plan" | "lv-plan" | "daily" | "mo-items" | "sources" | "details" | "pieces" | "delayed" | "mtr" | "machines" | "attendance" | "gaps" | "search";

/** How a row is drawn. */
export type RowKind =
  | "section" // a band that opens a card: its title
  | "head" // column names
  | "group" // a band over column groups (TODAY | DONE TO DATE)
  | "title" // a block's title (Sources)
  | "how" // how the block was counted: one muted line
  | "note" // a muted line inside a block
  | "sub" // a sub-table's title inside a block
  | "mo" // an MO's own row: bold, a line above it
  | "row" // a record
  | "alt" // a record on the shaded band (every other MO)
  | "altFirst" // the first record of an MO on the shaded band
  | "first" // the first record of an MO
  | "dim" // a record shown grey (not key parts)
  | "warn" // a record that needs someone (paper gaps)
  | "total" // a total row
  | "kpiHead" // tiles: names (MTR)
  | "kpi" // tiles: figures (MTR)
  | "blank"; // space between blocks

export interface ViewDef {
  id: ViewId;
  /** Name in the view switch. */
  label: string;
  /** Name standing alone (page title, search). */
  full: string;
  /** One line under the title. */
  about: string;
  /** Whole day only: the sheet tab has no shift picker. */
  wholeDay: boolean;
  /** The columns shown: cells 1..cols (later cells hold keys the sheet hides). */
  cols: number;
  /** Side-by-side tables in one grid (Daily Report: departments | attendance): their cells [first, last], and how a
   *  row of that side is drawn where the row's tag speaks for the other side. */
  parts?: { cols: [number, number]; kindOf?: (cells: ParsedCell[]) => RowKind }[];
  /** Row kinds by tag; a tag not listed is a record. */
  kinds: Record<string, RowKind>;
}

const COMMON: Record<string, RowKind> = { S: "section", H: "head", E: "blank" };

/** The attendance tables beside the Daily Report's departments: their rows carry the departments' tags. */
function attendanceKind(cells: ParsedCell[]): RowKind {
  const first = cells[0]?.text ?? "";
  if (/^ATTENDANCE\b/.test(first)) return "section";
  if (first === "Department") return "head";
  if (first === "Total") return "total";
  return "row";
}

export const VIEWS: ViewDef[] = [
  { id: "dashboard", label: "Dashboard", full: "Production dashboard", about: "Plan status, the report day, done per stage, output vs target, component progress, delayed MOs", wholeDay: false, cols: 0, kinds: {} },
  { id: "tx-plan", label: "TX Plan", full: "TX plan", about: "Every transformer order with its plan and what each component has done at each stage, to date", wholeDay: true, cols: 0, kinds: {} },
  { id: "mb-plan", label: "MB Plan", full: "MB plan", about: "Every meter-box order: plan, done and left per part and stage, to date", wholeDay: true, cols: 0, kinds: {} },
  { id: "lv-plan", label: "LV Plan", full: "LV plan", about: "Every LV panel order (USS / PSS): plan, done and left per part and stage, to date", wholeDay: true, cols: 0, kinds: {} },
  { id: "daily", label: "Daily Report", full: "Daily report", about: "Each department's output by component and its attendance · tap a number for the records behind it", wholeDay: false, cols: 20, parts: [{ cols: [1, 11] }, { cols: [13, 20], kindOf: attendanceKind }],
    kinds: { ...COMMON, SA: "section", HA: "head", EA: "row", EZ: "total" } },
  { id: "mo-items", label: "MO Items", full: "MO items", about: "Every MO worked on the day: today's figures and done to date per component", wholeDay: false, cols: 17,
    kinds: { ...COMMON, G: "group", P: "first", Q: "row", p: "altFirst", q: "alt", Z: "total" } },
  { id: "sources", label: "Sources", full: "Sources", about: "The records behind each number of the Daily Report department tables", wholeDay: false, cols: 11,
    kinds: { T: "title", W: "how", H: "head", R: "row", N: "sub", K: "head", U: "row", G: "row", Q: "dim", E: "blank" } },
  { id: "details", label: "Details", full: "MO details", about: "One page per MO: components, part pieces and every Log row, to date", wholeDay: true, cols: 11,
    kinds: { ...COMMON, M: "mo", C: "row", N: "note", L: "head", R: "row", D: "row" } },
  { id: "pieces", label: "Pieces", full: "Pieces", about: "Loose pieces per MO and part: needed, done, left", wholeDay: true, cols: 11,
    kinds: { ...COMMON, M: "mo", D: "row" } },
  { id: "delayed", label: "Delayed MOs", full: "Delayed MOs", about: "Every delayed MO, why, what is still open, the reason and the action; TX supplied with no painting record; stages recorded below a later stage", wholeDay: true, cols: 15,
    kinds: { ...COMMON, D: "row", C: "row", B: "row" } },
  { id: "mtr", label: "MTR / W49", full: "MTR and the week plan", about: "Pieces supplied to Area 2 and the week plan against what was supplied", wholeDay: false, cols: 10,
    kinds: { ...COMMON, K1: "kpiHead", K2: "kpi", G: "row", g: "alt", Z: "total", P: "first", Q: "row", p: "altFirst", q: "alt" } },
  { id: "machines", label: "Machine Logs", full: "Machine logs", about: "What each machine and station made, day and night", wholeDay: false, cols: 9,
    kinds: { ...COMMON, P: "first", Q: "row", p: "altFirst", q: "alt", M: "total", Z: "total" } },
  { id: "attendance", label: "Attendance", full: "Attendance", about: "Every department's attendance per shift as recorded (Attendance tab), with carried and fixed rows marked in the note", wholeDay: false, cols: 10,
    kinds: { ...COMMON, R: "row", Z: "total" } },
  { id: "gaps", label: "Paper gaps", full: "Paper gaps", about: "Papers not received, attendance with no production, and what the papers leave open", wholeDay: true, cols: 11,
    kinds: { ...COMMON, W: "warn", D: "row", C: "row", B: "row", R: "row", O: "row" } },
  { id: "search", label: "Search", full: "Search the report", about: "An MO, SOI, FG, BoM, part or machine across every view", wholeDay: false, cols: 0, kinds: {} },
];

export const VIEW: Record<ViewId, ViewDef> = Object.fromEntries(VIEWS.map((v) => [v.id, v])) as Record<ViewId, ViewDef>;
export const isViewId = (s: string): s is ViewId => Object.hasOwn(VIEW, s);

/** The engine's sheet ids of the tabs a link can open (Engine.gs SRC_GID, DET_GID, PCS_GID). */
export const GID_VIEW: Record<number, ViewId> = { 900119: "sources", 900118: "details", 900117: "pieces" };
/** The first sheet row of those tabs: a link's row less this is the row in the view. */
const FIRST_ROW = 4;

/** The day's Attendance rows (the sheet's input tab) per shift: S shift, H names, R a department, Z the shift's total. */
export function attendanceRows(inp: TrackInputs): { rows: Grid; top: string } {
  const rd = inp.rd, only = /Shift: (Day|Night)$/.exec(inp.shift)?.[1] ?? null;
  const rows: Grid = [];
  let people = 0;
  for (const sh of ["Day", "Night"]) {
    if (only && only !== sh) continue;
    const day = (inp.att ?? []).filter((r) => typeof r[0] === "number" && Math.floor(r[0]) === rd && String(r[1]) === sh);
    if (!day.length) continue;
    const tot = [0, 0, 0, 0, 0, 0, 0];
    rows.push(["S", `${sh.toUpperCase()} SHIFT  ·  ${day.length} departments`], ["H", "Department", "Total", "Present", "Absent", "Vacation", "Rental", "Overtime", "Leadman", "Note"]);
    for (const r of day) {
      const v = [3, 4, 5, 6, 7, 8].map((c) => (typeof r[c] === "number" ? r[c] : 0));
      const row = [v[0] + v[1] + v[2], ...v];
      row.forEach((x, j) => { tot[j] += x; });
      rows.push(["R", String(r[2] ?? ""), ...row, String(r[9] ?? "")]);
    }
    people += tot[1];
    rows.push(["Z", "Total", ...tot, ""], ["E"]);
  }
  return { rows, top: rows.length ? `${people} present` : "No attendance recorded on this day" };
}

/** A view's rows and its top line, as the engine gives them. */
export function viewRows(out: TrackOutput, id: ViewId, inp?: TrackInputs): { rows: Grid; top: string } {
  const t = (x: unknown) => (typeof x === "string" ? x : "");
  switch (id) {
    case "daily": return { rows: out.dr?.body ?? [], top: "" };
    case "mo-items": return { rows: out.dr?.mo?.body ?? [], top: "" };
    case "sources": return { rows: out.src?.rows ?? [], top: t(out.src?.top) };
    case "details": return { rows: out.det?.rows ?? [], top: t(out.det?.top) };
    case "pieces": return { rows: out.pcs?.rows ?? [], top: t(out.pcs?.top) };
    case "delayed": return { rows: [...(out.dl?.rows ?? []), ...delayedExtras(out)], top: t(out.dl?.top) }; // + what Paper gaps listed (D208)
    case "mtr": return { rows: out.mtr?.rows ?? [], top: t(out.mtr?.top) };
    case "machines": return { rows: out.mc?.rows ?? [], top: t(out.mc?.top) };
    case "gaps": return { rows: out.gaps?.rows ?? [], top: t(out.gaps?.top) };
    case "attendance": return inp ? attendanceRows(inp) : { rows: [], top: "" };
    default: return { rows: [], top: "" };
  }
}

export interface CellLink { view: ViewId; gid: number; from: number; to: number }
export interface ParsedCell { text: string; num: boolean; link: CellLink | null }

// the shown part is a quoted text or a bare number (=HYPERLINK("#gid=…",2000), the plan tabs' done cells)
const LINK_RE = /^=HYPERLINK\("#gid=(\d+)&range=[A-Z]+(\d+)(?::[A-Z]+(\d+))?",\s*(?:"((?:[^"]|"")*)"|(-?[\d.]+))\)$/;

/** A number as the sheet shows it: whole numbers with thousands, fractions as a percentage. */
export function numText(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Number.isInteger(n)) return Math.abs(n) >= 1e6 ? String(n) : n.toLocaleString("en-US"); // a code (SEC item) has no thousands
  if (Math.abs(n) <= 1.5) return `${Math.round(n * 100)}%`;
  return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

/** One cell: what it shows, whether it is a figure, and where it leads. */
export function parseCell(v: Cell | null | undefined): ParsedCell {
  if (v === null || v === undefined || v === "") return { text: "", num: false, link: null };
  if (typeof v === "number") return { text: numText(v), num: true, link: null };
  if (typeof v === "boolean") return { text: v ? "✔" : "", num: false, link: null };
  const m = LINK_RE.exec(v);
  if (!m) return { text: v, num: /^[-+]?[\d,]+(\.\d+)?%?$/.test(v.trim()), link: null };
  const gid = +m[1], view = GID_VIEW[gid], text = m[5] !== undefined ? numText(+m[5]) : m[4].replace(/""/g, '"');
  if (!view) return { text, num: false, link: null };
  const from = +m[2] - FIRST_ROW, to = (m[3] ? +m[3] : +m[2]) - FIRST_ROW;
  return { text, num: /^[\d,]+( |$)/.test(text), link: { view, gid, from, to } };
}

/** A block's rows from a link's range ('at' = "from-to", rows of the view, 0-based). */
export function parseAt(s: string | undefined | null): { from: number; to: number } | null {
  const m = /^(\d+)(?:-(\d+))?$/.exec(s ?? "");
  if (!m) return null;
  const from = +m[1], to = m[2] ? +m[2] : from;
  return to >= from ? { from, to } : null;
}

// ---------- the report day: an ISO date in the address, a serial for the engine ----------

const EPOCH = Date.UTC(1899, 11, 30);
/** The engine's day serial of an ISO day, or null when it is no day on the calendar: 2026-11-31 or 2026-13-45 are
 *  refused, never rolled over to another day (Date.UTC would quietly make them 01-12 and a day of 2027). */
export const serialOf = (iso: string): number | null => {
  const m = typeof iso === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return Math.round((d.getTime() - EPOCH) / 86_400_000);
};
export const isoOf = (serial: number): string => new Date(EPOCH + serial * 86_400_000).toISOString().slice(0, 10);
/** 'Tue 08-12-2026', the way the sheet names a day. */
export function dayLabel(serial: number): string {
  const d = new Date(EPOCH + serial * 86_400_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 'Tue 08-Dec-2026': how the sheet's pickers (and its report file) name a day (Code.gs dayText_). */
export function dayText(serial: number): string {
  const d = new Date(EPOCH + serial * 86_400_000);
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

/** The shifts as the address names them, and as the engine reads them (Code.gs SHIFTS_). */
export const SHIFTS = [
  { id: "full", label: "Day + Night", engine: "Shift: Day + Night" },
  { id: "day", label: "Day", engine: "Shift: Day" },
  { id: "night", label: "Night", engine: "Shift: Night" },
] as const;
export const shiftOf = (s: string | undefined | null): (typeof SHIFTS)[number] => SHIFTS.find((x) => x.id === s) ?? SHIFTS[0];

// ---------- cards: a view cut where a section (or a Sources block) starts ----------

export interface ReportRow { i: number; tag: string; kind: RowKind; cells: ParsedCell[] }
export interface ReportCard { title: ParsedCell[] | null; kind: RowKind; rows: ReportRow[]; width: number }

/** A view's rows (or one side of them) as cards: a section or a block title opens one; blank rows close it. */
export function viewCards(def: ViewDef, rows: Grid, opts: { part?: NonNullable<ViewDef["parts"]>[number]; from?: number; to?: number } = {}): ReportCard[] {
  const [c0, c1] = opts.part?.cols ?? [1, def.cols];
  const from = opts.from ?? 0, to = Math.min(opts.to ?? rows.length - 1, rows.length - 1);
  const cards: ReportCard[] = [];
  let cur: ReportCard | null = null;
  for (let i = from; i <= to; i++) {
    const r = rows[i] ?? [];
    const tag = String(r[0] ?? "");
    const cells: ParsedCell[] = [];
    for (let c = c0; c <= c1; c++) cells.push(parseCell(r[c]));
    while (cells.length && !cells[cells.length - 1].text) cells.pop();
    const kind = def.kinds[tag] === "blank" ? "blank" : opts.part?.kindOf && cells.length ? opts.part.kindOf(cells) : def.kinds[tag] ?? "row";
    if (kind === "blank") { cur = null; continue; }
    if (opts.part && !cells.length) continue; // nothing on this side
    if (kind === "section" || kind === "title") {
      cur = { title: cells, kind, rows: [], width: 0 };
      cards.push(cur);
      continue;
    }
    if (!cur) { cur = { title: null, kind: "row", rows: [], width: 0 }; cards.push(cur); }
    cur.rows.push({ i, tag, kind, cells });
    cur.width = Math.max(cur.width, cells.length);
  }
  return cards.filter((c) => c.rows.length || c.title?.some((x) => x.text));
}

/** The Details tab's MOs: one line each (the index of the page), with the rows of its block. */
export interface MoIndexRow { line: string; mo: string; soi: string; fg: string; month: string; qty: string; status: string; kva: string; from: number; to: number }
export function detailsIndex(rows: Grid): MoIndexRow[] {
  const out: MoIndexRow[] = [];
  let line = "";
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r[0] === "S") { line = String(r[1] ?? "").split("  ·  ")[0]; continue; }
    if (r[0] !== "M") continue;
    let j = i + 1;
    while (j < rows.length && !["M", "S", "E"].includes(String(rows[j][0]))) j++;
    const s = (k: number) => String(r[k] ?? "");
    out.push({ line, mo: s(1), soi: s(2).replace(/^SOI\s*/, ""), fg: s(3), month: s(4), qty: s(5).replace(/^Plan qty\s*/, ""), status: s(6), kva: s(7), from: i, to: j - 1 });
  }
  return out;
}

// ---------- search: every view's rows holding the words ----------

export interface SearchHit { view: ViewId; i: number; to: number; text: string }
const SEARCHED: ViewId[] = ["daily", "mo-items", "sources", "details", "pieces", "delayed", "mtr", "machines"]; // Paper gaps: off the menu (D208), its lists are on Delayed MOs

/** Rows of each view whose shown text holds every word of the query (at most `max` per view). */
export function searchViews(out: TrackOutput, q: string, max = 50): { view: ViewId; hits: SearchHit[]; total: number }[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SEARCHED.map((view) => {
    const def = VIEW[view], { rows } = viewRows(out, view);
    const hits: SearchHit[] = [];
    let total = 0;
    rows.forEach((r, i) => {
      const kind = def.kinds[String(r[0])] ?? "row";
      if (kind === "head" || kind === "blank" || kind === "group" || kind === "how") return;
      const text = r.slice(1, def.cols + 1).map((c) => parseCell(c).text).filter(Boolean).join("  ·  ");
      const low = text.toLowerCase();
      if (!words.every((w) => low.includes(w))) return;
      total++;
      if (hits.length < max) hits.push({ view, i, to: i, text });
    });
    return { view, hits, total };
  }).filter((g) => g.total > 0);
}
