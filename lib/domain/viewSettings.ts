import type { SheetState, SortDir } from "./sheet";

// A screen's look kept as data (ADR 0115, #875, Beda 15-12 "ضيف"): what a table opens with (its sort and column
// filters) and its saved views, and the progress colour limits, changed through the API's cards with no release.
// Stored in ViewSetting (`table:<id>`, `colours`), checked here on every write and read; the screens read them through
// one context (components/ViewSettings.tsx). A table's column order and hidden columns are the account's own layout
// (lib/domain/columnOrder.ts), set the same way through the API (propose_table_layout).

/** The tables a view can be kept for: each one's screen and its columns (the ids its column heads sort and filter by,
 *  the keys of the table's `useSheet` columns; tests/viewSettings.test.ts holds them equal). */
export const VIEW_TABLES = {
  "tracker.summary": { screen: "/tracker", title: "Plan Tracker · Summary", cols: { mo: "MO", bom: "BOM", customer: "Customer", required: "Required", made: "Made", left: "Left", progress: "Progress", status: "Status", delivery: "Delivery", waitAt: "Waiting at", due: "Due day" } },
  "log.production": { screen: "/log", title: "Log · Production", cols: { day: "Day", shift: "Shift", stage: "Stage", machine: "Machine", fg: "FG · BOM", part: "Part", partsNo: "Parts #", qty: "Qty", placed: "Placed on" } },
  "records.production": { screen: "/records", title: "Records · Production", cols: { day: "Day", part: "Part", bom: "BoM", shift: "Shift", machine: "Machine", qty: "Qty", placed: "Placed on", why: "Why it needs a look" } },
  "log.attendance": { screen: "/shifts", title: "Log · Attendance", cols: { shift: "Shift", dept: "Department", present: "Present", absent: "Absent", vacation: "Vacation", rental: "Rental", overtime: "Overtime", leadman: "Leadman", hours: "Man-hours" } },
  "mtr.rows": { screen: "/log/mtr", title: "Log · MTR rows", cols: { date: "Date", soi: "SOI", msn: "MSN", product: "Product", code: "Code", mtrNo: "MTR #", qty: "Qty", status: "Status", mo: "MO" } },
  "mtr.runs": { screen: "/log/mtr", title: "Log · MTR sync runs", cols: { at: "When", result: "Result", from: "From", read: "Read", added: "Added", changed: "Changed", gone: "Gone", badQty: "Bad qty", noDate: "No date" } },
  "quality.issues": { screen: "/log/quality", title: "Data quality · Issues", cols: { severity: "Severity", source: "Source", line: "Line", mo: "MO", model: "Model", what: "What", qty: "Qty", day: "Day" } },
  "quality.checks": { screen: "/log/quality", title: "Data quality · Reconciliation", cols: { name: "Check", ok: "Holds", what: "What" } },
  "closing.log": { screen: "/closeout", title: "Closing · the log", cols: { date: "Date", soi: "SOI #", bom: "BOM", product: "Product", mo: "MO #", parent: "Parent MO", qty: "Qty", by: "By", status: "Status", notes: "Notes" } },
  "handover.painted": { screen: "/handover", title: "Handover · Painted, not on the MTR", cols: { mo: "Order", parts: "Painted, still in our area", pieces: "Pieces", late: "Late" } },
  "handover.toLog": { screen: "/handover", title: "Handover · On the MTR, not logged", cols: { mo: "Order", part: "Component", qty: "Qty" } },
  "closing.waiting": { screen: "/closeout", title: "Closing · Finished, not on Closing yet", cols: { line: "Line", mo: "MO", bom: "BOM", product: "Product", since: "Finished", onLog: "On the log", closed: "Closed", waiting: "To add" } },
  "stops": { screen: "/shifts", title: "Log · Machine stops", cols: { shift: "Shift", machine: "Machine", centre: "Section", start: "Start", end: "End", duration: "Hours", why: "Why", by: "By" } },
  "delays": { screen: "/log/delays", title: "Log · Delays", cols: { noted: "Noted", line: "Line", mo: "MO", fg: "FG", reason: "Reason", expected: "Expected", revision: "Revision", state: "State", due: "Due", finished: "Finished", lateDue: "Late vs due", lateExpected: "Late vs expected" } },
  "trace.boms": { screen: "/trace", title: "Trace · Active BoMs", cols: { bom: "BOM", mos: "Open MOs", done: "Complete", qty: "Qty", at: "At", missing: "Missing", delayed: "Delayed", due: "Due" } },
  "users": { screen: "/admin/users", title: "Users", cols: { person: "Person", standing: "Standing", rights: "Rights", status: "Status", screens: "Screens", channels: "Channels", added: "Added" } },
  "library.gaps": { screen: "/admin/library", title: "Configuration · Map gaps", cols: { severity: "Severity", map: "Map", kind: "Kind", what: "What", fix: "Fix" } },
  "library.maps": { screen: "/admin/library", title: "Configuration · Parts maps", cols: { component: "Component", partNo: "Parts #", name: "Name", drawings: "Drawings", pcs: "Pcs", key: "Key", bent: "Bent", confidence: "Confidence", from: "From" } },
} as const satisfies Record<string, { screen: string; title: string; cols: Record<string, string> }>;

export type ViewTableId = keyof typeof VIEW_TABLES;
export const isViewTable = (id: string): id is ViewTableId => Object.hasOwn(VIEW_TABLES, id);

/** A table's look: a sort and the values its column filters keep. */
export interface SheetLook { sort?: { col: string; dir: SortDir }; filters?: Record<string, string[]> }
/** What a table opens with, and its saved views (each a name and a look). */
export interface TableView extends SheetLook { views?: ({ name: string } & SheetLook)[] }
/** The progress colour limits: a share under `low` is red, from `high` on green, amber between. */
export interface ColourLimits { low: number; high: number }
export const DEFAULT_COLOURS: ColourLimits = { low: 0.5, high: 1 };

/** The tone of a share (0 … 1+) by the limits: the one rule the rings, the trackers' achievement and the reports'
 *  meters colour by. */
export function progressTone(v: number | null, c: ColourLimits = DEFAULT_COLOURS): "ok" | "warn" | "bad" | "" {
  if (v === null || Number.isNaN(v)) return "";
  return v >= c.high ? "ok" : v < c.low ? "bad" : "warn";
}

/** A look as the table's sheet state (lib/domain/sheet.ts). */
export const sheetStateOf = (l: SheetLook | null | undefined): SheetState => ({ sort: l?.sort ?? null, filters: { ...(l?.filters ?? {}) } });

export const tableKeyOf = (id: ViewTableId) => `table:${id}`;
export const COLOURS_KEY = "colours";

const MAX_VIEWS = 12, MAX_VALUES = 50;
type Checked<T> = { ok: true; value: T } | { ok: false; errors: string[] };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function lookOf(raw: unknown, cols: readonly string[], at: string, errors: string[]): SheetLook {
  if (!isObj(raw)) { errors.push(`${at} is an object`); return {}; }
  const out: SheetLook = {};
  for (const k of Object.keys(raw)) if (k !== "sort" && k !== "filters" && k !== "name") errors.push(`${at}.${k} is not a field (sort, filters)`);
  if (raw.sort !== undefined) {
    const s = raw.sort;
    if (!isObj(s) || typeof s.col !== "string" || (s.dir !== "asc" && s.dir !== "desc")) errors.push(`${at}.sort is { col, dir: "asc" | "desc" }`);
    else if (!cols.includes(s.col)) errors.push(`${at}.sort.col "${s.col}" is not a column (${cols.join(", ")})`);
    else out.sort = { col: s.col, dir: s.dir };
  }
  if (raw.filters !== undefined) {
    if (!isObj(raw.filters)) errors.push(`${at}.filters is { column: [values kept] }`);
    else {
      const f: Record<string, string[]> = {};
      for (const [col, vals] of Object.entries(raw.filters)) {
        if (!cols.includes(col)) errors.push(`${at}.filters."${col}" is not a column (${cols.join(", ")})`);
        else if (!Array.isArray(vals) || !vals.length || vals.length > MAX_VALUES || !vals.every((x) => typeof x === "string")) errors.push(`${at}.filters."${col}" is 1-${MAX_VALUES} texts (the values as the column's list shows them)`);
        else f[col] = vals as string[];
      }
      if (Object.keys(f).length) out.filters = f;
    }
  }
  return out;
}

/** A table's view as stored, checked against the catalogue: only its own columns, at most 12 views, names unique. */
export function checkTableView(table: string, raw: unknown): Checked<TableView> {
  if (!isViewTable(table)) return { ok: false, errors: [`"${table}" is not a table (${Object.keys(VIEW_TABLES).join(", ")})`] };
  const cols = Object.keys(VIEW_TABLES[table].cols), errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["the view is an object"] };
  for (const k of Object.keys(raw)) if (!["sort", "filters", "views"].includes(k)) errors.push(`"${k}" is not a field (sort, filters, views)`);
  const value: TableView = lookOf({ sort: raw.sort, filters: raw.filters }, cols, "view", errors);
  if (raw.views !== undefined) {
    if (!Array.isArray(raw.views) || raw.views.length > MAX_VIEWS) errors.push(`views is a list of at most ${MAX_VIEWS}`);
    else {
      const names = new Set<string>();
      value.views = raw.views.map((v, i) => {
        const name = isObj(v) && typeof v.name === "string" ? v.name.trim().slice(0, 40) : "";
        if (!name) errors.push(`views[${i}].name is a text`);
        else if (names.has(name.toLowerCase())) errors.push(`views[${i}].name "${name}" is twice`);
        names.add(name.toLowerCase());
        return { name, ...lookOf(v, cols, `views[${i}]`, errors) };
      });
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/** The colour limits as stored: two shares, low under high. */
export function checkColours(raw: unknown): Checked<ColourLimits> {
  if (!isObj(raw)) return { ok: false, errors: ["the limits are { low, high }"] };
  const { low, high } = raw;
  const share = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 2;
  if (!share(low) || !share(high)) return { ok: false, errors: ["low and high are shares above 0 and at most 2 (0.5 = 50%)"] };
  if ((low as number) >= (high as number)) return { ok: false, errors: ["low is under high"] };
  if (Object.keys(raw).some((k) => k !== "low" && k !== "high")) return { ok: false, errors: ["only low and high"] };
  return { ok: true, value: { low: low as number, high: high as number } };
}

/** The settings the screens get: every table's view that passes the check, and the colour limits. */
export interface ViewSettings { tables: Partial<Record<ViewTableId, TableView>>; colours: ColourLimits }
export const NO_VIEW_SETTINGS: ViewSettings = { tables: {}, colours: DEFAULT_COLOURS };

/** The stored rows as the screens read them: a row that no longer passes the check is left out (its table opens plain). */
export function viewSettingsOf(rows: readonly { key: string; value: unknown }[]): ViewSettings {
  const out: ViewSettings = { tables: {}, colours: DEFAULT_COLOURS };
  for (const r of rows) {
    if (r.key === COLOURS_KEY) { const c = checkColours(r.value); if (c.ok) out.colours = c.value; continue; }
    if (!r.key.startsWith("table:")) continue;
    const id = r.key.slice(6), c = checkTableView(id, r.value);
    if (c.ok && isViewTable(id)) out.tables[id] = c.value;
  }
  return out;
}

/** The View pick's name for a table: "View" alone, or with the table's own name where its screen has several
 *  catalogued tables (Data quality's three), so two picks beside the page's actions never read the same. */
export function viewPickLabel(table: ViewTableId | undefined): string {
  if (!table) return "View";
  const { screen, title } = VIEW_TABLES[table];
  const shared = Object.values(VIEW_TABLES).filter((t) => t.screen === screen).length > 1;
  return shared ? `View · ${title.split(" · ").pop()}` : "View";
}
