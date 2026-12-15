import "server-only";
import { columnKeys, ordersFromPrefs, orderPref, tableKey, MAX_TABLE_ORDERS, TABLE_ORDER_PREFIX } from "@/lib/domain/columnOrder";
import { isTableOrderPrefKey } from "@/lib/domain/userPrefs";
import { checkColours, checkTableView, DEFAULT_COLOURS, isViewTable, VIEW_TABLES, type ColourLimits, type TableView } from "@/lib/domain/viewSettings";
import { getUserPrefsByPrefix, saveUserPrefOf } from "@/lib/server/userPrefs";
import { readViewSettings, saveColours, saveTableView, viewSettingRows } from "@/lib/server/viewSettings";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// The screens' looks through the API (ADR 0115, #875, Beda 15-12 "ضيف"): what a table opens with (its sort and column
// filters), its saved views and the progress colour limits are data (ViewSetting), and a table's column order and hidden
// columns are the account's own layout (the one a column head's drag keeps, lib/domain/columnOrder.ts). Each is changed
// on a card, with no release; the next page load shows it.

const TABLE = { type: "string", maxLength: 40, description: "The table's id (get_view_settings lists them with their columns)." } as const;
const JSON_TEXT = { type: "string", maxLength: 20_000 } as const;
const parsed = (raw: unknown): unknown => {
  if (raw === null || typeof raw !== "string") return raw;
  try { return JSON.parse(raw); } catch { return "not JSON"; }
};
const looks = (v: TableView | null) => (v ? JSON.stringify(v) : "as it comes");

export const getViewSettings: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_view_settings", title: "Reading the screens' looks", access: "views.define",
  description: "The screens' looks kept as data (ADR 0115): `tables` = every table a view can be kept for (its id, screen, title and columns: id -> head), `stored` = the views and colour limits as kept (a table view = { sort: { col, dir }, filters: { col: [values kept, as the column's list shows them] }, views: [{ name, sort?, filters? }] }; colours = { low, high }: a share under low is red, from high on green, amber between; default 0.5 / 1), and `layouts` = this account's own column order and hidden columns per table (page|hash -> { o: heads in order, h: heads hidden }). Change them with propose_table_view, propose_colour_limits and propose_table_layout.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async (_i, ctx) => {
    const [stored, live, prefs] = await Promise.all([viewSettingRows(), readViewSettings(), getUserPrefsByPrefix(ctx.user.id, TABLE_ORDER_PREFIX, MAX_TABLE_ORDERS)]);
    return json({ tables: VIEW_TABLES, stored, colours: live.colours, defaultColours: DEFAULT_COLOURS, layouts: ordersFromPrefs(prefs) });
  }, "read the screens' looks"),
};

const tableViewCard: ActionDef<{ table: string; view: unknown }> = {
  name: "propose_table_view", title: "Set a table's view", access: "views.define", screens: [],
  description: "PROPOSE what a table opens with and its saved views (ADR 0115): view = JSON text { sort?, filters?, views? } over the table's own column ids (get_view_settings), or null to open it plain again. No release: the next page load shows it; the views are picked from the page's View list. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, required: ["table", "view"], properties: { table: TABLE, view: { ...JSON_TEXT, type: ["string", "null"], description: "The view as JSON text, or null." } } },
  parse: (raw) => (typeof raw.table !== "string" ? "table is a text" : { table: raw.table, view: parsed(raw.view) }),
  async prepare(i) {
    if (!isViewTable(i.table)) return `"${i.table}" is not a table (${Object.keys(VIEW_TABLES).join(", ")}).`;
    const c = i.view === null ? null : checkTableView(i.table, i.view);
    if (c && !c.ok) return `The view does not pass the check:\n- ${c.errors.join("\n- ")}`;
    const now = (await readViewSettings()).tables[i.table] ?? null, next = c?.value ?? null;
    if (looks(now) === looks(next)) return `${VIEW_TABLES[i.table].title} already opens so: nothing to change.`;
    return {
      title: `Set the view of ${VIEW_TABLES[i.table].title}`,
      summary: `How ${VIEW_TABLES[i.table].title} (${VIEW_TABLES[i.table].screen}) opens, by the person through the API: no release.`,
      changes: [{ label: "View", before: looks(now), after: looks(next) }],
      risk: "low",
      snapshot: { view: next as Record<string, unknown> | null, was: looks(now) },
    };
  },
  async recheck(i, snapshot) {
    return isViewTable(i.table) && looks((await readViewSettings()).tables[i.table] ?? null) === snapshot.was ? null : `${i.table} changed since the card was made.`;
  },
  async execute(i, by, snapshot) {
    if (!isViewTable(i.table)) return "No such table.";
    await saveTableView(i.table, snapshot.view as TableView | null, by.name ?? by.email ?? null);
    return `Set the view of ${VIEW_TABLES[i.table].title}, by ${by.name} through the API.`;
  },
};

const coloursCard: ActionDef<{ low: number | null; high: number | null }> = {
  name: "propose_colour_limits", title: "Set the progress colour limits", access: "views.define", screens: [],
  description: `PROPOSE the progress colour limits (ADR 0115): a share under low is red, from high on green, amber between (the Plan Tracker's rings, cards and achievement, the Summary's progress, a report meter with no tone of its own reads the default). Both null = back to the app's own (${DEFAULT_COLOURS.low} / ${DEFAULT_COLOURS.high}). It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.`,
  schema: { type: "object", additionalProperties: false, required: ["low", "high"], properties: { low: { type: ["number", "null"], description: "e.g. 0.5 = 50%" }, high: { type: ["number", "null"], description: "e.g. 1 = 100%" } } },
  parse: (raw) => ({ low: raw.low as number | null, high: raw.high as number | null }),
  async prepare(i) {
    let next: ColourLimits | null = null;
    if (i.low !== null || i.high !== null) {
      const c = checkColours({ low: i.low, high: i.high });
      if (!c.ok) return c.errors.join("; ");
      next = c.value;
    }
    const now = (await readViewSettings()).colours, after = next ?? DEFAULT_COLOURS;
    if (now.low === after.low && now.high === after.high) return "The limits already read so: nothing to change.";
    const words = (c: ColourLimits) => `red under ${Math.round(c.low * 100)}%, green from ${Math.round(c.high * 100)}%`;
    return {
      title: "Set the progress colour limits",
      summary: "The colours every progress share is drawn in, by the person through the API: no release.",
      changes: [{ label: "Limits", before: words(now), after: words(after) }],
      risk: "low",
      snapshot: { next: next as Record<string, unknown> | null, was: JSON.stringify(now) },
    };
  },
  async recheck(_i, snapshot) {
    return JSON.stringify((await readViewSettings()).colours) === snapshot.was ? null : "The limits changed since the card was made.";
  },
  async execute(_i, by, snapshot) {
    await saveColours(snapshot.next as ColourLimits | null, by.name ?? by.email ?? null);
    return `Set the progress colour limits, by ${by.name} through the API.`;
  },
};

interface LayoutIn { page: string; columns: string[]; hidden: string[]; reset: boolean }
const names = (v: unknown) => (Array.isArray(v) && v.length <= 120 && v.every((x) => typeof x === "string" && x.trim()) ? (v as string[]).map((x) => x.trim()) : null);

const layoutCard: ActionDef<LayoutIn> = {
  name: "propose_table_layout", title: "Set a table's column order", access: "views.define", screens: [],
  description: "PROPOSE a table's column order and hidden columns on this account (the layout a column head's drag keeps, ADR 0115): page = the screen's address (e.g. /log/mtr), columns = EVERY column of the table in the order wanted, each by its head as the screen writes it (or a sheet column's id where the head carries one; get_view_settings `layouts` shows the names a table is kept by), hidden = the heads to hide (among columns); reset = true puts the table back in its own order with every column shown. The table is known by its page and its set of columns, so name them all. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: {
    type: "object", additionalProperties: false, required: ["page", "columns"],
    properties: {
      page: { type: "string", maxLength: 120, description: "The screen's address, from /." },
      columns: { type: "array", items: { type: "string", maxLength: 80 }, maxItems: 120 },
      hidden: { type: "array", items: { type: "string", maxLength: 80 }, maxItems: 120 },
      reset: { type: "boolean" },
    },
  },
  parse(raw) {
    const page = typeof raw.page === "string" && raw.page.startsWith("/") ? raw.page.split("?")[0] : null;
    const columns = names(raw.columns), hidden = raw.hidden === undefined ? [] : names(raw.hidden);
    if (!page) return "page is the screen's address, from /";
    if (!columns || columns.length < 2) return "columns are the table's heads, at least two";
    if (!hidden || hidden.some((h) => !columns.includes(h))) return "hidden are heads among columns";
    if (hidden.length >= columns.length) return "at least one column stays shown";
    return { page, columns, hidden, reset: raw.reset === true };
  },
  async prepare(i, ctx) {
    const keys = columnKeys(i.columns), key = tableKey(i.page, keys);
    const pref = orderPref(key, i.reset ? undefined : { o: keys, h: columnKeys(i.hidden) });
    if (!isTableOrderPrefKey(pref.key)) return "That page and those columns make no table key.";
    const had = ordersFromPrefs(await getUserPrefsByPrefix(ctx.user.id, TABLE_ORDER_PREFIX, MAX_TABLE_ORDERS))[key] ?? null;
    return {
      title: `Set the columns of a table on ${i.page}`,
      summary: "This account's own layout of the table (its column order and hidden columns), by the person through the API: no release.",
      changes: [
        { label: "Order", before: had ? had.o.join(" · ") : "its own", after: i.reset ? "its own" : keys.join(" · ") },
        { label: "Hidden", before: had?.h.join(" · ") || "none", after: i.reset ? "none" : i.hidden.join(" · ") || "none" },
      ],
      risk: "low",
      snapshot: { key: pref.key, value: pref.value },
    };
  },
  async execute(_i, by, snapshot) {
    const key = snapshot.key as string;
    if (!isTableOrderPrefKey(key)) return "No such table key.";
    await saveUserPrefOf(by.id, key, snapshot.value as string);
    return `Set a table's columns on ${by.name}'s account through the API.`;
  },
};

export const VIEW_SETTING_TOOLS = [getViewSettings, proposeTool(tableViewCard), proposeTool(coloursCard), proposeTool(layoutCard)] as const;
