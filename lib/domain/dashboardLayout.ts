
import { parseAiChart } from "./aiChart";
import { parseISODate } from "./dates";

export const DASHBOARD_LIMITS = {
  /** Custom charts one page may carry. */
  customPerPage: 12,
  sql: 4000,
  title: 120,
  about: 400,
  /** Rows a custom chart's query may feed it. */
  rows: 200,
  /** Operations one edit may carry. */
  ops: 40,
  id: 40,
} as const;

export type DashboardPage = "home" | "closeout";
export type WidgetKind = "tile" | "chart" | "table" | "strip";
export type CustomSpan = "half" | "full";

export interface WidgetDef { id: string; label: string; kind: WidgetKind }
export interface GroupDef { id: string; label: string; widgets: readonly WidgetDef[] }
export interface SectionDef { id: string; label: string; groups: readonly GroupDef[] }
export interface FilterDef { id: string; label: string; /** The address key the control writes, for a default. */ key?: string; /** The values a default may take. */ values?: readonly string[] }
export interface PageDef {
  page: DashboardPage;
  /** The page's address — the screen that gates it is the tabs' (lib/domain/tabs.ts canSeePath). */
  path: string;
  label: string;
  sections: readonly SectionDef[];
  filters: readonly FilterDef[];
}

const w = (id: string, label: string, kind: WidgetKind = "chart"): WidgetDef => ({ id, label, kind });
const tile = (id: string, label: string) => w(id, label, "tile");

/** Every dashboard the assistant may arrange — the ids the components draw by. */
export const DASHBOARD_PAGES: readonly PageDef[] = [
  {
    page: "home", path: "/", label: "Planning & Production (home)",
    sections: [
      { id: "plant", label: "The plant's totals (under All)", groups: [
        { id: "plant.tiles", label: "Tiles", widgets: [tile("plant.hours", "Std-h left this month — plant"), tile("plant.people", "People to add — plant")] },
      ] },
      { id: "tr", label: "Transformers", groups: [
        { id: "tr.strip", label: "Data strip", widgets: [w("tr.quality", "What the figures rest on", "strip")] },
        { id: "tr.tiles", label: "Tiles", widgets: [tile("tr.ontime", "Plan on its date"), tile("tr.behind", "Lines behind"), tile("tr.hours", "Work hours left"), tile("tr.coverage", "Welding covered"), tile("tr.capacity", "Capacity short"), tile("tr.people", "People to add")] },
        { id: "tr.charts", label: "Charts", widgets: [w("tr.byDay", "Planned against achieved, by due day"), w("tr.load", "Load against capacity"), w("tr.wip", "Where does the work wait?"), w("tr.pace", "Is the month on pace?"), w("tr.manpower", "Do we have the people?"), w("tr.atRisk", "At risk — the lines that will not make their date", "table")] },
      ] },
      { id: "lv", label: "LV panels", groups: [
        { id: "lv.strip", label: "Data strip", widgets: [w("lv.quality", "What the figures rest on", "strip")] },
        { id: "lv.tiles", label: "Tiles", widgets: [tile("lv.planned", "Panels this month"), tile("lv.painted", "Painted"), tile("lv.remaining", "Left to paint"), tile("lv.pace", "Done against time gone"), tile("lv.urgent", "Urgent orders short"), tile("lv.people", "People to add")] },
        { id: "lv.charts", label: "Charts", widgets: [w("lv.byStage", "Planned against achieved, by stage"), w("lv.wip", "Where does the work wait?"), w("lv.manpower", "Do we have the people?"), w("lv.stages", "The stages day by day (without the floor's figures)", "table"), w("lv.atRisk", "At risk — the panels' orders still short", "table")] },
      ] },
      { id: "floor", label: "Production", groups: [
        { id: "floor.tiles", label: "Tiles", widgets: [tile("floor.earned", "Earned standard hours"), tile("floor.booked", "Booked man-hours"), tile("floor.efficiency", "Efficiency"), tile("floor.stdpd", "Std-h a person-day"), tile("floor.attendance", "Attendance"), tile("floor.overtime", "Overtime share")] },
        { id: "floor.charts", label: "Charts", widgets: [w("floor.daily", "Earned against booked, day by day"), w("floor.heat", "Did each unit work at the standard?"), w("floor.volume", "What was made each day?"), w("floor.attendanceChart", "Who came, and on which shift?"), w("floor.losses", "Where did the hours go?"), w("floor.shifts", "Day or night: which shift works at the standard?", "table"), w("floor.depts", "Department by department", "table")] },
        { id: "floor.more", label: "More", widgets: [w("floor.byType", "Output by type"), w("floor.trend", "Is the floor getting faster?"), w("floor.stops", "What stopped the machines?"), w("floor.extras", "Stops and quality", "table")] },
      ] },
    ],
    filters: [
      { id: "scope", label: "Line (All | Transformers | LV Panels)", key: "scope", values: ["TR", "LV"] },
      { id: "dept", label: "Department" },
      { id: "plan", label: "TR plan" },
      { id: "item", label: "TR component", key: "item", values: ["CF", "TC", "TN", "CB", "AR", "MB"] },
      { id: "q", label: "MO / BOM / SOI search" },
      { id: "family", label: "LV family", key: "family", values: ["panels", "mb"] },
      { id: "period", label: "The floor's period" },
    ],
  },
  {
    page: "closeout", path: "/dashboards/closeout", label: "Closed dashboard",
    sections: [
      { id: "main", label: "The period", groups: [
        { id: "closeout.charts", label: "Charts", widgets: [w("closeout.products", "Per product — the cards", "strip"), w("closeout.perDay", "Quantity per day, by product"), w("closeout.insights", "Insights", "strip"), w("closeout.totals", "Totals per product"), w("closeout.loggedClosed", "Logged vs closed, per day")] },
      ] },
    ],
    filters: [],
  },
];

export const DASHBOARD_PAGE_IDS = DASHBOARD_PAGES.map((p) => p.page);

export function isDashboardPage(v: unknown): v is DashboardPage {
  return typeof v === "string" && (DASHBOARD_PAGE_IDS as string[]).includes(v);
}

export function dashboardPage(page: DashboardPage): PageDef {
  return DASHBOARD_PAGES.find((p) => p.page === page)!;
}

/** The dashboard a path is — null for any other page. */
export function dashboardPageOfPath(path: string): DashboardPage | null {
  return DASHBOARD_PAGES.find((p) => p.path === path)?.page ?? null;
}

/** Every group of a page, with its section. */
export function groupsOf(def: PageDef): { section: SectionDef; group: GroupDef }[] {
  return def.sections.flatMap((section) => section.groups.map((group) => ({ section, group })));
}

export function widgetDef(def: PageDef, id: string): { section: SectionDef; group: GroupDef; widget: WidgetDef } | null {
  for (const section of def.sections) for (const group of section.groups) {
    const widget = group.widgets.find((x) => x.id === id);
    if (widget) return { section, group, widget };
  }
  return null;
}

/** A chart the assistant made from a query: the query's rows become the
 *  chart's data (the first column the name unless `x` names one, the other
 *  numeric columns the series unless `series` names them), drawn by the
 *  chat's own chart forms (lib/domain/aiChart.ts) with `chart`'s options. */
export interface CustomChart {
  id: string;
  /** The group it is drawn in — after the group's own widgets unless moved. */
  group: string;
  title: string;
  about: string;
  /** One SELECT on the app's database, as query_database takes it. {{from}},
   *  {{to}}, {{line}}, {{dept}} and {{item}} take the page's filters. */
  sql: string;
  /** The chart's options as a chat chart's JSON object without its data: type, unit, x, series, stacked, horizontal, targets … */
  chart: Record<string, unknown>;
  span: CustomSpan;
}

export interface DashboardSpec {
  /** Built-in widgets not shown. */
  hidden: string[];
  /** Per group: the widgets in the order they draw — ids left out follow in their own order. */
  order: Record<string, string[]>;
  custom: CustomChart[];
  sections: { hidden: string[]; order: string[] };
  filters: { hidden: string[]; defaults: Record<string, string> };
}

export const EMPTY_SPEC: DashboardSpec = { hidden: [], order: {}, custom: [], sections: { hidden: [], order: [] }, filters: { hidden: [], defaults: {} } };

const ID_RE = /^[a-z][a-z0-9_-]*$/i;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strs = (v: unknown, keep: (s: string) => boolean): string[] => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === "string").filter(keep))] : []);
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** A custom chart as stored, or null when it is not one. */
export function readCustomChart(raw: unknown, def: PageDef): CustomChart | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id, DASHBOARD_LIMITS.id);
  const group = str(raw.group, 60);
  const title = str(raw.title, DASHBOARD_LIMITS.title);
  const sql = str(raw.sql, DASHBOARD_LIMITS.sql);
  if (!ID_RE.test(id) || !groupsOf(def).some((g) => g.group.id === group) || !title || !sql) return null;
  if (!isObj(raw.chart) || typeof raw.chart.type !== "string") return null;
  const chart = { ...raw.chart };
  delete chart.data;
  delete chart.title;
  // a combo's kinds, as the tool takes them, become the chart's series objects
  if (Array.isArray(chart.kinds)) {
    const kinds = chart.kinds.filter((k): k is { key: string; kind: string } => isObj(k) && typeof k.key === "string" && typeof k.kind === "string");
    const series = Array.isArray(chart.series) ? chart.series.filter((x): x is string => typeof x === "string") : kinds.map((k) => k.key);
    chart.series = series.map((key) => ({ key, kind: kinds.find((k) => k.key === key)?.kind }));
    delete chart.kinds;
  }
  return { id, group, title, about: str(raw.about, DASHBOARD_LIMITS.about), sql, chart, span: raw.span === "full" ? "full" : "half" };
}

/** The stored layout of a page, checked field by field — what is not the
 *  page's (an unknown widget, a group that is not there) is dropped. */
export function readDashboardSpec(raw: unknown, def: PageDef): DashboardSpec {
  if (!isObj(raw)) return EMPTY_SPEC;
  const known = (id: string) => widgetDef(def, id) !== null;
  const groupIds = new Set(groupsOf(def).map((g) => g.group.id));
  const custom = (Array.isArray(raw.custom) ? raw.custom : []).map((c) => readCustomChart(c, def)).filter((c): c is CustomChart => c !== null);
  const seen = new Set<string>();
  const customs = custom.filter((c) => !known(c.id) && !seen.has(c.id) && seen.add(c.id)).slice(0, DASHBOARD_LIMITS.customPerPage);
  const customIds = new Set(customs.map((c) => c.id));
  const order: Record<string, string[]> = {};
  if (isObj(raw.order)) for (const [g, ids] of Object.entries(raw.order)) {
    if (!groupIds.has(g)) continue;
    const list = strs(ids, (id) => known(id) || customIds.has(id));
    if (list.length > 0) order[g] = list;
  }
  const sections = isObj(raw.sections) ? raw.sections : {};
  const filters = isObj(raw.filters) ? raw.filters : {};
  const defaults: Record<string, string> = {};
  if (isObj(filters.defaults)) for (const [k, v] of Object.entries(filters.defaults)) {
    const f = def.filters.find((x) => x.id === k && x.key);
    if (f && typeof v === "string" && f.values?.includes(v)) defaults[k] = v;
  }
  const sectionId = (id: string) => def.sections.some((s) => s.id === id);
  return {
    hidden: strs(raw.hidden, known),
    order,
    custom: customs,
    sections: { hidden: strs(sections.hidden, sectionId), order: strs(sections.order, sectionId) },
    filters: { hidden: strs(filters.hidden, (id) => def.filters.some((f) => f.id === id)), defaults },
  };
}

/** The order kept first, then the rest in their own order. */
const ordered = (own: readonly string[], kept: readonly string[]) => [...kept.filter((id) => own.includes(id)), ...own.filter((id) => !kept.includes(id))];

/** The ids a group holds, in the order kept — the group's own widgets and
 *  its custom charts, hidden or not. */
export function groupIds(spec: DashboardSpec, def: PageDef, groupId: string): string[] {
  const group = groupsOf(def).find((g) => g.group.id === groupId)?.group;
  if (!group) return [];
  return ordered([...group.widgets.map((x) => x.id), ...spec.custom.filter((c) => c.group === groupId).map((c) => c.id)], spec.order[groupId] ?? []);
}

/** The ids a group draws: the hidden ones out. */
export function groupOrder(spec: DashboardSpec, def: PageDef, groupId: string): string[] {
  return groupIds(spec, def, groupId).filter((id) => !spec.hidden.includes(id));
}

/** The sections in the order kept, hidden or not. */
export function sectionIds(spec: DashboardSpec, def: PageDef): string[] {
  return ordered(def.sections.map((s) => s.id), spec.sections.order);
}

/** The sections drawn, in order. */
export function sectionOrder(spec: DashboardSpec, def: PageDef): string[] {
  return sectionIds(spec, def).filter((id) => !spec.sections.hidden.includes(id));
}

/** The address a fresh open (no filter in it at all) goes to when the
 *  layout holds defaults — the page redirects there, so every link from
 *  then on carries them: "All" is a link of its own (CLEARED), never the
 *  bare address again. Null when the address stays. */
export function defaultsHref(sp: Record<string, string | string[] | undefined>, spec: DashboardSpec, def: PageDef): string | null {
  if (Object.keys(sp).length > 0) return null;
  const params = new URLSearchParams();
  for (const [id, value] of Object.entries(spec.filters.defaults)) {
    const key = def.filters.find((f) => f.id === id)?.key;
    if (key) params.set(key, value);
  }
  return params.size > 0 ? `${def.path}?${params}` : null;
}

/** What a filter's "All" link writes when the page has defaults — a value
 *  the filter reads as nothing, so the address is not bare. */
export const CLEARED = "all";

/** The filters a custom chart's query may name, and what they take. */
export const SQL_PLACEHOLDERS = ["from", "to", "line", "dept", "item"] as const;
export type SqlPlaceholder = (typeof SQL_PLACEHOLDERS)[number];

/** The query with the page's filters in place of its {{placeholders}}, each
 *  a quoted literal (a date, a line, a name) — never SQL. A placeholder the
 *  page has no value for becomes '' so `({{dept}} = '' OR dept = {{dept}})`
 *  reads every department. */
export function fillSql(sql: string, values: Partial<Record<SqlPlaceholder, string | null | undefined>>): string {
  return sql.replace(/\{\{\s*([a-z]+)\s*\}\}/gi, (m, key: string) => {
    const k = key.toLowerCase() as SqlPlaceholder;
    if (!(SQL_PLACEHOLDERS as readonly string[]).includes(k)) return m;
    let v = values[k] ?? "";
    if ((k === "from" || k === "to") && !parseISODate(v)) v = "";
    if (k === "line" && v !== "TR" && v !== "LV") v = "";
    return `'${v.slice(0, 120).replace(/'/g, "''")}'`;
  });
}

/** The chart's JSON for the chat's chart forms (components/AiChart.tsx):
 *  the stored options with the query's rows as its data. */
export function customChartSource(c: CustomChart, rows: readonly Record<string, unknown>[]): string {
  const first = rows[0] ? Object.keys(rows[0])[0] : undefined;
  const x = typeof c.chart.x === "string" && c.chart.x ? c.chart.x : first;
  const data = rows.map((r) => (x && x !== "name" ? { ...r, name: r[x] } : r));
  return JSON.stringify({ ...c.chart, title: c.title, ...(x ? { x: "name" } : {}), data });
}

/** The chart's rows as a card's table reads them (components/charts/kit.tsx
 *  ChartCard data): the drawn spec's own data, a column a value. */
export function customChartRows(source: string): Record<string, string | number>[] {
  const spec = parseAiChart(source);
  if ("error" in spec || !("data" in spec) || !Array.isArray(spec.data)) return [];
  return (spec.data as Record<string, unknown>[]).map((d) => {
    const flat: Record<string, unknown> = "values" in d && d.values && typeof d.values === "object" ? { name: d.name, ...(d.values as Record<string, unknown>) } : d;
    return Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, typeof v === "number" ? v : String(v ?? "")]));
  });
}
