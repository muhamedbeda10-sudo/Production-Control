import "server-only";
import { createHash } from "node:crypto";
import { mapPaste } from "@/lib/tracking/paste";
import { prisma } from "@/lib/db";
import { audited } from "@/lib/server/audited";
import { libraryRows } from "@/lib/server/planLibrary";
import { cellsOf, libTable } from "@/lib/domain/planLibrary";
import { drawnPlateOf, type DrawnPlate } from "@/lib/domain/drawnShape";
import { borrowedShapes, referenceOf, type RefPart } from "@/lib/domain/shapeReference";
import { inputsChanged, reviewInputsChange, trackingInputs, trackingWrite } from "@/lib/server/tracking";
import { PMAP_COLS, type Cell, type Grid, type TrackInputs } from "@/lib/tracking/engine";
import { COUNTED, voidedCells } from "@/lib/tracking/inputs";
import { APP_ROW0 } from "@/lib/tracking/intake";
import { auditLineOf, rowSubject, type MovedMo } from "@/lib/tracking/recordingLog";
import { PMAP_LINES, bomsWithoutMap, byMapOrder, changedMapFields, editedMapCells, hasPartsMap, libraryChoices, libraryLinks, libraryOfModel, linkedPart, mapLineFields, mapLineIssues, mappedModels, norm, planBoms, planFgs, seedPartsMap, seedSignature, takePartNo, typedMapCells, type LibraryChoice, type LibraryPart, type LineLink, type LinkCheck, type LinkedPart, type MapLineFields, type PartsMapChange, type SeededLine } from "@/lib/tracking/partsMap";
import { groupPush, type MapLine } from "@/lib/tracking/bomMap";
import type { CheckLine } from "@/lib/tracking/bomPartsCheck";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";

// The Parts Map's writer (#268): a BoM with no map lines gets them seeded from the planner's cutting library
// (lib/tracking/partsMap.ts), reviewed on Plan orders, then saved as `pmap` rows: app rows after the sheet's (APP_ROW0
// on, so a reload of the sheet's state keeps them), under the tracking inputs' lock, a Change history row per line,
// and the report recomputed (TrackMeta.importedAt). The parts maps are the transformers' (TX): the LV panels' and the
// meter boxes' papers number their parts by the line's form legend, whose generic map lines (USS, MB) are there.

const LINE = "TX";
/** What the history and the rows say they came from. */
const FROM = "cutting library (Plan orders: Parts maps)";

/** The library's cut parts (Admin › Planning library, the app's own table since ADR 0043), each as the planner's file
 *  writes it (cells by header); `models` narrows it to those BoMs (any case). */
export async function libraryParts(models?: readonly string[]): Promise<LibraryPart[]> {
  const spec = libTable("parts")!;
  const where = models ? { OR: models.map((m) => ({ modelId: { equals: m.trim(), mode: "insensitive" } })) } : {};
  return (await libraryRows(spec, where)).map((r) => {
    const cells = cellsOf(spec, r);
    return Object.fromEntries(spec.columns.map((c, i) => [c.header, cells[i]])) as unknown as LibraryPart;
  });
}

/** A BoM's cut parts drawn as their drawings show them (Planning library › 3D shapes, #758): each part's plates by its
 *  key, in the table's order; a row that does not read is left out. A part with none of its own takes its group's
 *  reference BoM's (#763, `lib/domain/shapeReference.ts`); `own` = the BoM's library parts. */
async function drawnPartsOf(bom: string, own: readonly LibraryPart[]): Promise<Map<string, DrawnPlate[]>> {
  const spec = libTable("shapes")!;
  const platesOf = (rows: readonly Record<string, unknown>[]) => {
    const out = new Map<string, DrawnPlate[]>();
    for (const r of rows) { const p = drawnPlateOf(r); if (p) groupPush(out, String(r.partId), p); }
    return out;
  };
  const out = platesOf(await libraryRows(spec, { modelId: { equals: bom.trim(), mode: "insensitive" } }));
  if (!own.some((p) => p.part_id && !out.has(String(p.part_id)))) return out;
  const [models, drawn] = await Promise.all([
    libraryRows(libTable("models")!),
    prisma.libShape3d.groupBy({ by: ["modelId"], _count: { _all: true } }),
  ]);
  const ref = referenceOf(bom, models.map((m) => ({ modelId: String(m.modelId), assemblies: String(m.assemblies ?? "") })), new Map(drawn.map((d) => [d.modelId, d._count._all])));
  if (!ref) return out;
  const [refParts, refRows] = await Promise.all([libraryParts([ref]), libraryRows(spec, { modelId: ref })]);
  const refPart = (p: LibraryPart): RefPart => ({ id: String(p.part_id ?? ""), assembly: p.assembly ?? "", name: p.part_name ?? "", designCode: String(p.design_code ?? ""), size: String(p.size_text ?? ""), qty: Number(p.qty_per_unit) || 0 });
  for (const [id, plates] of borrowedShapes(own.map(refPart), refParts.map(refPart), platesOf(refRows), ref)) if (!out.has(id)) out.set(id, plates);
  return out;
}

/** The TX plan's BoMs (and `extra`, the new orders of a file under review) that have no map lines, with their orders
 *  and how many cut parts the library has for each. */
export async function partsMapGaps(extra: readonly string[] = []): Promise<{ boms: { bom: string; orders: number; libraryParts: number }[] } | null> {
  const inp = await trackingInputs();
  if (!inp) return null;
  const plan = planBoms(inp.plans.TX);
  const boms = bomsWithoutMap(inp.pmap, [...plan, ...extra]);
  const parts = boms.length ? await libraryParts(boms) : [];
  const count = (bom: string) => libraryOfModel(parts, bom).length;
  const orders = (bom: string) => plan.filter((b) => b.toLowerCase() === bom.toLowerCase()).length;
  return { boms: boms.map((bom) => ({ bom, orders: orders(bom), libraryParts: count(bom) })) };
}

/** The TX plan's BoMs with no map, lower case (the Plan Tracker's "no parts map" badge). */
export async function bomsWithNoPartsMap(boms: readonly string[]): Promise<string[]> {
  const inp = await trackingInputs();
  return inp ? bomsWithoutMap(inp.pmap, boms).map((b) => b.toLowerCase()) : [];
}

/** The BoMs (of `boms`) with cut parts in the library's cut set, the planner's parts list (libraryOfModel), as given. */
export async function bomsInCutSet(boms: readonly string[]): Promise<string[]> {
  const parts = boms.length ? await libraryParts(boms) : [];
  return boms.filter((b) => libraryOfModel(parts, b).length > 0);
}

/** Whether a TX BoM has map lines (Trace's badge); null when the inputs are not loaded. */
export async function bomHasPartsMap(bom: string): Promise<boolean | null> {
  const inp = await trackingInputs();
  return inp ? hasPartsMap(mappedModels(inp.pmap), { bom }) : null;
}

export interface PartsMapReview {
  at: number;
  bom: string;
  lines: SeededLine[];
  unplaced: { name: string; assembly: string; qty: number }[];
  libraryParts: number;
  sig: string;
}

async function seedOf(bom: string): Promise<{ at: number; review: PartsMapReview } | { error: string }> {
  const b = bom.trim();
  if (!b) return { error: "Pick a BoM." };
  const meta = await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
  const inp = await trackingInputs();
  if (!meta || !inp) return { error: "The plan list is not loaded yet — try again in a minute." };
  if (mappedModels(inp.pmap).has(b.toLowerCase())) return { error: `${b} has a parts map already.` };
  const seed = seedPartsMap(b, await libraryParts([b]), inp.pmap, LINE);
  if (!seed.libraryParts) return { error: `The cutting library has no cut parts for ${b}: add the BoM to the library (Admin › Planning library), then seed its map.` };
  if (!seed.lines.length) return { error: `None of the library's ${seed.libraryParts} cut parts of ${b} is named on another BoM's map: nothing to seed.` };
  const at = meta.importedAt.getTime();
  return { at, review: { at, bom: seed.bom, lines: seed.lines, unplaced: seed.unplaced, libraryParts: seed.libraryParts, sig: seedSignature(seed) } };
}

/** The map seeded for a BoM, to review: nothing is written. */
export async function reviewPartsMap(bom: string): Promise<PartsMapReview | { error: string }> {
  const s = await seedOf(bom);
  return "error" in s ? s : s.review;
}

/** Save: the map seeded again, refused when it differs from the one reviewed (`sig`) or the inputs moved since (`at`),
 *  or the BoM got a map meanwhile; then its lines go in after the Parts Map's last row. */
export async function savePartsMap(bom: string, at: number, sig: string, by: { id: number | null; name: string | null }): Promise<{ lines: number } | { stale: true } | { error: string }> {
  const s = await seedOf(bom);
  if ("error" in s) return s;
  if (s.at !== at || s.review.sig !== sig) return { stale: true };
  const rows = JSON.parse(sig) as Cell[][], key = s.review.bom.toLowerCase();
  return insertMap(key,rows,at,by,FROM);
}

export async function importMap(bom:string, data:string, confirm:{at:number;sig:string}|null, by:{id:number;name:string|null}) {
  const inp = await trackingInputs();
  if (!inp) return {error:NOT_LOADED};
  const model = planBoms(inp.plans.TX).find(b=>norm(b)===norm(bom));
  if (!model || mappedModels(inp.pmap).has(norm(model))) return {error:"Choose a planned transformer BOM without a live map."};
  const parsed = mapPaste(data,model,partsOf("TR",inp));
  if ("error" in parsed) return {error:parsed.error};
  const rows = parsed.rows;
  const sig = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  const preview = await reviewInputsChange("paste-map|"+sig, input=>({pmap:[...input.pmap,...rows]}));
  if (!preview) return {error:NOT_LOADED};
  if (!confirm) return {review:{...preview,sig,count:rows.length}};
  if (confirm.at!==preview.at || confirm.sig!==sig) return {stale:true};
  return insertMap(norm(model),rows,preview.at,by,"Approved BOM import");
}

async function insertMap(key:string,rows:Grid,at:number,by:{id:number|null;name:string|null},source:string) {
  const stale = await trackingWrite(async (tx, { prev, now }) => {
    if (prev !== at) return true;
    const have = await tx.trackRow.findMany({ where: { ...COUNTED, tab: "pmap", voidedAt: null }, select: { cells: true } });
    if (have.some((r) => String((r.cells as Cell[])[1] ?? "").trim().toLowerCase() === key)) return true;
    // every origin: a new row's rowNo comes after every stored one
    const last = await tx.trackRow.aggregate({ where: { tab: "pmap" }, _max: { rowNo: true } });
    const from = Math.max(APP_ROW0, (last._max.rowNo ?? 0) + 1);
    const made = await tx.trackRow.createManyAndReturn({ data: rows.map((cells, i) => ({ tab: "pmap", rowNo: from + i, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: source })), select: { id: true, rowNo: true } });
    const idAt = new Map(made.map((m) => [m.rowNo, m.id]));
    await audited(tx, rows.map((cells, i) => ({ entity: "TrackRow", id: idAt.get(from + i)!, action: "insert", subject: rowSubject("pmap", cells), after: { cells, file: source }, line: auditLineOf("pmap", cells) })), by);
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: rows.length } } });
    return false;
  });
  if (stale) return { stale: true } as const;
  inputsChanged();
  return { lines: rows.length };
}

// ---- A map's lines by hand (#386): Admin › Planning library › Parts maps shows any map of a line and changes one line at a time ----
// (edit, add, void, put back), never deleting (ADR 0007): an edit keeps its before / after in Change history, a void
// marks the row and the engine reads a blank row in its place. Each change is reviewed first (the MOs whose figures
// move), then saved under the tracking lock, refused when the inputs moved since the review. The transformers' maps are
// per BoM; the LV panels' and the meter boxes' papers use their line's generic map (USS, PSS, MB): those are shown and
// changed, a per-BoM map of a box line is not started here (#386).

/** What the screen shows of one map line. */
export interface MapRowView {
  id: number;
  component: string; partNo: number | null; name: string; pcs: number | null; key: boolean; bent: boolean; libNames: string[];
  confidence: string; source: string;
  /** Typed or seeded in the app (else the sheet's). */
  app: boolean;
  /** Changed in the app since: its history shows before and after. */
  changed: boolean;
  voided: { at: string; by: string | null; reason: string | null } | null;
  /** A TR line's link to its cut parts in the cutting library (#391); null on a box line's map or when the library
   *  cannot be read. */
  link: LineLink | null;
}
/** A map a line can show: a BoM (TR) or the line's generic map (USS, PSS, MB), its live lines, and the plan's orders of
 *  a BoM (null for a generic map). */
export interface MapModel { model: string; lines: number; orders: number | null }
/** A TR map's side of the cutting library (#391): the BoM's cut parts (what a line links to), and those no live line
 *  takes. */
export interface MapLibrary { parts: LibraryChoice[]; untaken: LinkedPart[] }
export interface PartsMapView { at: number; models: MapModel[]; parts: string[]; model: string | null; rows: MapRowView[]; library: MapLibrary | null }

/** Where a typed line says it came from. */
const TYPED_FROM = "typed (Plan orders: Parts maps)";
export const NOT_LOADED = "The plan list is not loaded yet — try again in a minute.";

/** A stored Parts Map row, with its product line and model key read once. */
type StoredRow = { id: number; cells: Cell[]; line: ProductLine | null; model: string; origin: string; changedAt: Date | null; voidedAt: Date | null; voidedBy: string | null; voidReason: string | null };

/** Every counted Parts Map row in the engine's order (rowNo), as its inputs read them, and the inputs' stamp they
 *  belong to (one snapshot: a write in between cannot pair rows with another stamp). */
async function storedRows(): Promise<{ at: number | null; rows: StoredRow[] }> {
  return prisma.$transaction(async (tx) => {
    const meta = await tx.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
    const rows = await tx.trackRow.findMany({ where: { ...COUNTED, tab: "pmap" }, orderBy: { rowNo: "asc" }, select: { id: true, cells: true, origin: true, changedAt: true, voidedAt: true, voidedBy: true, voidReason: true } });
    return { at: meta?.importedAt.getTime() ?? null, rows: rows.map((r) => { const cells = r.cells as Cell[]; return { ...r, cells, line: screenLineOf(cells[PMAP_COLS.line]), model: norm(cells[PMAP_COLS.model]) }; }) };
  }, { isolationLevel: "RepeatableRead" });
}

/** The plan's models of a line, one per order: TR its BoMs, a box line its FGs (`planFgs`) with the map line a new map
 *  of it takes. */
function planModelsOf(line: ProductLine, inp: TrackInputs): { model: string; line: string }[] {
  return line === "TR" ? planBoms(inp.plans.TX).map((model) => ({ model, line: PMAP_LINES.TR[0] })) : planFgs(inp.plans[line], line).map((f) => ({ model: f.fg, line: f.line }));
}

/** The maps `line` shows: its generic ones (LV, MB), every model its rows name, and the plan's BoMs (TR) or FGs (LV,
 *  MB: a box design's own map, #731). */
function modelsOf(line: ProductLine, rows: readonly StoredRow[], inp: TrackInputs): MapModel[] {
  const boms = planModelsOf(line, inp).map((m) => m.model), count = new Map<string, number>();
  for (const b of boms) count.set(norm(b), (count.get(norm(b)) ?? 0) + 1);
  const out = new Map<string, MapModel>();
  const add = (model: string) => { const k = norm(model); if (k && !out.has(k)) out.set(k, { model: model.trim(), lines: 0, orders: line === "TR" || count.has(k) ? count.get(k) ?? 0 : null }); return out.get(k); };
  if (line !== "TR") PMAP_LINES[line].forEach(add);
  for (const r of rows) if (r.line === line) { const m = add(String(r.cells[PMAP_COLS.model] ?? "")); if (m && !r.voidedAt) m.lines++; }
  boms.forEach(add);
  return [...out.values()].sort((a, b) => b.lines - a.lines || a.model.localeCompare(b.model));
}

/** The line's components (Planning library › Components, ADR 0083): a map line's component is one of them. */
const partsOf = (line: ProductLine, inp: TrackInputs): string[] => [...new Set((line === "TR" ? inp.settings.txParts : inp.settings.lvParts).map((p) => p.trim()).filter(Boolean))];

const rowView = (r: StoredRow): Omit<MapRowView, "link"> => ({
  id: r.id, ...mapLineFields(r.cells),
  confidence: String(r.cells[PMAP_COLS.confidence] ?? "").trim(), source: String(r.cells[PMAP_COLS.source] ?? "").trim(),
  app: r.origin === "app", changed: !!r.changedAt,
  voided: r.voidedAt ? { at: r.voidedAt.toISOString(), by: r.voidedBy, reason: r.voidReason } : null,
});

/** One map line as it is stored: its product line, its map and its typed fields (null: no such Parts Map line). */
export async function mapLineOf(id: number): Promise<{ line: ProductLine | null; model: string; fields: Required<MapLineFields>; voided: boolean } | null> {
  const r = (await storedRows()).rows.find((x) => x.id === id);
  return r ? { line: r.line, model: String(r.cells[PMAP_COLS.model] ?? "").trim(), fields: mapLineFields(r.cells), voided: !!r.voidedAt } : null;
}

/** A line's maps, and the lines of `model` (none or not one of them: the first, the one with the most lines). */
export async function partsMapView(line: ProductLine, model: string | null): Promise<PartsMapView | null> {
  const [inp, { at, rows }] = await Promise.all([trackingInputs(), storedRows()]);
  if (at === null || !inp) return null;
  const models = modelsOf(line, rows, inp), picked = (model && models.find((m) => norm(m.model) === norm(model))) || models[0];
  const mine = picked ? rows.filter((r) => r.line === line && r.model === norm(picked.model)).map(rowView) : [];
  // a TR map's cut parts
  const tr = line === "TR" && picked ? libraryOfModel(await libraryParts([picked.model]), picked.model) : null;
  const linking = tr && libraryLinks(mine, tr);
  return {
    at, models, parts: partsOf(line, inp), model: picked?.model ?? null,
    rows: mine.map((r) => ({ ...r, link: linking?.links.get(r.id) ?? null })).sort(byMapOrder),
    library: tr && linking && { parts: libraryChoices(tr.map(linkedPart)), untaken: linking.untaken },
  };
}

/** What a change writes, one row (`id` none for an add), and how it moves the Parts Map grid the engine reads. */
type MapPlan = { at: number; key: string; grid: (pmap: Grid) => Grid } & (
  | { kind: "add"; after: Cell[] }
  | { kind: "edit"; id: number; before: Cell[]; after: Cell[] }
  | { kind: "void" | "restore"; id: number; cells: Cell[] });

async function mapChangePlan(change: PartsMapChange): Promise<MapPlan | { error: string }> {
  const [inp, { at, rows }] = await Promise.all([trackingInputs(), storedRows()]);
  if (!inp || at === null) return { error: NOT_LOADED };
  // a TR line's drawings are checked against its BoM's cut parts in the library, read only when the change names some
  const named = change.line === "TR" && "fields" in change && !!change.fields.libNames?.length;
  const bom = change.kind === "add" ? change.model : rows.find((r) => r.id === change.id)?.model;
  const all = named && bom ? await libraryParts([bom]) : null;
  /** The part numbers of a map's live lines by component, but row `except`'s. */
  const taken = (model: string, except: number | null) => {
    const out = new Map<string, Set<number>>();
    for (const r of rows) if (!r.voidedAt && r.id !== except && r.model === norm(model)) takePartNo(out, mapLineFields(r.cells));
    return out;
  };
  const refused = (issues: string[]) => ({ error: `The line: ${issues.join(", ")}.` });
  /** How a line's drawings are checked: against the BoM's library cut parts and the map's other live lines'. */
  const links = (model: string, except: number | null, kept?: Set<string>): LinkCheck => ({
    library: all && libraryOfModel(all, model), kept,
    elsewhere: new Set(rows.filter((r) => !r.voidedAt && r.id !== except && r.model === norm(model)).flatMap((r) => mapLineFields(r.cells).libNames).map(norm)),
  });

  if (change.kind === "add") {
    const model = modelsOf(change.line, rows, inp).find((m) => norm(m.model) === norm(change.model));
    if (!model) return { error: `${change.model} is not a map of this line: pick one from the list.` };
    const { issues, component } = mapLineIssues(change.fields, partsOf(change.line, inp), taken(model.model, null), links(model.model, null));
    if (issues.length) return refused(issues);
    // a map's rows keep their line; a new map takes its plan orders' (TX; a box FG's MB / USS / PSS), or its own name
    // (a box line's generic map)
    const own = rows.find((r) => r.model === norm(model.model) && r.line === change.line);
    const planned = planModelsOf(change.line, inp).find((m) => norm(m.model) === norm(model.model) && m.line);
    const lineCol = own ? String(own.cells[PMAP_COLS.line]).trim() : planned?.line ?? (change.line === "TR" ? PMAP_LINES.TR[0] : model.model.toUpperCase());
    const after = typedMapCells(lineCol, model.model, change.fields, component);
    return { at, kind: "add", after, key: JSON.stringify(["add", after]), grid: (g) => [...g, after] };
  }
  const i = rows.findIndex((r) => r.id === change.id), row = rows[i];
  if (!row) return { error: "This line is no longer on the map: refresh the list." };
  if (row.line !== change.line) return { error: "This line belongs to another line's map." };
  // the grid is the inputs' own (the same counted rows in the same order, the stamp checked): row i swapped
  const swap = (cells: Cell[]) => (g: Grid) => g.map((c, j) => (j === i ? cells : c));
  const key = (cells: Cell[]) => JSON.stringify([change.kind, row.id, cells]);
  if (change.kind === "edit") {
    if (row.voidedAt) return { error: "Put the line back before editing it." };
    const had = new Set(mapLineFields(row.cells).libNames.map(norm));
    const { issues, component } = mapLineIssues(change.fields, partsOf(change.line, inp), taken(row.model, row.id), links(row.model, row.id, had));
    if (issues.length) return refused(issues);
    const after = editedMapCells(row.cells, change.fields, component);
    if (!changedMapFields(row.cells, after).length) return { error: "Nothing was changed." };
    return { at, kind: "edit", id: row.id, before: row.cells, after, key: key(after), grid: swap(after) };
  }
  if (change.kind === "void") {
    if (row.voidedAt) return { error: "This line is voided already." };
    return { at, kind: "void", id: row.id, cells: row.cells, key: key(row.cells), grid: swap(voidedCells(row.cells)) };
  }
  if (!row.voidedAt) return { error: "This line is not voided." };
  const f = mapLineFields(row.cells);
  if (f.partNo !== null && taken(row.model, row.id).get(norm(f.component))?.has(f.partNo)) return { error: `${f.component} #${f.partNo} is on this map again since: void that line first, or keep this one voided.` };
  return { at, kind: "restore", id: row.id, cells: row.cells, key: key(row.cells), grid: swap(row.cells) };
}

/** What a change would move, before it is saved: the MOs whose figures move. Nothing is written. */
export async function reviewMapChange(change: PartsMapChange): Promise<{ at: number; moved: MovedMo[] } | { error: string }> {
  const plan = await mapChangePlan(change);
  if ("error" in plan) return plan;
  const r = await reviewInputsChange(`pmap|${plan.at}|${plan.key}`, (inp) => ({ pmap: plan.grid(inp.pmap) }));
  if (!r) return { error: NOT_LOADED };
  // the map read and the inputs run must be the same moment, or the review would mix two states
  return r.at === plan.at ? r : { error: "The parts maps or the papers changed just now: review it again." };
}

/** Saves a reviewed change: refused when the inputs moved since the review (`at`). A void needs its reason. */
export async function saveMapChange(change: PartsMapChange, at: number, by: { id: number | null; name: string | null }, reason: string): Promise<{ ok: true } | { stale: true } | { error: string }> {
  const why = reason.trim().slice(0, 300) || null;
  if (change.kind === "void" && !why) return { error: "Say why the line is voided." };
  const plan = await mapChangePlan(change);
  if ("error" in plan) return plan;
  if (plan.at !== at) return { stale: true };
  const cells = "cells" in plan ? plan.cells : plan.after;
  const stale = await trackingWrite(async (tx, { prev, now }) => {
    if (prev !== at) return true;
    const entry = { entity: "TrackRow" as const, subject: rowSubject("pmap", cells), reason: why, line: auditLineOf("pmap", cells) };
    if (plan.kind === "add") {
      // every origin: a new row's rowNo comes after every stored one
      const last = await tx.trackRow.aggregate({ where: { tab: "pmap" }, _max: { rowNo: true } });
      const made = await tx.trackRow.create({ data: { tab: "pmap", rowNo: Math.max(APP_ROW0, (last._max.rowNo ?? 0) + 1), cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: TYPED_FROM }, select: { id: true } });
      await audited(tx, { ...entry, id: made.id, action: "insert", after: { cells, file: TYPED_FROM } }, by);
    } else if (plan.kind === "edit") {
      await tx.trackRow.update({ where: { id: plan.id }, data: { cells, changedAt: now } });
      await audited(tx, { ...entry, id: plan.id, action: "update", changed: changedMapFields(plan.before, cells), before: { cells: plan.before }, after: { cells } }, by);
    } else {
      const voiding = plan.kind === "void";
      await tx.trackRow.update({ where: { id: plan.id }, data: voiding ? { voidedAt: now, voidedBy: by.name, voidReason: why } : { voidedAt: null, voidedBy: null, voidReason: null } });
      await audited(tx, { ...entry, id: plan.id, action: "update", changed: [voiding ? "voided" : "restored"], before: { cells, voided: !voiding }, after: { cells, voided: voiding } }, by);
    }
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, ...(plan.kind === "add" ? { rows: { increment: 1 } } : {}) } });
    return false;
  });
  if (stale) return { stale: true };
  inputsChanged();
  return { ok: true };
}

/** A line's maps as the BoM parts check reads them (#529): each map's live lines in the engine's order, by its model
 *  (lower case), and the line's parts list. Null while the inputs are not loaded. */
export async function liveMapsOf(line: ProductLine): Promise<{ maps: Map<string, CheckLine[]>; parts: string[] } | null> {
  const [inp, { at, rows }] = await Promise.all([trackingInputs(), storedRows()]);
  if (!inp || at === null) return null;
  const maps = new Map<string, CheckLine[]>();
  for (const r of rows) if (r.line === line && !r.voidedAt && r.model) groupPush(maps, r.model, { id: r.id, fields: mapLineFields(r.cells) });
  return { maps, parts: partsOf(line, inp) };
}

/** A Parts Map row's product line (its Change history opens to whom may change that line's maps); null for another
 *  kind of row. */
export async function partsMapRowLine(id: number): Promise<ProductLine | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  // every origin: only the row's tab and line are read
  const r = await prisma.trackRow.findUnique({ where: { id }, select: { tab: true, cells: true } });
  return r?.tab === "pmap" ? screenLineOf((r.cells as Cell[])[PMAP_COLS.line]) : null;
}

/** The BoM's drawn library parts no live line takes (#763): the cut set's untaken and those out of the cut set (fins,
 *  stiffeners, frames, rods), each with its plates; the 3D draws them as "Not on the map". */
function offMapOf(library: readonly LibraryPart[], bom: string, untaken: readonly LinkedPart[], cutSet: readonly LibraryPart[], drawn: ReadonlyMap<string, DrawnPlate[]> | null): LinkedPart[] {
  if (!drawn?.size) return [];
  const free = new Set(untaken.map((p) => p.id)), inSet = new Set(cutSet.map((p) => String(p.part_id ?? "")));
  return library.filter((p) => norm(p.model_id) === norm(bom) && p.part_id && drawn.has(String(p.part_id)) && (!inSet.has(String(p.part_id)) || free.has(String(p.part_id))))
    .map((p) => ({ ...linkedPart(p), drawn: drawn.get(String(p.part_id)) }));
}

/** The live lines of the maps that answer a BoM's papers (#536, the BoM map): the BoM's own map and (LV, MB) its
 *  orders' FG maps (`fgs`, #731) and its line's generic ones, each TR line with its library cut parts, the BoM's cut
 *  parts no live line takes (TR), and the model a new line goes on (the BoM's own map; on a box line the FG map that has
 *  lines, else the generic map that has lines, else the line's first). Null while the inputs are not loaded. */
export async function mapLinesOfBom(line: ProductLine, bom: string, fgs: readonly string[] = []): Promise<{ lines: MapLine[]; untaken: LinkedPart[]; offMap: LinkedPart[]; model: string | null } | null> {
  const tr = line === "TR" && !!bom.trim();
  const [{ at, rows }, library] = await Promise.all([storedRows(), tr ? libraryParts([bom]) : null]);
  const drawn = library && await drawnPartsOf(bom, library.filter((p) => norm(p.model_id) === norm(bom)));
  if (at === null) return null;
  const models = new Set([norm(bom), ...(line === "TR" ? [] : [...fgs, ...PMAP_LINES[line]].map(norm))].filter(Boolean));
  const stored = rows.filter((r) => r.line === line && models.has(r.model) && !r.voidedAt);
  const mine = stored.map(rowView);
  const shownModel = new Map(stored.map((r) => [r.id, String(r.cells[PMAP_COLS.model] ?? "").trim()]));
  const lib = library && libraryOfModel(library, bom);
  const linking = lib && libraryLinks(mine, lib);
  const own = stored.some((r) => r.model === norm(bom));
  const generic = line === "TR" ? null : [...fgs, ...PMAP_LINES[line]].find((m) => stored.some((r) => r.model === norm(m))) ?? PMAP_LINES[line][0];
  return {
    lines: mine.map((r) => ({ id: r.id, model: shownModel.get(r.id) ?? "", component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, bent: r.bent, cut: (linking?.links.get(r.id)?.parts ?? []).map((p) => (p.id && drawn?.has(p.id) ? { ...p, drawn: drawn.get(p.id) } : p)) })),
    untaken: linking?.untaken ?? [],
    offMap: offMapOf(library ?? [], bom, linking?.untaken ?? [], lib ?? [], drawn),
    model: line === "TR" || own ? bom.trim() || null : generic,
  };
}
