// The dashboards as the assistant may arrange them: each page's sections,
// groups and widgets by a stable id (the catalogue — what the components
// draw, in their own order), and the layout kept for the plant on top of it
// (DashboardLayout.spec): widgets hidden or moved, custom charts the
// assistant made from a query, sections hidden or reordered, filter controls
// hidden and their defaults. Pure: the spec checked and cleaned, the
// assistant's operations applied, the order a group draws in. Storing and
// the queries are lib/server/dashboardLayout.ts; drawing is
// components/DashboardLayout.tsx; the assistant's tools
// lib/server/ai/tools/dashboards.ts.

import type { AiChange } from "./aiActions";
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

export type DashboardPage = "home" | "consumables" | "material" | "closeout";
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
    page: "consumables", path: "/dashboards/consumables", label: "Consumables dashboard",
    sections: [
      { id: "main", label: "The period", groups: [
        { id: "cons.strip", label: "Data strip", widgets: [w("cons.quality", "What the dashboard is read from", "strip")] },
        { id: "cons.tiles", label: "Tiles", widgets: [tile("cons.handOuts", "Hand-outs"), tile("cons.quantity", "Quantity / Items handed out"), tile("cons.departments", "Departments served"), tile("cons.overNow", "Over a limit now"), tile("cons.uncovered", "No limit counts"), tile("cons.linked", "In the catalogue")] },
        { id: "cons.charts", label: "Charts", widgets: [w("cons.notes", "How each figure is counted", "strip"), w("cons.trend", "Hand-outs over the period"), w("cons.breakdown", "By department and item"), w("cons.detail", "Detail table", "table")] },
      ] },
      { id: "monthly", label: "Monthly review", groups: [{ id: "cons.monthly", label: "Monthly review", widgets: [w("cons.review", "Monthly review", "table")] }] },
    ],
    filters: [{ id: "dept", label: "Department" }, { id: "item", label: "Item" }, { id: "link", label: "Catalogue" }, { id: "status", label: "Limit" }],
  },
  {
    page: "material", path: "/dashboards/material", label: "Material dashboard",
    sections: [
      { id: "main", label: "The line's material", groups: [
        { id: "mat.strip", label: "Data coverage", widgets: [w("mat.quality", "Data coverage", "strip")] },
        { id: "mat.tiles", label: "Tiles", widgets: [w("mat.figures", "The four figures (need, nested, variance, utilization)", "tile")] },
        { id: "mat.charts", label: "Charts", widgets: [w("mat.parts", "Actual nesting vs BOM, by part"), w("mat.breakdown", "Breakdown"), w("mat.overrun", "Most over the BOM"), w("mat.detail", "Detail by MO and part", "table")] },
      ] },
    ],
    filters: [],
  },
  {
    page: "closeout", path: "/dashboards/closeout", label: "Close-out dashboard",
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

// ------------------------------------------------- the assistant's operations

export type DashboardOp =
  | { op: "hide_widget"; id: string }
  | { op: "show_widget"; id: string }
  | { op: "move_widget"; id: string; group?: string; before?: string | null; position?: "start" | "end" }
  | { op: "add_chart"; id?: string; group: string; title: string; about?: string; sql: string; chart: Record<string, unknown>; span?: CustomSpan }
  | { op: "edit_chart"; id: string; group?: string; title?: string; about?: string; sql?: string; chart?: Record<string, unknown>; span?: CustomSpan }
  | { op: "remove_chart"; id: string }
  | { op: "hide_section"; id: string }
  | { op: "show_section"; id: string }
  | { op: "move_section"; id: string; before?: string | null; position?: "start" | "end" }
  | { op: "hide_filter"; id: string }
  | { op: "show_filter"; id: string }
  | { op: "set_filter_default"; id: string; value: string | null }
  | { op: "reset" };

const slug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "chart";

/** The list with `id` moved — null when `before` names nothing in it. */
function moved(list: string[], id: string, o: { before?: string | null; position?: "start" | "end" }): string[] | null {
  const rest = list.filter((x) => x !== id);
  if (o.position === "start") return [id, ...rest];
  if (o.before) {
    const at = rest.indexOf(o.before);
    if (at < 0) return null;
    return [...rest.slice(0, at), id, ...rest.slice(at)];
  }
  return [...rest, id];
}

/** The fields each operation needs past the schema. */
const OP_NEEDS: Record<DashboardOp["op"], readonly string[]> = {
  hide_widget: ["id"], show_widget: ["id"], move_widget: ["id"], add_chart: ["group", "title", "sql", "chart"], edit_chart: ["id"], remove_chart: ["id"],
  hide_section: ["id"], show_section: ["id"], move_section: ["id"], hide_filter: ["id"], show_filter: ["id"], set_filter_default: ["id", "value"], reset: [],
};

/** What an operation is missing — null when whole (a null value clears a default). */
export function opProblem(op: DashboardOp): string | null {
  const o = op as unknown as Record<string, unknown>;
  const k = (OP_NEEDS[op.op] ?? []).find((key) => o[key] === undefined || o[key] === "");
  return k ? `${op.op} needs ${k}${k === "value" ? " (null to clear it)" : ""}.` : null;
}

/** The spec after the operations, with what each changed in words — or the
 *  first operation that cannot be done. Pure; the queries of new charts are
 *  checked by the tool, not here. */
export function applyDashboardOps(spec: DashboardSpec, ops: readonly DashboardOp[], def: PageDef): { spec: DashboardSpec; changes: AiChange[] } | { error: string } {
  let s = structuredClone(spec);
  const changes: AiChange[] = [];
  /** A hidden list with `id` toggled — null when it is so already. */
  const toggle = (list: string[], id: string, hide: boolean, label: string): string[] | null => {
    const hidden = list.includes(id);
    if (hide === hidden) return null;
    changes.push({ label, before: hidden ? "hidden" : "shown", after: hidden ? "shown" : "hidden" });
    return hidden ? list.filter((x) => x !== id) : [...list, id];
  };
  const labelOf = (id: string) => widgetDef(def, id)?.widget.label ?? s.custom.find((c) => c.id === id)?.title ?? id;
  const groupOf = (id: string) => widgetDef(def, id)?.group.id ?? s.custom.find((c) => c.id === id)?.group ?? null;
  const groupKnown = (g: string) => groupsOf(def).some((x) => x.group.id === g);
  for (const op of ops) {
    switch (op.op) {
      case "hide_widget": case "show_widget": {
        const builtin = widgetDef(def, op.id);
        const custom = s.custom.find((c) => c.id === op.id);
        if (!builtin && !custom) return { error: `No widget "${op.id}" on ${def.label} — get_dashboard_layout lists them.` };
        if (custom) {
          if (op.op === "hide_widget") { s.custom = s.custom.filter((c) => c.id !== op.id); changes.push({ label: custom.title, before: "shown", after: "removed" }); }
          break;
        }
        s.hidden = toggle(s.hidden, op.id, op.op === "hide_widget", builtin!.widget.label) ?? s.hidden;
        break;
      }
      case "move_widget": {
        const from = groupOf(op.id);
        if (!from) return { error: `No widget "${op.id}" on ${def.label}.` };
        const custom = s.custom.find((c) => c.id === op.id);
        let to = from;
        if (op.group && op.group !== from) {
          if (!groupKnown(op.group)) return { error: `No group "${op.group}" on ${def.label}.` };
          if (!custom) return { error: `"${labelOf(op.id)}" is the page's own: it stays in its group (${from}); hide it, or reorder it within the group.` };
          custom.group = op.group;
          to = op.group;
          s.order[from] = (s.order[from] ?? []).filter((x) => x !== op.id);
        }
        const next = moved(groupIds(s, def, to), op.id, op);
        if (!next) return { error: `No widget "${op.before}" in ${to} to put "${labelOf(op.id)}" before.` };
        s.order[to] = next;
        changes.push({ label: labelOf(op.id), before: `in ${from}`, after: `in ${to}, ${op.position === "start" ? "first" : op.before ? `before ${labelOf(op.before)}` : "last"}` });
        break;
      }
      case "add_chart": {
        if (!groupKnown(op.group)) return { error: `No group "${op.group}" on ${def.label} — get_dashboard_layout lists them.` };
        if (s.custom.length >= DASHBOARD_LIMITS.customPerPage) return { error: `${def.label} carries ${DASHBOARD_LIMITS.customPerPage} custom charts already — remove one first.` };
        const base = op.id && ID_RE.test(op.id) ? op.id : slug(op.title);
        let id = base;
        for (let n = 2; widgetDef(def, id) || s.custom.some((c) => c.id === id); n++) id = `${base}-${n}`;
        const c = readCustomChart({ id, group: op.group, title: op.title, about: op.about, sql: op.sql, chart: op.chart, span: op.span }, def);
        if (!c) return { error: `The chart "${op.title}" is not whole: it needs a title, a query and a chart with its type.` };
        s.custom = [...s.custom, c];
        changes.push({ label: c.title, before: "—", after: `a ${String(c.chart.type)} chart in ${c.group} (${c.span})` });
        break;
      }
      case "edit_chart": {
        const c = s.custom.find((x) => x.id === op.id);
        if (!c) return { error: `No custom chart "${op.id}" on ${def.label}.` };
        // the fields given replace the chart's; readCustomChart reads the known ones alone
        const patch = Object.fromEntries(Object.entries(op).filter(([k, v]) => k !== "op" && k !== "id" && v !== undefined));
        const next = readCustomChart({ ...c, ...patch }, def);
        if (!next) return { error: `The chart "${c.title}" would not be whole after that change.` };
        s.custom = s.custom.map((x) => (x.id === op.id ? next : x));
        if (next.group !== c.group) s.order[c.group] = (s.order[c.group] ?? []).filter((x) => x !== op.id);
        changes.push({ label: c.title, before: "as it is", after: `${op.sql !== undefined ? "a new query" : "the same query"}${op.chart !== undefined ? ", new chart options" : ""}${op.title !== undefined && op.title !== c.title ? `, titled "${next.title}"` : ""}${next.group !== c.group ? `, in ${next.group}` : ""}` });
        break;
      }
      case "remove_chart": {
        const c = s.custom.find((x) => x.id === op.id);
        if (!c) return { error: `No custom chart "${op.id}" on ${def.label}.` };
        s.custom = s.custom.filter((x) => x.id !== op.id);
        changes.push({ label: c.title, before: "shown", after: "removed" });
        break;
      }
      case "hide_section": case "show_section": {
        const sec = def.sections.find((x) => x.id === op.id);
        if (!sec) return { error: `No section "${op.id}" on ${def.label}.` };
        if (op.op === "hide_section" && def.sections.length === 1) return { error: `${def.label} has one section: hide its widgets instead.` };
        s.sections.hidden = toggle(s.sections.hidden, op.id, op.op === "hide_section", `Section: ${sec.label}`) ?? s.sections.hidden;
        break;
      }
      case "move_section": {
        const sec = def.sections.find((x) => x.id === op.id);
        if (!sec) return { error: `No section "${op.id}" on ${def.label}.` };
        const next = moved(sectionIds(s, def), op.id, op);
        if (!next) return { error: `No section "${op.before}" on ${def.label} to put "${sec.label}" before.` };
        s.sections.order = next;
        changes.push({ label: `Section: ${sec.label}`, before: "its place", after: op.position === "start" ? "first" : op.before ? `before ${def.sections.find((x) => x.id === op.before)?.label ?? op.before}` : "last" });
        break;
      }
      case "hide_filter": case "show_filter": {
        const f = def.filters.find((x) => x.id === op.id);
        if (!f) return { error: `No filter "${op.id}" on ${def.label}.` };
        s.filters.hidden = toggle(s.filters.hidden, op.id, op.op === "hide_filter", `Filter: ${f.label}`) ?? s.filters.hidden;
        break;
      }
      case "set_filter_default": {
        const f = def.filters.find((x) => x.id === op.id);
        if (!f) return { error: `No filter "${op.id}" on ${def.label}.` };
        if (!f.key) return { error: `The ${f.label} filter takes no default.` };
        if (op.value !== null && !f.values?.includes(op.value)) return { error: `The ${f.label} filter's default is one of ${f.values?.join(", ")}.` };
        const before = s.filters.defaults[op.id] ?? null;
        if (before === op.value) break;
        if (op.value === null) delete s.filters.defaults[op.id]; else s.filters.defaults[op.id] = op.value;
        changes.push({ label: `Default ${f.label}`, before: before ?? "none", after: op.value ?? "none" });
        break;
      }
      case "reset":
        s = structuredClone(EMPTY_SPEC);
        changes.push({ label: def.label, before: "as arranged", after: "as the app draws it" });
        break;
    }
  }
  if (changes.length === 0) return { error: "Nothing would change — the page is arranged so already." };
  return { spec: s, changes };
}

/** The page as the assistant reads it: every section, group and widget with
 *  whether it shows and where, the custom charts, the filters. */
export function dashboardView(spec: DashboardSpec, def: PageDef) {
  const custom = new Map(spec.custom.map((c) => [c.id, c]));
  return {
    page: def.page, path: def.path, label: def.label,
    sections: sectionIds(spec, def).map((sid) => {
      const section = def.sections.find((s) => s.id === sid)!;
      return {
        id: section.id, label: section.label, shown: !spec.sections.hidden.includes(sid),
        groups: section.groups.map((g) => ({
          id: g.id, label: g.label,
          widgets: groupIds(spec, def, g.id).map((id) => {
            const c = custom.get(id);
            if (c) return { id, label: c.title, kind: "custom chart", shown: true, span: c.span, sql: c.sql, chart: c.chart, about: c.about };
            const w = widgetDef(def, id)!.widget;
            return { id, label: w.label, kind: w.kind, shown: !spec.hidden.includes(id) };
          }),
        })),
      };
    }),
    filters: def.filters.map((f) => ({ id: f.id, label: f.label, shown: !spec.filters.hidden.includes(f.id), ...(f.key ? { default: spec.filters.defaults[f.id] ?? null, values: f.values } : {}) })),
  };
}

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
