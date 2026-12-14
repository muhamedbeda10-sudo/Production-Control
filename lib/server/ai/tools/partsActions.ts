import "server-only";
import { mapLineOf, partsMapGaps, partsMapView, reviewMapChange, reviewPartsMap, saveMapChange, savePartsMap, NOT_LOADED } from "@/lib/server/partsMap";
import { bomPartsCheck } from "@/lib/server/bomPartsCheck";
import { countByKind } from "@/lib/tracking/bomPartsCheck";
import { libraryRowOf, libraryView, reviewLibraryChange, reviewLibraryParts, saveLibraryChange, saveLibraryParts } from "@/lib/server/planLibrary";
import { actorOf, userCan, forbiddenText } from "@/lib/server/access";
import { UserError } from "@/lib/server/errors";
import { LIB_TABLES, groupOf, libTable, type LibTableId } from "@/lib/domain/planLibrary";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { partsMapHref } from "@/lib/domain/links";
import type { MapLineFields, PartsMapChange } from "@/lib/tracking/partsMap";
import { partsMapChangeSchema } from "@/lib/schemas/partsMap";
import { libraryChangeSchema, libraryPartsSchema, type LibraryPartsInput } from "@/lib/schemas/planLibrary";
import { proposeTool } from "../actions";
import { movedLines, TEXT, TRACKING_SCREENS } from "./recordActions";
import { capped, guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// A BoM's parts, as the assistant keeps them for the person (ADR 0061): the Parts maps (which part # of which
// component a paper's piece is, how many make a unit, the key parts) and the Planning library's tables (the cut parts
// the cutting plan reads, models, gaps, cut times, laser parameters, fin rates). It reads them, and changes them on a
// card prepared by the screens' own reviews (lib/server/partsMap.ts, lib/server/planLibrary.ts) and, approved, saved by
// their own writes as that person — marked in Change history as the assistant's.

const LINE = { type: "string", enum: [...PRODUCT_LINES], description: "TR (a BoM's map), LV (USS / PSS maps) or MB (the MB map)." } as const;
const TABLE_IDS = LIB_TABLES.map((t) => t.id);
const TABLE = { type: "string", enum: TABLE_IDS, description: `The library's table: ${LIB_TABLES.map((t) => `${t.id} = ${t.title}`).join(", ")}.` } as const;

/** A map change moves the figures the tracking screens show, and the Parts maps themselves. */
const MAP_SCREENS = [...TRACKING_SCREENS, "/admin/library"];

const lineWords = (f: MapLineFields) => `${f.component} #${f.partNo ?? "—"} ${f.name} × ${f.pcs ?? "—"}${f.key ? " · key" : ""}${f.bent ? " · bent" : ""}${f.libNames?.length ? ` · drawings: ${f.libNames.join(" / ")}` : ""}${f.group?.length ? ` · group of #${f.group.join(", #")}` : ""}`;

// ---------------------------------------------------------------- reads

const getPartsMap: ReadTool<{ line: ProductLine; model?: string; missing?: boolean }> = {
  kind: "read", name: "get_parts_map", title: "Reading the parts maps", access: "partsMap.edit", cacheable: true,
  description: "A line's parts maps, as Admin › Planning library › Parts maps shows them: the maps (a TR BoM each; USS, PSS for LV; MB) with their live lines and orders, and the lines of one map — each line's id, component, part #, name, pieces a unit, key part, bent, its drawings in the Planning library (TR) and voided or not — with the line's parts list and, for a TR BoM, the library's cut parts a line can link to. missing: true lists instead the TR BoMs of the plan with no map (and how many library cut parts each has). Read it before propose_parts_map_change or propose_parts_map_seed.",
  schema: { type: "object", additionalProperties: false, required: ["line"], properties: { line: LINE, model: TEXT("The map: a TR BoM, or USS / PSS / MB. Left out: the list of maps and the first one's lines."), missing: { type: "boolean", description: "TR only: the plan's BoMs with no parts map." } } },
  run: guarded(async (i, ctx) => {
    if (!userCan(ctx.user, "partsMap.edit", i.missing ? "TR" : i.line)) return { ok: false, text: forbiddenText("partsMap.edit") };
    if (i.missing) {
      const g = await partsMapGaps();
      return g ? json({ bomsWithNoMap: capped(g.boms, (b) => b) }) : { ok: false, text: NOT_LOADED };
    }
    const v = await partsMapView(i.line, i.model ?? null);
    if (!v) return { ok: false, text: NOT_LOADED };
    return json({
      line: i.line, maps: capped(v.models, (m) => m), parts: v.parts, map: v.model,
      lines: v.rows.map((r) => ({ id: r.id, component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, bent: r.bent, drawings: r.libNames.length ? r.libNames : undefined, group: r.group.length ? r.group : undefined, voided: r.voided ?? undefined })),
      ...(v.library ? { libraryCutParts: capped(v.library.parts, (p) => p), notOnAnyLine: capped(v.library.untaken, (p) => p) } : {}),
    }, [{ label: "Parts maps", href: partsMapHref(i.line, v.model) }]);
  }, "read the parts maps"),
};

const getLibraryTable: ReadTool<{ table: LibTableId; model?: string; key?: string }> = {
  kind: "read", name: "get_library_table", title: "Reading the planning library", access: "planLibrary.read", cacheable: true,
  description: `A table of the Planning library (Admin › Planning library), as the screen shows it: the planner's tables, and the factory's settings the engine reads (${LIB_TABLES.filter((t) => groupOf(t) === "settings").map((t) => t.id).join(", ")}: once the sheet's Lists tab, ADR 0083). Its columns (name, kind, required, the values a column takes), and its rows — each row's key and its cells by column. Cut parts and gaps are read one BoM (model) at a time. key: one row only. Read it before propose_library_change: a change names the columns as this answer does.`,
  schema: { type: "object", additionalProperties: false, required: ["table"], properties: { table: TABLE, model: TEXT("Cut parts / gaps: the BoM (model) whose rows to read."), key: TEXT("One row's key.") } },
  run: guarded(async (i) => {
    const v = await libraryView(i.table, i.model ?? null);
    const rows = v.rows.filter((r) => !i.key || r.key === i.key);
    return json({
      table: v.title, keyColumn: v.keyHeader, columns: v.columns.map((c) => `${c.header}${c.required ? " (required)" : ""}: ${c.oneOf ? c.oneOf.join(" / ") : c.kind}`),
      ...(v.models.length ? { models: capped(v.models, (m) => m), model: v.model } : {}),
      total: v.total, rows: capped(rows, (r) => ({ key: r.key, ...Object.fromEntries(v.columns.map((c, j) => [c.header, r.cells[j]]).filter(([, x]) => x !== "")) })),
    }, [{ label: "Planning library", href: `/admin/library?table=${i.table}${v.model ? `&model=${encodeURIComponent(v.model)}` : ""}` }]);
  }, "read the planning library"),
};

const checkBomPartsTool: ReadTool<{ line: ProductLine; bom?: string }> = {
  kind: "read", name: "check_bom_parts", title: "Checking the BoMs' parts", access: "partsMap.edit", cacheable: true,
  description: "What is wrong with the parts of a line's active BoMs (an open MO on its plans or the weekly sheet in force), before a paper or a plan trips on it: a BoM whose papers find no map (no units made), a TR BoM with no cut parts in the Planning library (no plan cuts it), a laser cut part with no thickness or one no active laser in Plant setup cuts (the plan's release check fails), a map line the parts maps would refuse (component not on the line's parts list, a part # twice, bad pieces), a TR line linked to no cut part or to one the BoM does not have, a TR line whose pieces a unit differ from its cut parts', a cut part on no map line (never counted). Each finding has its fix in words and, when the assistant can prepare it, the card and what is known of its input (read get_parts_map / get_library_table for the rest, then one card per fix). LV and MB have no cut parts in the Planning library: only their map lines are checked. bom: one active BoM only.",
  schema: { type: "object", additionalProperties: false, required: ["line"], properties: { line: LINE, bom: TEXT("One active BoM only.") } },
  run: guarded(async (i, ctx) => {
    if (!userCan(ctx.user, "partsMap.edit", i.line)) return { ok: false, text: forbiddenText("partsMap.edit") };
    const r = await bomPartsCheck(i.line, i.bom ?? null);
    if (!r) return { ok: false, text: NOT_LOADED };
    if (i.bom && !r.boms) return { ok: false, text: `${i.bom} is not an active BoM of ${i.line} (no open MO on its plans or the weekly sheet in force).` };
    return json({ line: i.line, bomsChecked: r.boms, findings: r.issues.length, byKind: countByKind(r.issues), issues: r.issues }, [{ label: "Parts maps", href: partsMapHref(i.line, i.bom ?? null) }]);
  }, "check the BoMs' parts"),
};

// ---------------------------------------------------------------- a BoM's map seeded from the library

const seedMap: ActionDef<{ bom: string }> = {
  name: "propose_parts_map_seed", title: "Start a BoM's parts map", access: "partsMap.edit", line: () => "TR", screens: MAP_SCREENS,
  description: "PROPOSE starting a TR BoM's parts map from the Planning library's cut parts (as Parts maps → Seed from the library does): each cut part put on the component and part # its name has on the other BoMs' maps. It changes nothing by itself: it shows the person an approval card with every line; the map is saved only when they tap Approve, as them, and only while the library, the maps and the papers stay as they were. For a BoM with no map only (get_parts_map missing: true); a part the seed could not place is listed — add it after with propose_parts_map_change. A BoM with no cut parts in the library needs them first (propose_library_change on parts).",
  schema: { type: "object", additionalProperties: false, required: ["bom"], properties: { bom: TEXT("The TR BoM.") } },
  async prepare(input) {
    const r = await reviewPartsMap(input.bom);
    if ("error" in r) return r.error;
    return {
      title: `Start the parts map of ${r.bom}`,
      summary: `${r.lines.length} lines seeded from the library's ${r.libraryParts} cut parts of ${r.bom}, saved as Parts maps saves a seed, by the person through the assistant.${r.unplaced.length ? ` ${r.unplaced.length} cut parts could not be placed (listed): add them by hand after.` : ""}`,
      changes: [
        ...r.lines.map((l) => ({ label: `${l.component} #${l.partNo}`, after: `${l.name} × ${l.pcs}${l.key ? " · key" : ""}${l.bent ? " · bent" : ""}` })),
        ...r.unplaced.map((u) => ({ label: "Not placed", after: `${u.name} (${u.assembly}) × ${u.qty}` })),
      ],
      risk: "low",
      snapshot: { at: r.at, sig: r.sig },
    };
  },
  async recheck(input, snapshot) {
    const r = await reviewPartsMap(input.bom);
    return "error" in r ? r.error : r.at === snapshot.at && r.sig === snapshot.sig ? null : "The library, the maps or the papers changed since the card was made: ask again.";
  },
  async execute(input, by, snapshot) {
    const r = await savePartsMap(input.bom, snapshot.at as number, snapshot.sig as string, actorOf(by));
    if ("stale" in r) throw new UserError("The parts map or the plan list changed since the card was made: ask again.");
    if ("error" in r) throw new UserError(r.error);
    return `The parts map of ${input.bom} started with ${r.lines} lines by ${by.name} through the assistant.`;
  },
};

// ---------------------------------------------------------------- one map line: edit, add, void, put back

const KINDS = ["edit", "add", "void", "restore"] as const;
interface MapIn {
  kind: (typeof KINDS)[number]; line: ProductLine; line_id?: number; map?: string; reason?: string;
  set?: { component?: string; part_no?: number | null; name?: string; pcs?: number | null; key?: boolean; bent?: boolean; drawings?: string[]; group?: number[] };
}

/** The change the screen would send: an edit keeps every field the person did not name. */
async function mapChangeOf(i: MapIn): Promise<{ change: PartsMapChange; before: MapLineFields | null } | string> {
  const typed = (base: Partial<MapLineFields>): MapLineFields => {
    const s = i.set ?? {};
    return {
      component: s.component ?? base.component ?? "", partNo: s.part_no !== undefined ? s.part_no : base.partNo ?? null, name: s.name ?? base.name ?? "",
      pcs: s.pcs !== undefined ? s.pcs : base.pcs ?? null, key: s.key ?? base.key ?? false, bent: s.bent ?? base.bent ?? false,
      ...(s.drawings ? { libNames: s.drawings } : base.libNames ? { libNames: base.libNames } : {}),
      ...(s.group ? { group: s.group } : {}),
    };
  };
  let raw: unknown, before: MapLineFields | null = null;
  if (i.kind === "add") {
    if (!i.map) return "Name the map the line goes on (map).";
    raw = { kind: "add", line: i.line, model: i.map, fields: typed({}) };
  } else {
    if (!i.line_id) return "Name the map line (line_id, from get_parts_map).";
    const row = await mapLineOf(i.line_id);
    if (!row) return `Line ${i.line_id} is not on a parts map — read the ids with get_parts_map.`;
    if (row.line !== i.line) return `Line ${i.line_id} is on a ${row.line ?? "other"} map, not ${i.line}.`;
    before = row.fields;
    raw = i.kind === "edit" ? { kind: "edit", line: i.line, id: i.line_id, fields: typed(row.fields) } : { kind: i.kind, line: i.line, id: i.line_id };
  }
  const parsed = partsMapChangeSchema.safeParse(raw);
  return parsed.success ? { change: parsed.data, before } : parsed.error.issues.map((x) => x.message).join("; ");
}

const mapChange: ActionDef<MapIn> = {
  name: "propose_parts_map_change", title: "Change a parts map line", access: "partsMap.edit", line: (i) => i.line, screens: MAP_SCREENS,
  description: "PROPOSE one change to a parts map, as Parts maps makes it, on any line's map (TR BoM, LV USS / PSS, MB): edit a line (only the fields in `set` change), add a line to a map, void a line (never deleted; kept struck through and left out; needs the person's reason) or put a voided line back. It changes nothing by itself: it shows the person an approval card with the line before → after and the MOs whose figures move; it is saved only when they tap Approve, as them, and only while the maps and the papers stay as they were. The line's component must be one of the line's parts, a part # once per component on a map; a TR line's drawings are the BoM's cut parts in the library. For many lines, one card per line, one after another.",
  schema: {
    type: "object", additionalProperties: false, required: ["kind", "line"],
    properties: {
      kind: { type: "string", enum: [...KINDS], description: "edit, add, void or restore (put back)." },
      line: LINE,
      line_id: { type: "integer", minimum: 1, description: "edit / void / restore: the map line's id (get_parts_map)." },
      map: TEXT("add: the map (a TR BoM, or USS / PSS / MB)."),
      set: {
        type: "object", additionalProperties: false, description: "edit: the fields that change; add: the whole line.",
        properties: {
          component: TEXT("The component, one of the line's parts (get_parts_map parts)."), part_no: { type: ["integer", "null"], minimum: 1, maximum: 999, description: "The part #." },
          name: TEXT("The part's name."), pcs: { type: ["number", "null"], minimum: 0, maximum: 9999, description: "Pieces in one unit." },
          key: { type: "boolean", description: "A key part (a unit counts only when every key part has its pieces)." }, bent: { type: "boolean", description: "The part is bent." },
          drawings: { type: "array", maxItems: 60, items: TEXT("A cut part's name in the library.", 300), description: "TR: the library's cut parts this line is (the whole list)." },
          group: { type: "array", maxItems: 60, items: { type: "integer", minimum: 1, maximum: 999 }, description: "Part group (ADR 0100): an old pooled line kept for the papers on its part #, its pieces counted on these single parts (lines of the same component on this map) by their pieces a unit; it is no part of the unit itself and has no drawings of its own. [] = a part of its own again." },
        },
      },
      reason: TEXT("Why (void: required; kept in Change history).", 300),
    },
  },
  async prepare(input) {
    const got = await mapChangeOf(input);
    if (typeof got === "string") return got;
    const { change, before } = got;
    if (change.kind === "void" && !input.reason?.trim()) return "A void needs the person's reason: ask why, and send it as reason.";
    const r = await reviewMapChange(change);
    if ("error" in r) return r.error;
    const what = { edit: "Edit", add: "Add", void: "Void", restore: "Put back" }[change.kind];
    const after = "fields" in change ? lineWords(change.fields) : change.kind === "void" ? "voided" : lineWords(before!);
    return {
      title: `${what} a line of the ${change.kind === "add" ? `${change.model} ` : ""}parts map`,
      summary: `Saved as Parts maps saves it, by the person through the assistant. ${r.moved.length ? `${r.moved.length} MO${r.moved.length === 1 ? "" : "s"} move.` : "No MO's figures move."}`,
      changes: [
        { label: change.kind === "add" ? "New line" : `Line ${input.line_id}`, before: before && change.kind !== "add" ? (change.kind === "restore" ? "voided" : lineWords(before)) : null, after },
        ...movedLines(r.moved), ...(input.reason ? [{ label: "Reason", after: input.reason }] : []),
      ],
      risk: change.kind === "void" ? "high" : "low",
      snapshot: { at: r.at, change } as unknown as Record<string, unknown>,
    };
  },
  async recheck(_input, snapshot) {
    const r = await reviewMapChange(snapshot.change as PartsMapChange);
    return "error" in r ? r.error : r.at === snapshot.at ? null : "The parts maps or the papers changed since the card was made: ask again.";
  },
  async execute(input, by, snapshot) {
    const r = await saveMapChange(snapshot.change as PartsMapChange, snapshot.at as number, actorOf(by), input.reason ?? "");
    if ("stale" in r) throw new UserError("The parts maps or the papers changed since the card was made: ask again.");
    if ("error" in r) throw new UserError(r.error);
    return `Parts map line ${input.kind === "add" ? "added" : input.kind === "edit" ? "edited" : input.kind === "void" ? "voided" : "put back"} by ${by.name} through the assistant.`;
  },
};

// ---------------------------------------------------------------- the planning library: add, change, delete a row

interface LibIn { table: LibTableId; key?: string; set?: { column: string; value: string }[]; delete?: boolean }

/** The change the screen would send: the row as it is (or blank, a new row), with the columns the person named. */
async function libraryChangeOf(i: LibIn): Promise<{ table: LibTableId; key: string | null; version: string | null; cells: string[] | null } | string> {
  const spec = libTable(i.table)!;
  const was = i.key ? await libraryRowOf(i.table, i.key) : null;
  if (i.key && !was) return `${i.key} is not a row of ${spec.title} — read the keys with get_library_table.`;
  if (i.delete) return was ? { table: i.table, key: i.key!, version: was.version, cells: null } : "Name the row to delete (key).";
  const cells = was ? [...was.cells] : spec.columns.map(() => "");
  for (const { column, value } of i.set ?? []) {
    const j = spec.columns.findIndex((c) => c.header.toLowerCase() === column.trim().toLowerCase());
    if (j < 0) return `${column} is not a column of ${spec.title}: ${spec.columns.map((c) => c.header).join(", ")}.`;
    cells[j] = value;
  }
  const parsed = libraryChangeSchema.safeParse({ table: i.table, key: i.key ?? null, version: was?.version ?? null, cells });
  return parsed.success ? parsed.data : parsed.error.issues.map((x) => x.message).join("; ");
}

const libraryChange: ActionDef<LibIn> = {
  name: "propose_library_change", title: "Change the planning library", access: "planLibrary.edit", screens: ["/admin/library"],
  description: "PROPOSE one change to a row of the Planning library, as Admin › Planning library makes it (a planner table or a factory setting the engine reads: a department, its expected papers, a paper machine name, a line target, a component and its pieces per unit, an MTR item, a paper BoM correction): add a row (no key; `set` gives its columns — e.g. a BoM's cut part: part_id, model_id, plan_group, part_name, thk_mm, L_mm, W_mm, qty_per_assy, qty_per_unit …; an expected paper: Department, Plan line, Day paper yes/no, Night paper yes/no), change a row's columns (key + `set`: only those columns change), or delete a row (key + delete). It changes nothing by itself: it shows the person an approval card with each column before → after and any warning; it is saved only when they tap Approve, as them, and only while the row stays as it was. Column names as get_library_table gives them. For many rows, one card per row.",
  schema: {
    type: "object", additionalProperties: false, required: ["table"],
    properties: {
      table: TABLE, key: TEXT("The row's key (left out: a new row)."), delete: { type: "boolean", description: "Delete the row named by key." },
      set: { type: "array", maxItems: 40, description: "The columns that change, each by its column name.", items: { type: "object", additionalProperties: false, required: ["column", "value"], properties: { column: TEXT("The column's name."), value: TEXT("Its new value, as text (empty clears it).", 2000) } } },
    },
  },
  async prepare(input) {
    const change = await libraryChangeOf(input);
    if (typeof change === "string") return change;
    const r = await reviewLibraryChange(change);
    const spec = libTable(input.table)!;
    return {
      title: `${change.cells === null ? "Delete" : change.key === null ? "Add" : "Change"} ${change.key ?? "a row"} in ${spec.title}`,
      summary: `Saved as the Planning library saves it, by the person through the assistant.${r.warnings.length ? ` ${r.warnings.join(" ")}` : ""}`,
      changes: r.changes.map((c) => ({ label: c.header, before: c.from || null, after: c.to || "(empty)" })),
      risk: change.cells === null ? "high" : "low",
      snapshot: { change } as unknown as Record<string, unknown>,
    };
  },
  async recheck(input, snapshot) {
    const change = snapshot.change as { key: string | null; version: string | null };
    if (change.key === null) return null; // a new row: refused at the save when its key is taken meanwhile
    const now = await libraryRowOf(input.table, change.key);
    return now?.version === change.version ? null : "The row changed since the card was made: ask again.";
  },
  async execute(_input, _by, snapshot) {
    const r = await saveLibraryChange(snapshot.change as Parameters<typeof saveLibraryChange>[0]);
    return `${r.saved} (through the assistant)`;
  },
};

// ---------------------------------------------------------------- a BoM's cut parts at once (ADR 0075)

const PART_COLS = libTable("parts")!.columns;
interface PartsIn { model: string; mode: "add" | "replace"; parts: Record<string, string | number | null>[] }

/** The rows the screen's file would hold: each part's cells in the columns' order, by the columns' names. */
function partsInputOf(i: PartsIn): LibraryPartsInput | string {
  const rows = i.parts.map((p) => {
    const by = new Map(Object.entries(p).map(([k, v]) => [k.trim().toLowerCase(), v === null || v === undefined ? "" : String(v)]));
    return PART_COLS.map((c) => by.get(c.header.toLowerCase()) ?? "");
  });
  const parsed = libraryPartsSchema.safeParse({ model: i.model, mode: i.mode, rows });
  return parsed.success ? parsed.data : parsed.error.issues.map((x) => x.message).join("; ");
}

const cellOf = (row: string[], header: string) => row[PART_COLS.findIndex((c) => c.header === header)] ?? "";
const partWords = (r: string[]) => {
  const size = [cellOf(r, "thk_mm"), cellOf(r, "L_mm"), cellOf(r, "W_mm")].filter(Boolean).join(" × ");
  return [`${cellOf(r, "part_name")}`, size || cellOf(r, "size_text"), `${cellOf(r, "qty_per_unit")} a unit`, cellOf(r, "machine"), cellOf(r, "in_cut_set") && `cut set: ${cellOf(r, "in_cut_set")}`]
    .filter(Boolean).join(" · ");
};

const libraryParts: ActionDef<PartsIn> = {
  name: "propose_library_parts", title: "Save a BoM's cut parts", access: "planLibrary.edit", line: () => "TR", screens: ["/admin/library"],
  description: "PROPOSE a TR BoM's whole cut-parts list in the Planning library on ONE card (read off its drawings, a parts list, an Excel or a PDF the caller has read): mode add puts them beside the BoM's parts, replace puts them in place of all of them. Each part by the library's column names (get_library_table table parts): part_name, plan_group (TN tank, TC top cover, CF core frame, CB cable box), qty_per_assy, qty_per_unit required; thk_mm / L_mm / W_mm for a cut piece; part_id left blank is numbered <model>-<group>-NNN; model_id is the BoM. Each part is checked as the library screen checks a row; a part another BoM holds already in the library (a standard bracket, a cable box design) is copied from there. It changes nothing by itself: it shows the person one approval card listing every part; saved only when the person taps Approve, as them, in one go, and only while the BoM's parts stay as they were. Then start its parts map with propose_parts_map_seed. Use this, not one propose_library_change per part.",
  schema: {
    type: "object", additionalProperties: false, required: ["model", "mode", "parts"],
    properties: {
      model: TEXT("The TR BoM (model_id)."),
      mode: { type: "string", enum: ["add", "replace"], description: "add: beside its parts; replace: in place of all its parts." },
      parts: {
        type: "array", minItems: 1, maxItems: 400, description: "The parts, each by the library's column names.",
        items: {
          type: "object", additionalProperties: false, required: PART_COLS.filter((c) => c.required && c.field !== "partId" && c.field !== "modelId").map((c) => c.header),
          properties: Object.fromEntries(PART_COLS.map((c) => [c.header, c.kind === "text"
            ? { type: ["string", "null"] as ["string", "null"], maxLength: 2000, ...(c.oneOf ? { enum: c.oneOf } : {}), description: `Text${c.required ? " (required)" : ""}.` }
            : { type: ["number", "null"] as ["number", "null"], minimum: 0, description: `A number${c.required ? " (required)" : ""}.` }])),
        },
      },
    },
  },
  async prepare(input) {
    const got = partsInputOf(input);
    if (typeof got === "string") return got;
    const r = await reviewLibraryParts(got);
    return {
      title: `${got.mode === "replace" ? "Put in place" : "Add"} ${r.rows.length} cut parts of ${r.model}`,
      summary: `Saved in the Planning library's Cut parts in one go, as the library saves a row, by the person through the assistant.${r.warnings.length ? ` ${r.warnings.join(" ")}` : ""}`,
      changes: r.rows.map((row) => ({ label: cellOf(row, "part_id"), after: partWords(row) })),
      risk: got.mode === "replace" && r.had ? "high" : "low",
      snapshot: { sig: r.sig, rows: r.rows },
    };
  },
  async recheck(input, snapshot) {
    const got = partsInputOf(input);
    if (typeof got === "string") return got;
    const r = await reviewLibraryParts(got).catch((e: Error) => e);
    return r instanceof Error ? r.message : r.sig === snapshot.sig ? null : "The BoM's parts changed since the card was made: ask again.";
  },
  async execute(input, _by, snapshot) {
    const got = partsInputOf(input);
    if (typeof got === "string") throw new UserError(got);
    // the rows the card showed (numbered then), so the ids saved are the ids approved
    const r = await saveLibraryParts({ ...got, rows: snapshot.rows as string[][] }, snapshot.sig as string);
    return `${r.saved} (through the assistant)`;
  },
};

export const PARTS_TOOLS = [getPartsMap, checkBomPartsTool, getLibraryTable, proposeTool(seedMap), proposeTool(mapChange), proposeTool(libraryChange), proposeTool(libraryParts)] as const;
