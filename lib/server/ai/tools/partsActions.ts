import "server-only";
import { mapLineOf, partsMapView, reviewMapChange, reviewMapChanges, saveMapChange, saveMapChanges, MAX_MAP_CHANGES, NOT_LOADED } from "@/lib/server/partsMap";
import { bomPartsCheck } from "@/lib/server/bomPartsCheck";
import { countByKind } from "@/lib/tracking/bomPartsCheck";
import { libraryRowOf, libraryView, paperFormOf, reviewLibraryChange, saveLibraryChange, savePaperFormFile, type FormFile, type FormFileKind } from "@/lib/server/planLibrary";
import { keptFile } from "@/lib/server/ai/apiFiles";
import { storePaper } from "@/lib/server/uploads";
import { actorOf, userCan, forbiddenText } from "@/lib/server/access";
import { UserError } from "@/lib/server/errors";
import { LIB_TABLES, groupOf, libTable, type LibTableId } from "@/lib/domain/planLibrary";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { partsMapHref } from "@/lib/domain/links";
import { gapsHref } from "@/lib/domain/gaps";
import type { MapLineFields, PartsMapChange } from "@/lib/tracking/partsMap";
import { partsMapChangeSchema } from "@/lib/schemas/partsMap";
import { libraryChangeSchema } from "@/lib/schemas/planLibrary";
import { proposeTool } from "../actions";
import { movedLines, TEXT, TRACKING_SCREENS } from "./recordActions";
import { capped, guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";
import type { ObjectSchema } from "@/lib/domain/aiInput";

// A BoM's parts, as the assistant keeps them for the person (ADR 0061): the Parts maps (which part # of which
// component a paper's piece is, how many make a unit, the key parts, the drawings typed on a TR line) and the Planning
// library's tables (gaps, the factory settings). It reads them, and changes them on a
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
  description: "A line's parts maps, as Setup › Parts maps shows them: the maps (a TR BoM each; USS, PSS for LV; MB) with their live lines and orders, and the lines of one map — each line's id, component, part #, name, pieces a unit, key part, bent, its drawings (TR, typed names) and voided or not — with the line's parts list. missing: true lists instead the active TR BoMs with no map, as Setup › Parts maps, Gaps › Map gaps does (a BoM whose orders are all closed needs none). Read it before propose_parts_map_change.",
  schema: { type: "object", additionalProperties: false, required: ["line"], properties: { line: LINE, model: TEXT("The map: a TR BoM, or USS / PSS / MB. Left out: the list of maps and the first one's lines."), missing: { type: "boolean", description: "TR only: the active BoMs with no parts map (Gaps › Map gaps)." } } },
  run: guarded(async (i, ctx) => {
    if (!userCan(ctx.user, "partsMap.edit", i.missing ? "TR" : i.line)) return { ok: false, text: forbiddenText("partsMap.edit") };
    if (i.missing) {
      // the one list of BoMs with no map: Gaps › Map gaps' check (#1054)
      const g = await bomPartsCheck("TR");
      return g ? json({ bomsChecked: g.boms, bomsWithNoMap: g.issues.filter((x) => x.kind === "noMap").map((x) => x.map) }, [{ label: "Map gaps", href: gapsHref("maps", "TR") }]) : { ok: false, text: NOT_LOADED };
    }
    const v = await partsMapView(i.line, i.model ?? null);
    if (!v) return { ok: false, text: NOT_LOADED };
    return json({
      line: i.line, maps: capped(v.models, (m) => m), parts: v.parts, map: v.model,
      lines: v.rows.map((r) => ({ id: r.id, component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, bent: r.bent, drawings: r.libNames.length ? r.libNames : undefined, group: r.group.length ? r.group : undefined, voided: r.voided ?? undefined })),
    }, [{ label: "Parts maps", href: partsMapHref(i.line, v.model) }]);
  }, "read the parts maps"),
};

const getLibraryTable: ReadTool<{ table: LibTableId; model?: string; key?: string }> = {
  kind: "read", name: "get_library_table", title: "Reading the configuration", access: "planLibrary.read", cacheable: true,
  description: `A table of the Configuration (Setup › Configuration), as the screen shows it: the gaps, the factory's settings the engine reads (${LIB_TABLES.filter((t) => groupOf(t) === "settings").map((t) => t.id).join(", ")}: once the sheet's Lists tab, ADR 0083), and Setup › Forms (forms = the printed papers: line, department, stage, machines, rev, what the qty columns mean, the PDF and Excel copy; formCodes = every code or legend number on a form and what it counts as: plan line, component, Parts #, stage, FG — read a paper by its form's codes). Its columns (name, kind, required, the values a column takes), and its rows — each row's key and its cells by column. Gaps are read one BoM (model) at a time. key: one row only. Read it before propose_library_change: a change names the columns as this answer does.`,
  schema: { type: "object", additionalProperties: false, required: ["table"], properties: { table: TABLE, model: TEXT("Gaps: the BoM (model) whose rows to read."), key: TEXT("One row's key.") } },
  run: guarded(async (i) => {
    const v = await libraryView(i.table, i.model ?? null);
    const rows = v.rows.filter((r) => !i.key || r.key === i.key);
    return json({
      table: v.title, keyColumn: v.keyHeader, columns: v.columns.map((c) => `${c.header}${c.required ? " (required)" : ""}: ${c.oneOf ? c.oneOf.join(" / ") : c.kind}`),
      ...(v.models.length ? { models: capped(v.models, (m) => m), model: v.model } : {}),
      total: v.total, rows: capped(rows, (r) => ({ key: r.key, ...Object.fromEntries(v.columns.map((c, j) => [c.header, r.cells[j]]).filter(([, x]) => x !== "")), ...Object.fromEntries((r.files ?? []).map((f) => [f.label.toLowerCase(), f.url])) })),
    }, [{ label: "Configuration", href: `/admin/library?table=${i.table}${v.model ? `&model=${encodeURIComponent(v.model)}` : ""}` }]);
  }, "read the configuration"),
};

const checkBomPartsTool: ReadTool<{ line: ProductLine; bom?: string }> = {
  kind: "read", name: "check_bom_parts", title: "Checking the BoMs' parts", access: "partsMap.edit", cacheable: true,
  description: "What is wrong with the parts of a line's active BoMs (an open MO on its plans or the weekly sheet in force), before a paper trips on it: a BoM whose papers find no map (no units made) and a map line the parts maps would refuse (component not on the line's parts list, a part # twice, bad pieces). Each finding has its fix in words and, when the assistant can prepare it, the card and what is known of its input (read get_parts_map for the rest, then one card per fix). bom: one active BoM only.",
  schema: { type: "object", additionalProperties: false, required: ["line"], properties: { line: LINE, bom: TEXT("One active BoM only.") } },
  run: guarded(async (i, ctx) => {
    if (!userCan(ctx.user, "partsMap.edit", i.line)) return { ok: false, text: forbiddenText("partsMap.edit") };
    const r = await bomPartsCheck(i.line, i.bom ?? null);
    if (!r) return { ok: false, text: NOT_LOADED };
    if (i.bom && !r.boms) return { ok: false, text: `${i.bom} is not an active BoM of ${i.line} (no open MO on its plans or the weekly sheet in force).` };
    return json({ line: i.line, bomsChecked: r.boms, findings: r.issues.length, byKind: countByKind(r.issues), issues: r.issues }, [{ label: "Parts maps", href: partsMapHref(i.line, i.bom ?? null) }]);
  }, "check the BoMs' parts"),
};

// ---------------------------------------------------------------- one map line: edit, add, void, put back

const KINDS = ["edit", "add", "void", "restore"] as const;
interface MapIn {
  kind: (typeof KINDS)[number]; line: ProductLine; line_id?: number; map?: string; reason?: string;
  set?: { component?: string; part_no?: number | null; name?: string; pcs?: number | null; key?: boolean; bent?: boolean; drawings?: string[]; group?: number[] };
}

/** The change the screen would send: an edit keeps every field the person did not name. */
async function mapChangeOf(i: MapIn, lineOf: typeof mapLineOf = mapLineOf): Promise<{ change: PartsMapChange; before: MapLineFields | null } | string> {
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
    const row = await lineOf(i.line_id);
    if (!row) return `Line ${i.line_id} is not on a parts map — read the ids with get_parts_map.`;
    if (row.line !== i.line) return `Line ${i.line_id} is on a ${row.line ?? "other"} map, not ${i.line}.`;
    before = row.fields;
    raw = i.kind === "edit" ? { kind: "edit", line: i.line, id: i.line_id, fields: typed(row.fields) } : { kind: i.kind, line: i.line, id: i.line_id };
  }
  const parsed = partsMapChangeSchema.safeParse(raw);
  return parsed.success ? { change: parsed.data, before } : parsed.error.issues.map((x) => x.message).join("; ");
}

/** A map line's fields as a change gives them. */
const SET = {
  type: "object", additionalProperties: false, description: "edit: the fields that change; add: the whole line.",
  properties: {
    component: TEXT("The component, one of the line's parts (get_parts_map parts)."), part_no: { type: ["integer", "null"], minimum: 1, maximum: 999, description: "The part #." },
    name: TEXT("The part's name."), pcs: { type: ["number", "null"], minimum: 0, maximum: 9999, description: "Pieces in one unit." },
    key: { type: "boolean", description: "A key part (a unit counts only when every key part has its pieces)." }, bent: { type: "boolean", description: "The part is bent." },
    drawings: { type: "array", maxItems: 60, items: TEXT("A drawing name.", 300), description: "TR: the drawing names this line is made from (the whole list)." },
    group: { type: "array", maxItems: 60, items: { type: "integer", minimum: 1, maximum: 999 }, description: "Part group (ADR 0100): an old pooled line kept for the papers on its part #, its pieces counted on these single parts (lines of the same component on this map) by their pieces a unit; it is no part of the unit itself and has no drawings of its own. [] = a part of its own again." },
  },
} satisfies ObjectSchema;

const mapChange: ActionDef<MapIn> = {
  name: "propose_parts_map_change", title: "Change a parts map line", access: "partsMap.edit", line: (i) => i.line, screens: MAP_SCREENS,
  description: "PROPOSE one change to a parts map, as Parts maps makes it, on any line's map (TR BoM, LV USS / PSS, MB): edit a line (only the fields in `set` change), add a line to a map, void a line (never deleted; kept struck through and left out; needs the person's reason) or put a voided line back. It changes nothing by itself: it shows the person an approval card with the line before → after and the MOs whose figures move; it is saved only when they tap Approve, as them, and only while the maps and the papers stay as they were. The line's component must be one of the line's parts, a part # once per component on a map; a TR line's drawings are the drawing names typed on it (one name on one line of a map). A BoM with no map starts with its first add. For more than one line use propose_parts_map_changes (one card, one write).",
  schema: {
    type: "object", additionalProperties: false, required: ["kind", "line"],
    properties: {
      kind: { type: "string", enum: [...KINDS], description: "edit, add, void or restore (put back)." },
      line: LINE,
      line_id: { type: "integer", minimum: 1, description: "edit / void / restore: the map line's id (get_parts_map)." },
      map: TEXT("add: the map (a TR BoM, or USS / PSS / MB)."),
      set: SET,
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

// ---------------------------------------------------------------- many map lines at once (#1190)

interface MapsIn { line: ProductLine; changes: Omit<MapIn, "line">[]; reason?: string }

const mapChanges: ActionDef<MapsIn> = {
  name: "propose_parts_map_changes", title: "Change many parts map lines", access: "partsMap.edit", line: (i) => i.line, screens: MAP_SCREENS,
  description: `PROPOSE many changes to one line's parts maps in ONE card (a whole map, a renumbering, a run of fixes; up to ${MAX_MAP_CHANGES}): each change as propose_parts_map_change takes it (edit / add / void / restore, line_id or map, set), applied in order, each checked by the same rules on the maps as the changes before it leave them (a map's first adds start it; one change per line). One approval card with the count of each kind, the lines and the MOs whose figures move; approved, all are saved in one write (the figures are worked out once, not once per line). Use it instead of one card per line whenever there is more than one change. A void needs the person's reason (one reason for the batch).`,
  schema: {
    type: "object", additionalProperties: false, required: ["line", "changes"],
    properties: {
      line: LINE,
      changes: {
        type: "array", minItems: 1, maxItems: MAX_MAP_CHANGES, description: "The changes, in order.",
        items: {
          type: "object", additionalProperties: false, required: ["kind"],
          properties: {
            kind: { type: "string", enum: [...KINDS], description: "edit, add, void or restore (put back)." },
            line_id: { type: "integer", minimum: 1, description: "edit / void / restore: the map line's id (get_parts_map)." },
            map: TEXT("add: the map (a TR BoM, or USS / PSS / MB)."),
            set: SET,
          },
        },
      },
      reason: TEXT("Why (a void: required; kept in Change history on every line).", 300),
    },
  },
  async prepare(input) {
    const ids = input.changes.flatMap((c) => (c.line_id ? [c.line_id] : []));
    // the lines named are read once (a batch names hundreds)
    const known = new Map<number, Awaited<ReturnType<typeof mapLineOf>>>();
    for (const id of new Set(ids)) known.set(id, await mapLineOf(id));
    const changes: PartsMapChange[] = [], words: { label: string; before: string | null; after: string }[] = [];
    for (const [n, c] of input.changes.entries()) {
      const got = await mapChangeOf({ ...c, line: input.line }, async (id) => known.get(id) ?? null);
      if (typeof got === "string") return `Change ${n + 1}: ${got}`;
      changes.push(got.change);
      const { change, before } = got;
      words.push({ label: `${n + 1}. ${change.kind === "add" ? `Add to ${change.model}` : `Line ${c.line_id}`}`, before: before && change.kind !== "add" ? (change.kind === "restore" ? "voided" : lineWords(before)) : null, after: "fields" in change ? lineWords(change.fields) : change.kind === "void" ? "voided" : lineWords(before!) });
    }
    if (changes.some((c) => c.kind === "void") && !input.reason?.trim()) return "A void needs the person's reason: ask why, and send it as reason.";
    const r = await reviewMapChanges(changes);
    if ("error" in r) return r.error;
    const count = KINDS.map((k) => [k, changes.filter((c) => c.kind === k).length] as const).filter(([, n]) => n).map(([k, n]) => `${n} ${{ edit: "edited", add: "added", void: "voided", restore: "put back" }[k]}`).join(", ");
    const SHOWN = 60;
    return {
      title: `${changes.length} parts map line${changes.length === 1 ? "" : "s"} (${input.line}): ${count}`,
      summary: `Saved in one write as Parts maps saves each line, by the person through the assistant. ${r.moved.length ? `${r.moved.length} MO${r.moved.length === 1 ? "" : "s"} move.` : "No MO's figures move."}`,
      changes: [
        ...words.slice(0, SHOWN), ...(words.length > SHOWN ? [{ label: "More", after: `${words.length - SHOWN} more lines` }] : []),
        ...movedLines(r.moved), ...(input.reason ? [{ label: "Reason", after: input.reason }] : []),
      ],
      risk: changes.some((c) => c.kind === "void") ? "high" : "low",
      snapshot: { at: r.at, changes } as unknown as Record<string, unknown>,
    };
  },
  async recheck(_input, snapshot) {
    const r = await reviewMapChanges(snapshot.changes as PartsMapChange[]);
    return "error" in r ? r.error : r.at === snapshot.at ? null : "The parts maps or the papers changed since the card was made: ask again.";
  },
  async execute(input, by, snapshot) {
    const r = await saveMapChanges(snapshot.changes as PartsMapChange[], snapshot.at as number, actorOf(by), input.reason ?? "");
    if ("stale" in r) throw new UserError("The parts maps or the papers changed since the card was made: ask again.");
    if ("error" in r) throw new UserError(r.error);
    return `${r.lines} parts map lines saved in one write by ${by.name} through the assistant.`;
  },
};

// ---------------------------------------------------------------- the configuration: add, change, delete a row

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
  name: "propose_library_change", title: "Change the configuration", access: "planLibrary.edit", screens: ["/admin/library"],
  description: "PROPOSE one change to a row of the Configuration, as Setup › Configuration makes it (a gap row or a factory setting the engine reads: a department, its expected papers, a paper machine name, a target a day (table targets: a line, or a stage / component / machine, From / To days YYYY-MM-DD, blank = always / open; to change a target from a day on, add a dated row or give the old one a To, so past days keep theirs), a component and its pieces per unit, an MTR item, a paper BoM correction, a cutting program of a panel's project (table cutPrograms: its list whole first, Counts from set last)): add a row (no key; `set` gives its columns — e.g. an expected paper: Department, Plan line, Day paper yes/no, Night paper yes/no), change a row's columns (key + `set`: only those columns change), or delete a row (key + delete). It changes nothing by itself: it shows the person an approval card with each column before → after; it is saved only when they tap Approve, as them, and only while the row stays as it was. Column names as get_library_table gives them. For many rows, one card per row.",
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
      summary: "Saved as the Configuration saves it, by the person through the assistant.",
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

// ---------------------------------------------------------------- a form's printable PDF and Excel copy (Setup › Forms, #1059)

/** A kept API file's kind -> which of the form's files it is (a PDF prints, a workbook is the Excel copy). */
const FORM_FILE_OF = { pdf: { kind: "pdf", ext: ".pdf", label: "PDF" }, excel: { kind: "excel", ext: ".xlsx", label: "Excel copy" } } as const;

const formFile: ActionDef<{ form: string; file_id: number }> = {
  name: "propose_form_file", title: "Keep a form's PDF or Excel copy", access: "planLibrary.edit", screens: ["/admin/library"],
  description: "PROPOSE keeping the printable PDF or the Excel copy of a paper form (Setup › Forms, #1059): send the file with POST /api/v1/files first, then its fileId here with the form's name as get_library_table forms has it. A PDF replaces the form's PDF, an .xlsx its Excel copy (the old one stays in Change history). The form's codes do not change (propose_library_change formCodes). It shows the person an approval card; saved only when they tap Approve.",
  schema: {
    type: "object", additionalProperties: false, required: ["form", "file_id"],
    properties: { form: TEXT("The form's name (get_library_table forms)."), file_id: { type: "integer", minimum: 1, description: "The PDF's or .xlsx's fileId from POST /api/v1/files." } },
  },
  async prepare(input, ctx) {
    const was = await paperFormOf(input.form);
    if (!was) return `${input.form} is not a form — read the names with get_library_table forms, or add the form first with propose_library_change.`;
    const f = await keptFile(ctx.user.id, input.file_id, ["pdf", "excel"], { bytes: true });
    if (!f) return `File #${input.file_id} is not a PDF or Excel file this account sent (POST /api/v1/files).`;
    const it = FORM_FILE_OF[f.kind as keyof typeof FORM_FILE_OF];
    const url = await storePaper(f.sha256, it.ext, Buffer.from(f.data));
    const file: FormFile = { url, sha256: f.sha256, name: f.name, size: f.size };
    return {
      title: `Keep the ${it.label} of ${input.form}`,
      summary: `The form ${input.form} opens ${file.name} to print or download. Its codes do not change.`,
      changes: [{ label: it.label, before: was.files[it.kind]?.name ?? "none", after: file.name }],
      risk: "low",
      snapshot: { version: was.version, kind: it.kind, file } as unknown as Record<string, unknown>,
    };
  },
  async recheck(input, snapshot) {
    const now = await paperFormOf(input.form);
    return now?.version === snapshot.version ? null : "The form changed since the card was made: ask again.";
  },
  async execute(input, _by, snapshot) {
    return `${await savePaperFormFile(input.form, snapshot.version as string, snapshot.kind as FormFileKind, snapshot.file as FormFile)} (through the assistant)`;
  },
};

export const PARTS_TOOLS = [getPartsMap, checkBomPartsTool, getLibraryTable, proposeTool(mapChange), proposeTool(mapChanges), proposeTool(libraryChange), proposeTool(formFile)] as const;
