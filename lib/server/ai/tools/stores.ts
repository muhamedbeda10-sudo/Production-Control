import "server-only";
import {
  AI_STORE_LIMITS, STORE_COLUMN_TYPES, STORE_FILTER_OPS, cleanColumnLabel, cleanColumns, cleanRowValues, cleanStoreName, columnNamed,
  filterStoreRows, rowByLabel, rowsWord, storeColumnsOf, storeRowDataOf, storeTotals,
  type StoreColumn, type StoreColumnType, type StoreFilterOp, type StoreRowData,
} from "@/lib/domain/aiStores";
import { cell, type AiChange } from "@/lib/domain/aiActions";
import type { ArraySchema, ObjectSchema } from "@/lib/domain/aiInput";
import { addRows, clashError, createStore, deleteRows, deleteStore, findStore, listStores, nameClash, restoreDeletedStore, rowsById, setRows, storeRows, updateStore, usedKeys, type StoreDef } from "@/lib/server/ai/stores";
import type { ReadTool, WriteTool } from "./types";

// The assistant's own tables for the assistant (lib/domain/aiStores.ts): it
// makes a store when someone asks it to keep one, fills it from what they
// tell it (or from a BOM, an order, a look-up), keeps it up to date by the
// store's rules, and answers from it at once. Read by anyone the assistant is
// opened to; changed only for a person with AI — its own tables. Each change
// runs at once and is undone from its card; removing rows waits for an
// approval like every deletion.

const STORE = { type: "string", minLength: 1, maxLength: 80, description: "The store — its #id or its name." } as const;

const VALUES: ArraySchema = {
  type: "array",
  minItems: 1,
  maxItems: AI_STORE_LIMITS.columns,
  description: "The row's values, one per column — a column by its label or key; a number, date (YYYY-MM-DD) or yes/no written as text; null or \"\" empties it.",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["column", "value"],
    properties: {
      column: { type: "string", minLength: 1, maxLength: 80 },
      value: { type: ["string", "null"], maxLength: AI_STORE_LIMITS.text },
    },
  },
};

const COLUMN_DEF: ObjectSchema = {
  type: "object",
  additionalProperties: false,
  required: ["label", "type"],
  properties: {
    label: { type: "string", minLength: 1, maxLength: AI_STORE_LIMITS.label, description: "The column's name, in the words the person used." },
    type: { type: "string", enum: STORE_COLUMN_TYPES },
    required: { type: "boolean", description: "A row cannot be added without it." },
  },
};

interface Cell { column: string; value: string | null }
const valuesOf = (cells: readonly Cell[]) => Object.fromEntries(cells.map((c) => [c.column, c.value]));

/** A store in use, by #id or name — or why it cannot be worked on. */
async function storeFor(ref: string, o: { retired?: boolean } = {}): Promise<StoreDef | { error: string }> {
  const s = await findStore(ref);
  if (!s) return { error: `There is no store "${ref}" — list_ai_stores lists them.` };
  if (!s.active && !o.retired) return { error: `The store "${s.name}" is retired — bring it back first (set_ai_store_active).` };
  return s;
}

/** A row as one line of a card. */
const rowLine = (columns: readonly StoreColumn[], data: StoreRowData) =>
  columns.filter((c) => data[c.key] !== null && data[c.key] !== undefined).map((c) => `${c.label}: ${cell(data[c.key])}`).join(" · ") || "—";

const cut = <T,>(xs: readonly T[], n = 30) => xs.slice(0, n);

// ---- reading ----

export const listAiStoresTool: ReadTool<{ archived?: boolean }> = {
  kind: "read",
  name: "list_ai_stores",
  title: "Reading the stores",
  cacheable: true,
  description: "The tables you keep for the plant (your stores): each one's #id, name, what it is for, its columns, its rules and how many rows it holds. Their definitions are in your instructions too; read this for the row counts or the retired ones (archived: true).",
  schema: { type: "object", additionalProperties: false, properties: { archived: { type: "boolean", description: "Also the retired stores." } } },
  async run(i) {
    const stores = await listStores({ archived: i.archived });
    return {
      ok: true,
      text: JSON.stringify(stores.map((s) => ({ id: s.id, name: s.name, about: s.about, columns: s.columns, rules: s.rules, rows: s.rowCount, ...(s.active ? {} : { retired: true }), updatedBy: s.updatedBy, updatedAt: s.updatedAt }))),
    };
  },
};

interface ReadInput {
  store: string;
  filters?: { column: string; op: StoreFilterOp; value?: string | null }[];
  sort?: string;
  desc?: boolean;
  limit?: number;
  offset?: number;
}

export const readAiStoreTool: ReadTool<ReadInput> = {
  kind: "read",
  name: "read_ai_store",
  title: "Reading a store",
  loaded: true,
  cacheable: true,
  description: `Read the rows of one of your stores — filtered (every filter must hold: eq, ne, contains, gt, gte, lt, lte, empty, not_empty), sorted, a page at a time (at most ${AI_STORE_LIMITS.readRows}). It gives the rows that match with their ids, how many match, and each number column's total over them. Read it before answering about a store and before changing its rows (the row ids). For counts and sums grouped some way, query_database on "AiStoreRow" (its "data" is JSONB under the columns' keys, e.g. ("data"->>'qty')::numeric, WHERE "storeId" = <id>) is quicker.`,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["store"],
    properties: {
      store: STORE,
      filters: {
        type: "array",
        maxItems: 10,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["column", "op"],
          properties: {
            column: { type: "string", minLength: 1, maxLength: 80 },
            op: { type: "string", enum: STORE_FILTER_OPS },
            value: { type: ["string", "null"], maxLength: AI_STORE_LIMITS.text },
          },
        },
      },
      sort: { type: "string", maxLength: 80, description: "A column to sort by (else the order they were added)." },
      desc: { type: "boolean" },
      limit: { type: "integer", minimum: 1, maximum: AI_STORE_LIMITS.readRows },
      offset: { type: "integer", minimum: 0 },
    },
  },
  status: (i) => `Reading ${i.store}`,
  async run(i) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return { ok: false, text: s.error };
    const all = await storeRows(s.id);
    const f = filterStoreRows(s.columns, all, i.filters ?? [], i.sort ? { column: i.sort, desc: i.desc } : undefined);
    if ("error" in f) return { ok: false, text: f.error };
    const offset = i.offset ?? 0;
    const page = f.rows.slice(offset, offset + (i.limit ?? AI_STORE_LIMITS.readRows));
    return {
      ok: true,
      text: JSON.stringify({
        store: { id: s.id, name: s.name, ...(s.active ? {} : { retired: true }), columns: s.columns.map((c) => `${c.label} (${c.type})`), rules: s.rules || undefined },
        rows: page.map((r) => rowByLabel(s.columns, r)),
        matched: f.rows.length,
        total: all.length,
        ...(offset + page.length < f.rows.length ? { more: `${f.rows.length - offset - page.length} more — read again with offset ${offset + page.length}` } : {}),
        totals: storeTotals(s.columns, f.rows),
      }),
      links: [{ label: s.name, href: `/ai?store=${s.id}` }],
    };
  },
};

// ---- the stores themselves ----

interface CreateInput {
  name: string;
  about?: string;
  rules?: string;
  columns: { label: string; type: StoreColumnType; required?: boolean }[];
}

function cleanCreate(i: CreateInput): { name: string; about: string; rules: string; columns: StoreColumn[] } | { error: string } {
  const n = cleanStoreName(i.name);
  if ("error" in n) return n;
  const c = cleanColumns(i.columns);
  if ("error" in c) return c;
  return { name: n.name, about: (i.about ?? "").trim(), rules: (i.rules ?? "").trim(), columns: c.columns };
}

export const createAiStoreTool: WriteTool<CreateInput> = {
  kind: "write",
  name: "create_ai_store",
  title: "Making a store",
  area: "stores",
  risk: "low",
  description: `Make a table of your own (a store) when someone asks you to keep one — "a store for the extra units fabrication made", "a list of the dies we lent out" — with the columns they name (each text, number, date or bool), what it is for, and its rules: what to do when something happens ("when a unit is taken for an order, take it off and note the MO"; "when the quantity of an item drops under 5, tell the planner"). You follow its rules from then on, whenever you work on it — in a chat or an automation. Then fill it with add_ai_store_rows. Ask for the columns only when the person's words do not make them clear. At most ${AI_STORE_LIMITS.stores} stores.`,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["name", "columns"],
    properties: {
      name: { type: "string", minLength: 1, maxLength: AI_STORE_LIMITS.name, description: "A short name, in the person's words: \"Fabrication surplus units\"." },
      about: { type: "string", maxLength: AI_STORE_LIMITS.about, description: "What the store holds and what for, in a sentence." },
      rules: { type: "string", maxLength: AI_STORE_LIMITS.rules, description: "What to do when — the person's own rules for this store, in their words." },
      columns: { type: "array", minItems: 1, maxItems: AI_STORE_LIMITS.columns, items: COLUMN_DEF },
    },
  },
  async describe(i) {
    const c = cleanCreate(i);
    if ("error" in c) return c;
    const clash = await nameClash(c.name);
    if (clash) return { error: clashError(clash) };
    return {
      title: `New store: ${c.name}`,
      summary: `Keep a new table "${c.name}"${c.about ? ` — ${c.about}` : ""}, with the columns ${c.columns.map((x) => x.label).join(", ")}.`,
      changes: [
        { label: "Columns", before: "—", after: c.columns.map((x) => `${x.label} (${x.type}${x.required ? ", required" : ""})`).join(", ") },
        ...(c.rules ? [{ label: "Rules", before: "—", after: c.rules.slice(0, 300) }] : []),
      ],
      snapshot: { name: c.name.toLowerCase(), clash: null },
    };
  },
  async execute(i, ctx) {
    const c = cleanCreate(i);
    if ("error" in c) return { ok: false, error: c.error };
    const r = await createStore(c, ctx.user.name);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `The store "${c.name}" is #${r.id} — fill it with add_ai_store_rows.`, undo: { tool: "set_ai_store_active", input: { store: String(r.id), active: false } } };
  },
};

interface UpdateInput {
  store: string;
  name?: string;
  about?: string;
  rules?: string;
  addColumns?: { label: string; type: StoreColumnType; required?: boolean }[];
  renameColumns?: { column: string; label: string }[];
  removeColumns?: string[];
}

/** The definition after the change — or what is wrong. Removed columns are
 *  only taken off the definition: the rows keep their values, so the undo
 *  (or the column made again under its key) brings them back. */
async function updated(i: UpdateInput): Promise<{ before: StoreDef; next: StoreDef; changes: AiChange[] } | { error: string }> {
  const before = await storeFor(i.store);
  if ("error" in before) return before;
  const changes: AiChange[] = [];
  let name = before.name;
  if (i.name !== undefined) {
    const n = cleanStoreName(i.name);
    if ("error" in n) return n;
    if (n.name !== before.name) {
      const clash = await nameClash(n.name, before.id);
      if (clash) return { error: clashError(clash) };
      changes.push({ label: "Name", before: before.name, after: n.name });
      name = n.name;
    }
  }
  const about = i.about !== undefined ? i.about.trim() : before.about;
  if (about !== before.about) changes.push({ label: "What it is for", before: cell(before.about), after: cell(about) });
  const rules = i.rules !== undefined ? i.rules.trim() : before.rules;
  if (rules !== before.rules) changes.push({ label: "Rules", before: cell(before.rules.slice(0, 300)), after: cell(rules.slice(0, 300)) });
  let columns = [...before.columns];
  for (const r of i.renameColumns ?? []) {
    const col = columnNamed(columns, r.column);
    if (!col) return { error: `The store has no column "${r.column}".` };
    const l = cleanColumnLabel(r.label, columns, col.key);
    if ("error" in l) return l;
    const label = l.label;
    columns = columns.map((c) => (c.key === col.key ? { ...c, label } : c));
    changes.push({ label: `Column ${col.label}`, before: col.label, after: label });
  }
  for (const name of i.removeColumns ?? []) {
    const col = columnNamed(columns, name);
    if (!col) return { error: `The store has no column "${name}".` };
    columns = columns.filter((c) => c.key !== col.key);
    changes.push({ label: `Column ${col.label}`, before: `${col.label} (${col.type})`, after: "taken off" });
  }
  if (i.addColumns?.length) {
    // a key once used is never given to another column: a taken-off column's values stay on the rows
    const a = cleanColumns(i.addColumns, columns, [...before.columns.map((c) => c.key), ...(await usedKeys(before.id))]);
    if ("error" in a) return a;
    columns = [...columns, ...a.columns];
    for (const c of a.columns) changes.push({ label: `Column ${c.label}`, before: "—", after: `${c.type}${c.required ? ", required" : ""}` });
  }
  if (columns.length === 0) return { error: "A store keeps at least one column." };
  if (changes.length === 0) return { error: "That changes nothing in the store." };
  return { before, next: { ...before, name, about, rules, columns }, changes };
}

const defSnapshot = (s: StoreDef) => ({ id: s.id, name: s.name, about: s.about, rules: s.rules, columns: s.columns, active: s.active });

export const updateAiStoreTool: WriteTool<UpdateInput> = {
  kind: "write",
  name: "update_ai_store",
  title: "Changing a store",
  area: "stores",
  risk: "low",
  description: "Change one of your stores: its name, what it is for, its rules (pass the whole new text — read the old one in your instructions), and its columns — add new ones, rename them, or take some off (their values stay on the rows, so the undo brings them back). For its rows use add_/update_/delete_ai_store_rows.",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["store"],
    properties: {
      store: STORE,
      name: { type: "string", minLength: 1, maxLength: AI_STORE_LIMITS.name },
      about: { type: "string", maxLength: AI_STORE_LIMITS.about },
      rules: { type: "string", maxLength: AI_STORE_LIMITS.rules },
      addColumns: { type: "array", maxItems: AI_STORE_LIMITS.columns, items: COLUMN_DEF },
      renameColumns: {
        type: "array",
        maxItems: AI_STORE_LIMITS.columns,
        items: { type: "object", additionalProperties: false, required: ["column", "label"], properties: { column: { type: "string", minLength: 1, maxLength: 80 }, label: { type: "string", minLength: 1, maxLength: AI_STORE_LIMITS.label } } },
      },
      removeColumns: { type: "array", maxItems: AI_STORE_LIMITS.columns, items: { type: "string", minLength: 1, maxLength: 80 } },
    },
  },
  async describe(i) {
    const u = await updated(i);
    if ("error" in u) return u;
    return { title: `Change the store "${u.before.name}"`, summary: `${u.changes.length} change${u.changes.length === 1 ? "" : "s"} to the store "${u.before.name}".`, changes: u.changes, snapshot: defSnapshot(u.before) };
  },
  async execute(i, ctx) {
    const u = await updated(i);
    if ("error" in u) return { ok: false, error: u.error };
    const r = await updateStore(u.before.id, u.next, ctx.user.name);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `The store "${u.next.name}" is changed.`, undo: { tool: "restore_ai_store", input: { store: String(u.before.id), def: JSON.stringify(defSnapshot(u.before)) } } };
  },
};

/** The undo of update_ai_store: the definition as it was. */
export const restoreAiStoreTool: WriteTool<{ store: string; def: string }> = {
  kind: "write",
  name: "restore_ai_store",
  title: "Putting a store back",
  internal: true,
  area: "stores",
  risk: "low",
  description: "Put a store's definition back as it was (the undo of update_ai_store).",
  schema: { type: "object", additionalProperties: false, required: ["store", "def"], properties: { store: STORE, def: { type: "string", minLength: 2 } } },
  async describe(i) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return s;
    return { title: `Put the store "${s.name}" back`, summary: `The store "${s.name}" as it was before the assistant's change.`, changes: [{ label: s.name, before: "as changed", after: "as before" }], snapshot: defSnapshot(s) };
  },
  async execute(i, ctx) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return { ok: false, error: s.error };
    let old: Record<string, unknown>;
    try {
      old = JSON.parse(i.def) as Record<string, unknown>;
    } catch {
      return { ok: false, error: "The old store cannot be read." };
    }
    const columns = storeColumnsOf(old.columns);
    if (typeof old.name !== "string" || columns.length === 0) return { ok: false, error: "The old store cannot be read." };
    const r = await updateStore(s.id, { name: old.name, about: String(old.about ?? ""), rules: String(old.rules ?? ""), columns, active: old.active !== false }, ctx.user.name);
    return r.ok ? { ok: true, message: `The store "${old.name}" is back as it was.` } : { ok: false, error: r.error };
  },
};

export const setAiStoreActiveTool: WriteTool<{ store: string; active: boolean }> = {
  kind: "write",
  name: "set_ai_store_active",
  title: "Retiring a store, or bringing it back",
  area: "stores",
  risk: "low",
  description: "Retire one of your stores (you are no longer told it and stop keeping it; its rows stay on record) or bring a retired one back. To remove a store for good, rows and all, when the person asks to delete it, use delete_ai_store.",
  schema: { type: "object", additionalProperties: false, required: ["store", "active"], properties: { store: STORE, active: { type: "boolean", description: "false = retire, true = bring back." } } },
  async describe(i) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return s;
    if (s.active === i.active) return { error: `The store "${s.name}" is ${s.active ? "in use" : "retired"} already.` };
    return {
      title: `${i.active ? "Bring back" : "Retire"} the store "${s.name}"`,
      summary: `${i.active ? "Bring back" : "Retire"} the store "${s.name}"${i.active ? "" : " — its rows stay on record"}.`,
      changes: [{ label: s.name, before: s.active ? "in use" : "retired", after: i.active ? "in use" : "retired" }],
      snapshot: defSnapshot(s),
    };
  },
  async execute(i, ctx) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return { ok: false, error: s.error };
    const r = await updateStore(s.id, { ...s, active: i.active }, ctx.user.name);
    return r.ok ? { ok: true, message: `The store "${s.name}" is ${i.active ? "back in use" : "retired"}.`, undo: { tool: "set_ai_store_active", input: { store: String(s.id), active: !i.active } } } : { ok: false, error: r.error };
  },
};

export const deleteAiStoreTool: WriteTool<{ store: string }> = {
  kind: "write",
  name: "delete_ai_store",
  title: "Deleting a store",
  area: "stores",
  risk: "destructive",
  description: "Delete one of your stores for good — its columns, rules and every row — when the person asks you to delete it (in use or retired). It waits for their approval, and can be undone from its card (the store comes back with its rows). To stop keeping a store but keep its rows on record, retire it instead (set_ai_store_active).",
  schema: { type: "object", additionalProperties: false, required: ["store"], properties: { store: STORE } },
  async describe(i) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return s;
    const rows = await storeRows(s.id);
    return {
      title: `Delete the store "${s.name}"`,
      summary: `Delete the store "${s.name}" with its ${rowsWord(rows.length)}, for everyone.`,
      changes: [
        { label: s.name, before: `${s.active ? "in use" : "retired"} · ${rowsWord(rows.length)} · ${s.columns.map((c) => c.label).join(", ")}`, after: "deleted" },
        ...cut(rows, 10).map((r) => ({ label: `#${r.id}`, before: rowLine(s.columns, r.data), after: "deleted" })),
        ...(rows.length > 10 ? [{ label: `… ${rows.length - 10} more`, before: "rows", after: "deleted" }] : []),
      ],
      snapshot: { store: defSnapshot(s), rows: rows.map((r) => ({ id: r.id, data: r.data })) },
    };
  },
  async execute(i, ctx) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return { ok: false, error: s.error };
    const r = await deleteStore(s.id, ctx.user.name);
    if (!r.ok) return { ok: false, error: r.error };
    return {
      ok: true,
      message: `The store "${s.name}" and its ${rowsWord(r.rows.length)} are deleted.`,
      undo: { tool: "restore_deleted_ai_store", input: { def: JSON.stringify(defSnapshot(r.def)), rows: JSON.stringify(r.rows) } },
    };
  },
};

/** The undo of delete_ai_store: the store back under its #id, with its rows. */
export const restoreDeletedAiStoreTool: WriteTool<{ def: string; rows: string }> = {
  kind: "write",
  name: "restore_deleted_ai_store",
  title: "Putting a deleted store back",
  internal: true,
  area: "stores",
  risk: "low",
  description: "Put a deleted store back with its rows (the undo of delete_ai_store).",
  schema: { type: "object", additionalProperties: false, required: ["def", "rows"], properties: { def: { type: "string", minLength: 2 }, rows: { type: "string", minLength: 2 } } },
  async describe(i) {
    const d = deletedOf(i);
    if (!d) return { error: "The deleted store cannot be read." };
    const there = await findStore(d.def.id);
    return { title: `Put the store "${d.def.name}" back`, summary: `The store "${d.def.name}" back with its ${rowsWord(d.rows.length)}.`, changes: [{ label: d.def.name, before: "deleted", after: rowsWord(d.rows.length) }], snapshot: { there: there?.id ?? null } };
  },
  async execute(i, ctx) {
    const d = deletedOf(i);
    if (!d) return { ok: false, error: "The deleted store cannot be read." };
    const r = await restoreDeletedStore(d, ctx.user.name);
    return r.ok ? { ok: true, message: `The store "${d.def.name}" is back with its ${rowsWord(d.rows.length)}.` } : { ok: false, error: r.error };
  },
};

/** The undo's input read back: the store's definition and its rows. */
function deletedOf(i: { def: string; rows: string }): { def: StoreDef; rows: { id: number; data: StoreRowData }[] } | null {
  const rows = rowsFromText(i.rows);
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(i.def) as Record<string, unknown>;
  } catch {
    return null;
  }
  const columns = storeColumnsOf(o.columns);
  if (!rows || !Number.isInteger(o.id) || typeof o.name !== "string" || columns.length === 0) return null;
  return { def: { id: o.id as number, name: o.name, about: String(o.about ?? ""), rules: String(o.rules ?? ""), columns, active: o.active !== false, updatedBy: "", updatedAt: "" }, rows };
}

// ---- the rows ----

interface AddInput {
  store: string;
  rows: { values: Cell[] }[];
}

async function cleanAdd(i: AddInput): Promise<{ s: StoreDef; rows: StoreRowData[] } | { error: string }> {
  const s = await storeFor(i.store);
  if ("error" in s) return s;
  const rows: StoreRowData[] = [];
  for (const [n, r] of i.rows.entries()) {
    const c = cleanRowValues(s.columns, valuesOf(r.values));
    if ("error" in c) return { error: `Row ${n + 1}: ${c.error}` };
    rows.push(c.data);
  }
  return { s, rows };
}

export const addAiStoreRowsTool: WriteTool<AddInput> = {
  kind: "write",
  name: "add_ai_store_rows",
  title: "Adding to a store",
  area: "stores",
  risk: "low",
  description: `Add rows to one of your stores — what the person tells you, or what you read off a BOM, an order, the tracker or a file for them (read it first; never guess a figure). Up to ${AI_STORE_LIMITS.rowsPerCall} rows a call. Keep to the store's rules. To change a row that is there already, use update_ai_store_rows instead of adding it twice.`,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["store", "rows"],
    properties: {
      store: STORE,
      rows: { type: "array", minItems: 1, maxItems: AI_STORE_LIMITS.rowsPerCall, items: { type: "object", additionalProperties: false, required: ["values"], properties: { values: VALUES } } },
    },
  },
  async describe(i) {
    const c = await cleanAdd(i);
    if ("error" in c) return c;
    const n = c.rows.length;
    return {
      title: `Add ${rowsWord(n)} to "${c.s.name}"`,
      summary: `Add ${rowsWord(n)} to the store "${c.s.name}".`,
      changes: [...cut(c.rows).map((d, k) => ({ label: `New row ${k + 1}`, before: "—", after: rowLine(c.s.columns, d) })), ...(n > 30 ? [{ label: `… ${n - 30} more`, before: "—", after: "new rows" }] : [])],
      snapshot: { store: defSnapshot(c.s) },
    };
  },
  async execute(i, ctx) {
    const c = await cleanAdd(i);
    if ("error" in c) return { ok: false, error: c.error };
    const r = await addRows(c.s.id, c.rows.map((data) => ({ data })), ctx.user.name);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `${rowsWord(r.ids.length)} added to "${c.s.name}" (#${r.ids.join(", #")}).`, undo: { tool: "delete_ai_store_rows", input: { store: String(c.s.id), ids: r.ids } } };
  },
};

interface UpdateRowsInput {
  store: string;
  rows: { id: number; values: Cell[] }[];
}

async function cleanUpdateRows(i: UpdateRowsInput): Promise<{ s: StoreDef; before: Map<number, StoreRowData>; was: { id: number; data: StoreRowData }[]; next: { id: number; data: StoreRowData }[] } | { error: string }> {
  const s = await storeFor(i.store);
  if ("error" in s) return s;
  const ids = i.rows.map((r) => r.id);
  if (new Set(ids).size !== ids.length) return { error: "A row is named twice — give each row once, with all its changes." };
  const found = await rowsById(s.id, ids);
  const before = new Map(found.map((r) => [r.id, r.data]));
  const next: { id: number; data: StoreRowData }[] = [];
  for (const r of i.rows) {
    const was = before.get(r.id);
    if (!was) return { error: `Row #${r.id} is not in the store "${s.name}" — read_ai_store gives the ids.` };
    const c = cleanRowValues(s.columns, valuesOf(r.values), { partial: true });
    if ("error" in c) return { error: `Row #${r.id}: ${c.error}` };
    next.push({ id: r.id, data: { ...was, ...c.data } });
  }
  return { s, before, was: found.map((r) => ({ id: r.id, data: r.data })), next };
}

export const updateAiStoreRowsTool: WriteTool<UpdateRowsInput> = {
  kind: "write",
  name: "update_ai_store_rows",
  title: "Changing a store's rows",
  area: "stores",
  risk: "low",
  description: `Change rows of one of your stores by their ids (read_ai_store gives them): only the columns you name change. Up to ${AI_STORE_LIMITS.rowsPerCall} rows a call. Keep to the store's rules (a quantity taken, a status moved on).`,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["store", "rows"],
    properties: {
      store: STORE,
      rows: { type: "array", minItems: 1, maxItems: AI_STORE_LIMITS.rowsPerCall, items: { type: "object", additionalProperties: false, required: ["id", "values"], properties: { id: { type: "integer", minimum: 1 }, values: VALUES } } },
    },
  },
  async describe(i) {
    const c = await cleanUpdateRows(i);
    if ("error" in c) return c;
    const changes: AiChange[] = [];
    for (const r of c.next) {
      const was = c.before.get(r.id)!;
      for (const col of c.s.columns) {
        if (cell(was[col.key]) !== cell(r.data[col.key])) changes.push({ label: `#${r.id} ${col.label}`, before: cell(was[col.key]), after: cell(r.data[col.key]) });
      }
    }
    if (changes.length === 0) return { error: "Those rows read so already." };
    return {
      title: `Change ${rowsWord(c.next.length)} of "${c.s.name}"`,
      summary: `Change ${rowsWord(c.next.length)} of the store "${c.s.name}".`,
      changes: cut(changes, 40),
      snapshot: c.was,
    };
  },
  async execute(i, ctx) {
    const c = await cleanUpdateRows(i);
    if ("error" in c) return { ok: false, error: c.error };
    const r = await setRows(c.s.id, c.next, ctx.user.name);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `${rowsWord(c.next.length)} of "${c.s.name}" changed.`, undo: { tool: "set_ai_store_rows", input: { store: String(c.s.id), rows: JSON.stringify(c.was) } } };
  },
};

/** Rows given back whole, as JSON text — the undo tools' input. */
function rowsFromText(text: string): { id: number; data: StoreRowData }[] | null {
  try {
    const raw = JSON.parse(text) as unknown;
    if (!Array.isArray(raw)) return null;
    const out = raw.map((r) => ({ id: Number((r as { id?: unknown }).id), data: storeRowDataOf((r as { data?: unknown }).data) }));
    return out.every((r) => Number.isInteger(r.id) && r.id > 0) ? out : null;
  } catch {
    return null;
  }
}

/** An undo's store and rows — or what is wrong. */
async function undoRows(i: { store: string; rows: string }): Promise<{ s: StoreDef; rows: { id: number; data: StoreRowData }[] } | { error: string }> {
  const s = await storeFor(i.store, { retired: true });
  if ("error" in s) return s;
  const rows = rowsFromText(i.rows);
  return rows ? { s, rows } : { error: "The old rows cannot be read." };
}

const ROWS_TEXT = { store: STORE, rows: { type: "string" as const, minLength: 2, description: "The rows as they were, as JSON text." } };

/** The undo of update_ai_store_rows: the rows' values as they were. */
export const setAiStoreRowsTool: WriteTool<{ store: string; rows: string }> = {
  kind: "write",
  name: "set_ai_store_rows",
  title: "Putting a store's rows back",
  internal: true,
  area: "stores",
  risk: "low",
  description: "Put rows of a store back as they were (the undo of update_ai_store_rows).",
  schema: { type: "object", additionalProperties: false, required: ["store", "rows"], properties: ROWS_TEXT },
  async describe(i) {
    const u = await undoRows(i);
    if ("error" in u) return u;
    const { s, rows } = u;
    const now = await rowsById(s.id, rows.map((r) => r.id));
    return { title: `Put ${rowsWord(rows.length)} of "${s.name}" back`, summary: `The rows of "${s.name}" as they were before the assistant's change.`, changes: rows.map((r) => ({ label: `#${r.id}`, before: "as changed", after: rowLine(s.columns, r.data) })), snapshot: now.map((r) => ({ id: r.id, data: r.data })) };
  },
  async execute(i, ctx) {
    const u = await undoRows(i);
    if ("error" in u) return { ok: false, error: u.error };
    const { s, rows } = u;
    const r = await setRows(s.id, rows, ctx.user.name);
    return r.ok ? { ok: true, message: `The rows of "${s.name}" are back as they were.` } : { ok: false, error: r.error };
  },
};

interface DeleteInput {
  store: string;
  ids: number[];
}

export const deleteAiStoreRowsTool: WriteTool<DeleteInput> = {
  kind: "write",
  name: "delete_ai_store_rows",
  title: "Removing rows from a store",
  area: "stores",
  risk: "destructive",
  description: `Remove rows from one of your stores by their ids (read_ai_store gives them) — waits for the person's approval, and can be undone. Up to ${AI_STORE_LIMITS.rowsPerCall} a call. When a store's rules say a row is used up or taken, prefer changing it (a quantity, a status) if the person may want its history.`,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["store", "ids"],
    properties: { store: STORE, ids: { type: "array", minItems: 1, maxItems: AI_STORE_LIMITS.rowsPerCall, items: { type: "integer", minimum: 1 } } },
  },
  async describe(i) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return s;
    const ids = [...new Set(i.ids)];
    const rows = await rowsById(s.id, ids);
    const missing = ids.find((id) => !rows.some((r) => r.id === id));
    if (missing) return { error: `Row #${missing} is not in the store "${s.name}".` };
    return {
      title: `Remove ${rowsWord(rows.length)} from "${s.name}"`,
      summary: `Remove ${rowsWord(rows.length)} from the store "${s.name}".`,
      changes: cut(rows).map((r) => ({ label: `#${r.id}`, before: rowLine(s.columns, r.data), after: "removed" })),
      snapshot: rows.map((r) => ({ id: r.id, data: r.data })),
    };
  },
  async execute(i, ctx) {
    const s = await storeFor(i.store, { retired: true });
    if ("error" in s) return { ok: false, error: s.error };
    const r = await deleteRows(s.id, [...new Set(i.ids)], ctx.user.name);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `${rowsWord(r.removed.length)} removed from "${s.name}".`, undo: { tool: "restore_ai_store_rows", input: { store: String(s.id), rows: JSON.stringify(r.removed) } } };
  },
};

/** The undo of delete_ai_store_rows: the rows again, under their own ids. */
export const restoreAiStoreRowsTool: WriteTool<{ store: string; rows: string }> = {
  kind: "write",
  name: "restore_ai_store_rows",
  title: "Putting removed rows back",
  internal: true,
  area: "stores",
  risk: "low",
  description: "Put removed rows of a store back (the undo of delete_ai_store_rows).",
  schema: { type: "object", additionalProperties: false, required: ["store", "rows"], properties: ROWS_TEXT },
  async describe(i) {
    const u = await undoRows(i);
    if ("error" in u) return u;
    const { s, rows } = u;
    const there = await rowsById(s.id, rows.map((r) => r.id));
    return { title: `Put ${rowsWord(rows.length)} back in "${s.name}"`, summary: `The rows removed from "${s.name}", back as they were.`, changes: cut(rows).map((r) => ({ label: `#${r.id}`, before: "removed", after: rowLine(s.columns, r.data) })), snapshot: there.map((r) => r.id) };
  },
  async execute(i, ctx) {
    const u = await undoRows(i);
    if ("error" in u) return { ok: false, error: u.error };
    const { s, rows } = u;
    const r = await addRows(s.id, rows, ctx.user.name);
    return r.ok ? { ok: true, message: `${rowsWord(r.ids.length)} back in "${s.name}".` } : { ok: false, error: r.error };
  },
};

export const STORE_TOOLS = [
  listAiStoresTool, readAiStoreTool, createAiStoreTool, updateAiStoreTool, restoreAiStoreTool, setAiStoreActiveTool, deleteAiStoreTool, restoreDeletedAiStoreTool,
  addAiStoreRowsTool, updateAiStoreRowsTool, setAiStoreRowsTool, deleteAiStoreRowsTool, restoreAiStoreRowsTool,
] as const;
