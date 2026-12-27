import "server-only";
import { checkTableLook, type TableLookKind } from "@/lib/domain/tableLook";
import { isUserPrefKey, MAX_NEW_PREFS, NEW_PREFIX, USER_PREF_MAX } from "@/lib/domain/userPrefs";
import { UserError } from "@/lib/server/errors";
import { getUserPrefsByPrefix, saveUserPrefOf } from "@/lib/server/userPrefs";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// The tables' looks through the API (ADR 0137): a table's sort, filters, column order, widths, hidden columns and saved
// views are the account's own, kept as the page keeps them itself. Changed on a card, with no release.

const looksOf = async (userId: number) => new Map((await getUserPrefsByPrefix(userId, NEW_PREFIX, MAX_NEW_PREFS)).map((p) => [p.key, p.value]));

export const getTableLooks: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_table_looks", title: "Reading the tables' looks", access: "views.define",
  description: "This account's own look of each table it changed: `table.<name>` = what the table opens with ({ sort: [{ id, desc }], filters, hidden: { column: true }, order: [column ids], widths: { column: px } }), `views.<name>` = its saved views ([{ name, state }]). The names: orders-station-<station>, orders-by-order-tr|lv|mb, orders-delay-record, order-papers-<line>, records-rows, records-look, records-attendance, records-stops, records-papers, records-machines, records-outside, handover-painted, handover-to-log, handover-log, handover-closed, handover-mtr, report-checks, today-lines, setup-<table>. A table not listed opens as it comes. Change one with propose_table_look.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async (_i, ctx) => json(Object.fromEntries([...(await looksOf(ctx.user.id))].map(([k, v]) => [k.slice(NEW_PREFIX.length), v]))), "read the tables' looks"),
};

interface LookIn { table: string; kind: TableLookKind; look: unknown }
const tableLookCard: ActionDef<LookIn> = {
  name: "propose_table_look", title: "Set a table's look", access: "views.define", screens: [],
  description: "PROPOSE a table's look on this account: kind `table` = what it opens with, kind `views` = its saved views (the whole list), look = JSON text in the shape get_table_looks gives, or null to open it plain again. Read get_table_looks first and send the whole look, not a part. No release: the next page load shows it. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, required: ["table", "kind", "look"], properties: {
    table: { type: "string", maxLength: 60, description: "The table's name (get_table_looks)." }, kind: { type: "string", enum: ["table", "views"] },
    look: { type: ["string", "null"], maxLength: 20_000, description: "The look as JSON text, or null." } } },
  parse(raw) {
    if (typeof raw.table !== "string" || (raw.kind !== "table" && raw.kind !== "views")) return "table is a table's name, kind is table or views";
    let look: unknown = raw.look ?? null;
    if (typeof look === "string") try { look = JSON.parse(look); } catch { return "look is not JSON"; }
    return { table: raw.table, kind: raw.kind, look };
  },
  async prepare(i, ctx) {
    const key = `${NEW_PREFIX}${i.kind}.${i.table}`;
    if (!isUserPrefKey(key)) return `"${i.table}" is not a table's name.`;
    const c = i.look === null ? null : checkTableLook(i.kind, i.look);
    if (c && !c.ok) return `The look does not pass the check: ${c.error}`;
    const was = (await looksOf(ctx.user.id)).get(key) ?? "", next = c ? JSON.stringify(c.value) : "";
    if (next.length > USER_PREF_MAX) return "The look is too long to keep.";
    if (was === next) return `${i.table} is kept so already: nothing to change.`;
    return {
      title: `Set ${i.kind === "views" ? "the saved views" : "the look"} of ${i.table}`, summary: "This account's own look of the table, by the person through the API: no release.",
      changes: [{ label: i.kind === "views" ? "Saved views" : "Look", before: was || "as it comes", after: next || "as it comes" }],
      risk: "low", snapshot: { key, was, next },
    };
  },
  async execute(i, by, snapshot) {
    const key = snapshot.key as string;
    if (!isUserPrefKey(key)) return "No such table.";
    if (((await looksOf(by.id)).get(key) ?? "") !== snapshot.was) throw new UserError(`${i.table} changed since the card was made: propose it again.`, "stale");
    await saveUserPrefOf(by.id, key, snapshot.next as string);
    return `Set ${i.table} on ${by.name}'s account through the API.`;
  },
};

export const TABLE_LOOK_TOOLS = [getTableLooks, proposeTool(tableLookCard)] as const;
