import "server-only";
import { prisma } from "@/lib/db";
import { audited } from "@/lib/server/audited";
import { planner } from "@/lib/server/plannerApi";
import { inputsChanged, reviewInputsChange, trackingInputs, trackingWrite } from "@/lib/server/tracking";
import { listsRows, PMAP_COLS, type Cell, type Grid, type TrackInputs } from "@/lib/tracking/engine";
import { COUNTED, voidedCells } from "@/lib/tracking/inputs";
import { APP_ROW0 } from "@/lib/tracking/intake";
import { auditLineOf, rowSubject, type MovedMo } from "@/lib/tracking/recordingLog";
import { PMAP_LINES, bomsWithoutMap, byMapOrder, changedMapFields, drawingsTwice, editedMapCells, hasPartsMap, libraryLinks, libraryOfModel, mapLineFields, mapLineIssues, mappedModels, norm, planBoms, seedPartsMap, seedSignature, typedMapCells, type LibraryPart, type LineLink, type LinkedPart, type PartsMapChange, type SeededLine } from "@/lib/tracking/partsMap";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";

// The Parts Map's writer (#268): a BoM with no map lines gets them seeded from the planner's cutting library
// (lib/tracking/partsMap.ts), reviewed on Plan orders, then saved as `pmap` rows: app rows after the sheet's (APP_ROW0
// on, so a reload of the sheet's state keeps them), under the tracking inputs' lock, a Change history row per line,
// and the report recomputed (TrackMeta.importedAt). The parts maps are the transformers' (TX): the LV panels' and the
// meter boxes' papers number their parts by the line's form legend, whose generic map lines (USS, MB) are there.

const LINE = "TX";
/** What the history and the rows say they came from. */
const FROM = "cutting library (Plan orders: Parts maps)";

const LIB_TTL = 5 * 60_000;
let lib: { at: number; got: Promise<LibraryPart[]> } | null = null;
const LIB_RETRY = 60_000;
let libDown = 0;
/** The library's cut parts (the planner's table "parts"), asked at most every 5 minutes; a failed ask is not kept, and
 *  for a minute after one the library is taken as unreachable (a screen does not wait on a planner that is down). */
function libraryParts(): Promise<LibraryPart[]> {
  if (Date.now() - libDown < LIB_RETRY && !lib) return Promise.reject(new Error("the cutting library is unreachable"));
  if (!lib || Date.now() - lib.at > LIB_TTL) {
    const got = planner<{ rows?: LibraryPart[] }>("/api/table?id=parts", { timeoutMs: 20_000 }).then((t) => t.rows ?? []);
    lib = { at: Date.now(), got };
    got.catch(() => { if (lib?.got === got) { lib = null; libDown = Date.now(); } });
  }
  return lib.got;
}
/** The library for a screen or a check that can go on without it: what `libraryParts` has within a few seconds, else
 *  null (the links are not shown, or not checked). */
const LIB_WAIT = 5_000;
function libraryOrNull(): Promise<LibraryPart[] | null> {
  return Promise.race([libraryParts().catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), LIB_WAIT))]);
}

/** The TX plan's BoMs (and `extra`, the new orders of a file under review) that have no map lines, with their orders
 *  and how many cut parts the library has for each; `library` = null when the planner did not answer. */
export async function partsMapGaps(extra: readonly string[] = []): Promise<{ boms: { bom: string; orders: number; libraryParts: number | null }[]; library: boolean } | null> {
  const inp = await trackingInputs();
  if (!inp) return null;
  const plan = planBoms(inp.plans.TX);
  const boms = bomsWithoutMap(inp.pmap, [...plan, ...extra]);
  const parts = await libraryParts().catch(() => null);
  const count = (bom: string) => (parts ? parts.filter((p) => String(p.model_id ?? "").trim().toLowerCase() === bom.toLowerCase() && /^yes/i.test(String(p.in_cut_set ?? "").trim())).length : null);
  const orders = (bom: string) => plan.filter((b) => b.toLowerCase() === bom.toLowerCase()).length;
  return { boms: boms.map((bom) => ({ bom, orders: orders(bom), libraryParts: count(bom) })), library: !!parts };
}

/** The TX plan's BoMs with no map, lower case (the Plan Tracker's "no parts map" badge). */
export async function bomsWithNoPartsMap(boms: readonly string[]): Promise<string[]> {
  const inp = await trackingInputs();
  return inp ? bomsWithoutMap(inp.pmap, boms).map((b) => b.toLowerCase()) : [];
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
  const seed = seedPartsMap(b, await libraryParts(), inp.pmap, LINE);
  if (!seed.libraryParts) return { error: `The cutting library has no cut parts for ${b}: add the BoM to the library (Planning), then seed its map.` };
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
  const stale = await trackingWrite(async (tx, { prev, now }) => {
    if (prev !== at) return true;
    const have = await tx.trackRow.findMany({ where: { ...COUNTED, tab: "pmap", voidedAt: null }, select: { cells: true } });
    if (have.some((r) => String((r.cells as Cell[])[1] ?? "").trim().toLowerCase() === key)) return true;
    // every origin: a new row's rowNo comes after every stored one
    const last = await tx.trackRow.aggregate({ where: { tab: "pmap" }, _max: { rowNo: true } });
    const from = Math.max(APP_ROW0, (last._max.rowNo ?? 0) + 1);
    const made = await tx.trackRow.createManyAndReturn({ data: rows.map((cells, i) => ({ tab: "pmap", rowNo: from + i, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: FROM })), select: { id: true, rowNo: true } });
    const idAt = new Map(made.map((m) => [m.rowNo, m.id]));
    await audited(tx, rows.map((cells, i) => ({ entity: "TrackRow", id: idAt.get(from + i)!, action: "insert", subject: rowSubject("pmap", cells), after: { cells, file: FROM }, line: auditLineOf("pmap", cells) })), by);
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: rows.length } } });
    return false;
  });
  if (stale) return { stale: true };
  inputsChanged();
  return { lines: rows.length };
}

// ---- A map's lines by hand (#386): Plan orders › Parts maps shows any map of a line and changes one line at a time ----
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
 *  takes; `reachable` false when the planner did not answer (the links are not shown then). */
export interface MapLibrary { reachable: boolean; parts: LinkedPart[]; untaken: LinkedPart[] }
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

/** The maps `line` shows: its generic ones (LV, MB), every model its rows name, and (TR) the plan's BoMs. */
function modelsOf(line: ProductLine, rows: readonly StoredRow[], inp: TrackInputs): MapModel[] {
  const boms = line === "TR" ? planBoms(inp.plans.TX) : [], count = new Map<string, number>();
  for (const b of boms) count.set(norm(b), (count.get(norm(b)) ?? 0) + 1);
  const out = new Map<string, MapModel>();
  const add = (model: string) => { const k = norm(model); if (k && !out.has(k)) out.set(k, { model: model.trim(), lines: 0, orders: line === "TR" ? count.get(k) ?? 0 : null }); return out.get(k); };
  if (line !== "TR") PMAP_LINES[line].forEach(add);
  for (const r of rows) if (r.line === line) { const m = add(String(r.cells[PMAP_COLS.model] ?? "")); if (m && !r.voidedAt) m.lines++; }
  boms.forEach(add);
  return [...out.values()].sort((a, b) => b.lines - a.lines || a.model.localeCompare(b.model));
}

/** The line's parts list (the Lists' TX parts, or LV / MB parts): a map line's component is one of them. */
const partsOf = (line: ProductLine, inp: TrackInputs): string[] => [...new Set(listsRows(inp.lists).map((r) => String((line === "TR" ? r.txPart : r.lvPart) ?? "").trim()).filter(Boolean))];

const rowView = (r: StoredRow): Omit<MapRowView, "link"> => ({
  id: r.id, ...mapLineFields(r.cells),
  confidence: String(r.cells[PMAP_COLS.confidence] ?? "").trim(), source: String(r.cells[PMAP_COLS.source] ?? "").trim(),
  app: r.origin === "app", changed: !!r.changedAt,
  voided: r.voidedAt ? { at: r.voidedAt.toISOString(), by: r.voidedBy, reason: r.voidReason } : null,
});

/** A line's maps, and the lines of `model` (none or not one of them: the first, the one with the most lines). */
export async function partsMapView(line: ProductLine, model: string | null): Promise<PartsMapView | null> {
  const [inp, { at, rows }, all] = await Promise.all([trackingInputs(), storedRows(), line === "TR" ? libraryOrNull() : null]);
  if (at === null || !inp) return null;
  const models = modelsOf(line, rows, inp), picked = (model && models.find((m) => norm(m.model) === norm(model))) || models[0];
  const mine = picked ? rows.filter((r) => r.line === line && r.model === norm(picked.model)).map(rowView) : [];
  if (line !== "TR" || !picked) return { at, models, parts: partsOf(line, inp), model: picked?.model ?? null, rows: mine.map((r) => ({ ...r, link: null })).sort(byMapOrder), library: null };
  const lib = all ? libraryOfModel(all, picked.model) : [];
  const { links, untaken } = libraryLinks(mine, lib);
  return {
    at, models, parts: partsOf(line, inp), model: picked.model,
    rows: mine.map((r) => ({ ...r, link: all ? links.get(r.id) ?? null : null })).sort(byMapOrder),
    library: { reachable: !!all, parts: libraryLinks([], lib).untaken, untaken: all ? untaken : [] },
  };
}

/** A TR map's cut parts in the library, to check a line's links (null: not a TR map, or the library cannot be read, so
 *  a link is not checked). */
async function libraryFor(line: ProductLine, model: string): Promise<LibraryPart[] | null> {
  if (line !== "TR") return null;
  const all = await libraryOrNull();
  return all && libraryOfModel(all, model);
}

/** What a change writes, one row (`id` none for an add), and how it moves the Parts Map grid the engine reads. */
type MapPlan = { at: number; key: string; grid: (pmap: Grid) => Grid } & (
  | { kind: "add"; after: Cell[] }
  | { kind: "edit"; id: number; before: Cell[]; after: Cell[] }
  | { kind: "void" | "restore"; id: number; cells: Cell[] });

async function mapChangePlan(change: PartsMapChange): Promise<MapPlan | { error: string }> {
  const [inp, { at, rows }] = await Promise.all([trackingInputs(), storedRows()]);
  if (!inp || at === null) return { error: NOT_LOADED };
  /** The part numbers of a map's live lines by component, but row `except`'s. */
  const taken = (model: string, except: number | null) => {
    const out = new Map<string, Set<number>>();
    for (const r of rows) {
      if (r.voidedAt || r.id === except || r.model !== norm(model)) continue;
      const f = mapLineFields(r.cells);
      if (f.partNo !== null) out.set(norm(f.component), (out.get(norm(f.component)) ?? new Set()).add(f.partNo));
    }
    return out;
  };
  const refused = (issues: string[]) => ({ error: `The line: ${issues.join(", ")}.` });
  /** The drawings a map's other live lines link (lower case), but row `except`'s. */
  const linkedBy = (model: string, except: number | null) => new Set(rows.filter((r) => !r.voidedAt && r.id !== except && r.model === norm(model)).flatMap((r) => mapLineFields(r.cells).libNames).map(norm));

  if (change.kind === "add") {
    const model = modelsOf(change.line, rows, inp).find((m) => norm(m.model) === norm(change.model));
    if (!model) return { error: `${change.model} is not a map of this line: pick one from the list.` };
    const { issues, component } = mapLineIssues(change.fields, partsOf(change.line, inp), taken(model.model, null), await libraryFor(change.line, model.model));
    issues.push(...drawingsTwice(change.fields.libNames, linkedBy(model.model, null)));
    if (issues.length) return refused(issues);
    // a map's rows keep their line; a new map takes its line's (TX), or its own name (a box line's generic map)
    const own = rows.find((r) => r.model === norm(model.model) && r.line === change.line);
    const lineCol = own ? String(own.cells[PMAP_COLS.line]).trim() : change.line === "TR" ? PMAP_LINES.TR[0] : model.model.toUpperCase();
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
    // a name the line had already may stay: only a link added here must be a cut part of the BoM
    const had = new Set(mapLineFields(row.cells).libNames.map(norm)), lib = await libraryFor(change.line, String(row.cells[PMAP_COLS.model] ?? ""));
    const fresh = change.fields.libNames?.filter((n) => !had.has(norm(n)));
    const { issues, component } = mapLineIssues({ ...change.fields, libNames: fresh }, partsOf(change.line, inp), taken(row.model, row.id), lib);
    issues.push(...drawingsTwice(change.fields.libNames, linkedBy(row.model, row.id))); // every name it keeps, old ones too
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

/** A Parts Map row's product line (its Change history opens to whom may change that line's maps); null for another
 *  kind of row. */
export async function partsMapRowLine(id: number): Promise<ProductLine | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  // every origin: only the row's tab and line are read
  const r = await prisma.trackRow.findUnique({ where: { id }, select: { tab: true, cells: true } });
  return r?.tab === "pmap" ? screenLineOf((r.cells as Cell[])[PMAP_COLS.line]) : null;
}
