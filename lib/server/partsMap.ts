import "server-only";
import { createHash } from "node:crypto";
import { mapPaste } from "@/lib/tracking/paste";
import { prisma } from "@/lib/db";
import { audited } from "@/lib/server/audited";
import { oncePerInputs } from "@/lib/server/perInputs";
import { inputsChanged, reviewInputsChange, trackingInputs, trackingWrite } from "@/lib/server/tracking";
import { PMAP_COLS, type Cell, type Grid, type TrackInputs } from "@/lib/tracking/engine";
import { COUNTED, voidedCells } from "@/lib/tracking/inputs";
import { APP_ROW0 } from "@/lib/tracking/intake";
import { auditLineOf, rowSubject, type MovedMo } from "@/lib/tracking/recordingLog";
import { PMAP_LINES, byMapOrder, changedMapFields, editedMapCells, groupIssues, hasPartsMap, holderOf, mapLineFields, mapLineIssues, mapNamesFor, mappedModels, norm, planBoms, planDesigns, planFgs, takePartNo, typedMapCells, type LinkCheck, type MapLineFields, type PartsMapChange } from "@/lib/tracking/partsMap";
import { groupPush, type MapLine } from "@/lib/tracking/bomMap";
import type { CheckLine } from "@/lib/tracking/bomPartsCheck";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";

// The Parts Map's writer (#268): a BoM's map typed line by line or pasted whole (the approved map), saved as `pmap`
// rows: app rows after the sheet's (APP_ROW0 on, so a reload of the sheet's state keeps them), under the tracking
// inputs' lock, a Change history row per line, and the report recomputed (TrackMeta.importedAt). The parts maps are
// the transformers' (TX): the LV panels' and the meter boxes' papers number their parts by the line's form legend,
// whose generic map lines (USS, MB) are there. The cutting library maps were once seeded from left the app (#848).

/** Whether a TX BoM has map lines (Trace's badge); null when the inputs are not loaded. */
export async function bomHasPartsMap(bom: string): Promise<boolean | null> {
  const inp = await trackingInputs();
  return inp ? hasPartsMap(mappedModels(inp.pmap), { bom }) : null;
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

// ---- A map's lines by hand (#386): Setup › Parts maps shows any map of a line and changes one line at a time ----
// (edit, add, void, put back), never deleting (ADR 0007): an edit keeps its before / after in Change history, a void
// marks the row and the engine reads a blank row in its place. Each change is reviewed first (the MOs whose figures
// move), then saved under the tracking lock, refused when the inputs moved since the review. The transformers' maps are
// per BoM; the LV panels' and the meter boxes' papers use their line's generic map (USS, PSS, MB): those are shown and
// changed, a per-BoM map of a box line is not started here (#386).

/** What the screen shows of one map line. */
export interface MapRowView {
  id: number;
  component: string; partNo: number | null; name: string; pcs: number | null; key: boolean; bent: boolean; libNames: string[];
  /** A Part group's single parts (ADR 0100): empty = a part of its own. */
  group: number[];
  confidence: string; source: string;
  /** Typed or seeded in the app (else the sheet's). */
  app: boolean;
  /** Changed in the app since: its history shows before and after. */
  changed: boolean;
  voided: { at: string; by: string | null; reason: string | null } | null;
}
/** A map a line can show: a BoM (TR) or the line's generic map (USS, PSS, MB), its live lines, and the plan's orders of
 *  a BoM (null for a generic map). */
export interface MapModel { model: string; lines: number; orders: number | null }
export interface PartsMapView { at: number; models: MapModel[]; parts: string[]; model: string | null; rows: MapRowView[] }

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

/** The same rows for a reader, read once per change of them; what plans or writes a change reads its own (`storedRows`). */
const readRows = oncePerInputs(storedRows, 1);

/** The plan's models of a line, one per order: TR its BoMs, a box line its FGs (`planFgs`) and the designs that split
 *  one FG (`planDesigns`, #1165), with the map line a new map of it takes. */
function planModelsOf(line: ProductLine, inp: TrackInputs): { model: string; line: string }[] {
  if (line === "TR") return planBoms(inp.plans.TX).map((model) => ({ model, line: PMAP_LINES.TR[0] }));
  return [...planFgs(inp.plans[line], line).map((f) => ({ model: f.fg, line: f.line })), ...planDesigns(inp.plans[line], line).map((d) => ({ model: d.design, line: d.line }))];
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

/** The line's components (Factory settings › Components, ADR 0083): a map line's component is one of them. */
const partsOf = (line: ProductLine, inp: TrackInputs): string[] => [...new Set((line === "TR" ? inp.settings.txParts : inp.settings.lvParts).map((p) => p.trim()).filter(Boolean))];

const rowView = (r: StoredRow): MapRowView => ({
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

/** The map a recorded row counts by, by the address that asks for it (`rowMapHref`); the name asked when it has none. */
export async function countedMap(line: ProductLine, ask: { of?: string; mo?: string; fg?: string; part?: string }): Promise<string> {
  const name = ask.of || ask.mo;
  if (!name) return "";
  return (await partsMapView(line, ask.of || null, { mo: ask.mo, fg: ask.fg, component: ask.part }))?.model || name;
}

/** A line's maps, and the lines of `model` (none asked: the one with the most lines). A name that is no map, or `counts`
 *  (an order's own question), gives the map the engine counts its papers by (of one component when it is named): its
 *  own, its FG's, its line's; none of them = no map, never another product's. */
export async function partsMapView(line: ProductLine, model: string | null, counts?: { mo?: string; fg?: string; component?: string }): Promise<PartsMapView | null> {
  const [inp, { at, rows }] = await Promise.all([trackingInputs(), readRows()]);
  if (at === null || !inp) return null;
  const models = modelsOf(line, rows, inp), named = (name: string) => models.find((m) => norm(m.model) === norm(name));
  const picked = !model && !counts ? models[0] : (!counts && named(model!)) || countedBy(mapNamesFor(line, inp.plans[line === "TR" ? "TX" : line], { model: model ?? "", ...counts }));
  function countedBy(names: readonly string[]): MapModel | undefined {
    const has = (name: string) => rows.some((r) => !r.voidedAt && r.line === line && r.model === norm(name) && (!counts?.component || norm(r.cells[PMAP_COLS.component]) === norm(counts.component)));
    const at = names.find(has) ?? names.find(named);
    return at ? named(at) : undefined;
  }
  const mine = picked ? rows.filter((r) => r.line === line && r.model === norm(picked.model)).map(rowView) : [];
  return { at, models, parts: partsOf(line, inp), model: picked?.model ?? null, rows: mine.sort(byMapOrder) };
}

/** What a change writes, one row (`id` none for an add), and how it moves the Parts Map grid the engine reads. */
type MapPlan = { at: number; key: string; grid: (pmap: Grid) => Grid } & (
  | { kind: "add"; after: Cell[] }
  | { kind: "edit"; id: number; before: Cell[]; after: Cell[] }
  | { kind: "void" | "restore"; id: number; cells: Cell[] });

async function mapChangePlan(change: PartsMapChange): Promise<MapPlan | { error: string }> {
  const [inp, { at, rows }] = await Promise.all([trackingInputs(), storedRows()]);
  if (!inp || at === null) return { error: NOT_LOADED };
  return planOn(change, inp, at, rows);
}

/** A change planned on the maps as `rows` hold them (the stored ones, or as earlier changes of a batch leave them). */
function planOn(change: PartsMapChange, inp: TrackInputs, at: number, rows: readonly StoredRow[]): MapPlan | { error: string } {
  /** The part numbers of a map's live lines by component, but row `except`'s. */
  const taken = (model: string, except: number | null) => {
    const out = new Map<string, Set<number>>();
    for (const r of rows) if (!r.voidedAt && r.id !== except && r.model === norm(model)) takePartNo(out, mapLineFields(r.cells));
    return out;
  };
  const refused = (issues: string[]) => ({ error: `The line: ${issues.join(", ")}.` });
  /** A map's other live lines (a Part group's parts and holders, ADR 0100). */
  const others = (model: string, except: number | null) => rows.filter((r) => !r.voidedAt && r.id !== except && r.line === change.line && r.model === norm(model)).map((r) => mapLineFields(r.cells));
  /** The group a line is a part of, as a refusal: its part # and component stay while the group holds it. */
  const heldBy = (f: Required<MapLineFields>, model: string, id: number, doing: string) => {
    const g = f.partNo === null ? undefined : holderOf(f.partNo, f.component, others(model, id));
    return g ? `${f.component} #${f.partNo} is a part of group #${g.partNo}: take it out of the group before you ${doing}` : null;
  };
  /** How a line's drawings are checked: against the map's other live lines'. */
  const links = (model: string, except: number | null): LinkCheck => ({
    elsewhere: new Set(rows.filter((r) => !r.voidedAt && r.id !== except && r.model === norm(model)).flatMap((r) => mapLineFields(r.cells).libNames).map(norm)),
  });

  if (change.kind === "add") {
    const model = modelsOf(change.line, rows, inp).find((m) => norm(m.model) === norm(change.model));
    if (!model) return { error: `${change.model} is not a map of this line: pick one from the list.` };
    const { issues, component } = mapLineIssues(change.fields, partsOf(change.line, inp), taken(model.model, null), links(model.model, null));
    issues.push(...groupIssues(change.fields, component || change.fields.component, others(model.model, null)));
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
    const before = mapLineFields(row.cells);
    const { issues, component } = mapLineIssues(change.fields, partsOf(change.line, inp), taken(row.model, row.id), links(row.model, row.id));
    issues.push(...groupIssues({ ...change.fields, group: change.fields.group ?? before.group }, component || change.fields.component, others(row.model, row.id)));
    const moves = before.partNo !== change.fields.partNo || norm(before.component) !== norm(component || change.fields.component);
    const held = moves ? heldBy(before, row.model, row.id, "change its part # or component") : null;
    if (held) issues.push(held);
    if (issues.length) return refused(issues);
    const after = editedMapCells(row.cells, change.fields, component);
    if (!changedMapFields(row.cells, after).length) return { error: "Nothing was changed." };
    return { at, kind: "edit", id: row.id, before: row.cells, after, key: key(after), grid: swap(after) };
  }
  if (change.kind === "void") {
    if (row.voidedAt) return { error: "This line is voided already." };
    const held = heldBy(mapLineFields(row.cells), row.model, row.id, "void it");
    if (held) return { error: `${held}.` };
    return { at, kind: "void", id: row.id, cells: row.cells, key: key(row.cells), grid: swap(voidedCells(row.cells)) };
  }
  if (!row.voidedAt) return { error: "This line is not voided." };
  const f = mapLineFields(row.cells);
  if (f.partNo !== null && taken(row.model, row.id).get(norm(f.component))?.has(f.partNo)) return { error: `${f.component} #${f.partNo} is on this map again since: void that line first, or keep this one voided.` };
  const lost = groupIssues(f, f.component, others(row.model, row.id));
  if (lost.length) return refused(lost);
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
  const r = await saveMapChanges([change], at, by, reason);
  return "lines" in r ? { ok: true } : r;
}

// ---- Many changes at once (#1190): a whole map, or a run of fixes, through one card. Planned in order, each on the
// maps as the changes before it leave them, by the same rules as one change; reviewed by one engine run and saved by
// one write, so the inputs move once (a run of single cards moved them, and rebuilt the figures, once per line).

/** The most changes one batch takes. */
export const MAX_MAP_CHANGES = 400;

type BatchPlan = { at: number; key: string; plans: MapPlan[]; grid: (pmap: Grid) => Grid };

/** The rows as a planned change leaves them (an added line gets a stand-in id below 0: nothing else of the batch names it). */
function applied(rows: readonly StoredRow[], p: MapPlan, line: ProductLine): StoredRow[] {
  if (p.kind === "add") return [...rows, { id: -(rows.length + 1), cells: p.after, line, model: norm(p.after[PMAP_COLS.model]), origin: "app", changedAt: null, voidedAt: null, voidedBy: null, voidReason: null }];
  return rows.map((r) => r.id !== p.id ? r : p.kind === "edit" ? { ...r, cells: p.after, changedAt: new Date() } : { ...r, voidedAt: p.kind === "void" ? new Date() : null });
}

async function mapChangesPlan(changes: readonly PartsMapChange[]): Promise<BatchPlan | { error: string }> {
  if (!changes.length) return { error: "No change was given." };
  if (changes.length > MAX_MAP_CHANGES) return { error: `At most ${MAX_MAP_CHANGES} changes at once: send the rest in another batch.` };
  const [inp, { at, rows }] = await Promise.all([trackingInputs(), storedRows()]);
  if (!inp || at === null) return { error: NOT_LOADED };
  let work: StoredRow[] = rows;
  const plans: MapPlan[] = [], touched = new Set<number>();
  for (const [n, c] of changes.entries()) {
    const at1 = changes.length > 1 ? `Change ${n + 1}: ` : "";
    if ("id" in c && touched.has(c.id)) return { error: `${at1}line ${c.id} is changed twice: one change per line in a batch.` };
    const p = planOn(c, inp, at, work);
    if ("error" in p) return { error: at1 + p.error };
    if ("id" in c) touched.add(c.id);
    plans.push(p);
    work = applied(work, p, c.line);
  }
  return { at, plans, key: createHash("sha1").update(JSON.stringify(plans.map((p) => p.key))).digest("base64"), grid: (g) => plans.reduce((acc, p) => p.grid(acc), g) };
}

/** What a batch would move, before it is saved (the MOs whose figures move), and how many lines of each kind. */
export async function reviewMapChanges(changes: readonly PartsMapChange[]): Promise<{ at: number; moved: MovedMo[] } | { error: string }> {
  const plan = await mapChangesPlan(changes);
  if ("error" in plan) return plan;
  const r = await reviewInputsChange(`pmaps|${plan.at}|${plan.key}`, (inp) => ({ pmap: plan.grid(inp.pmap) }));
  if (!r) return { error: NOT_LOADED };
  return r.at === plan.at ? { at: r.at, moved: r.moved } : { error: "The parts maps or the papers changed just now: review it again." };
}

/** Saves a reviewed batch in one write: refused when the inputs moved since the review (`at`); a void needs the reason. */
export async function saveMapChanges(changes: readonly PartsMapChange[], at: number, by: { id: number | null; name: string | null }, reason: string): Promise<{ lines: number } | { stale: true } | { error: string }> {
  const why = reason.trim().slice(0, 300) || null;
  if (changes.some((c) => c.kind === "void") && !why) return { error: "Say why the line is voided." };
  const plan = await mapChangesPlan(changes);
  if ("error" in plan) return plan;
  if (plan.at !== at) return { stale: true };
  const adds = plan.plans.filter((p) => p.kind === "add").length;
  const stale = await trackingWrite(async (tx, { prev, now }) => {
    if (prev !== at) return true;
    // every origin: a new row's rowNo comes after every stored one
    const last = await tx.trackRow.aggregate({ where: { tab: "pmap" }, _max: { rowNo: true } });
    let rowNo = Math.max(APP_ROW0, (last._max.rowNo ?? 0) + 1);
    for (const p of plan.plans) {
      const cells = "cells" in p ? p.cells : p.after;
      const entry = { entity: "TrackRow" as const, subject: rowSubject("pmap", cells), reason: why, line: auditLineOf("pmap", cells) };
      if (p.kind === "add") {
        const made = await tx.trackRow.create({ data: { tab: "pmap", rowNo: rowNo++, cells, origin: "app", recordedBy: by.name, recordedAt: now, fromFile: TYPED_FROM }, select: { id: true } });
        await audited(tx, { ...entry, id: made.id, action: "insert", after: { cells, file: TYPED_FROM } }, by);
      } else if (p.kind === "edit") {
        await tx.trackRow.update({ where: { id: p.id }, data: { cells, changedAt: now } });
        await audited(tx, { ...entry, id: p.id, action: "update", changed: changedMapFields(p.before, cells), before: { cells: p.before }, after: { cells } }, by);
      } else {
        const voiding = p.kind === "void";
        await tx.trackRow.update({ where: { id: p.id }, data: voiding ? { voidedAt: now, voidedBy: by.name, voidReason: why } : { voidedAt: null, voidedBy: null, voidReason: null } });
        await audited(tx, { ...entry, id: p.id, action: "update", changed: [voiding ? "voided" : "restored"], before: { cells, voided: !voiding }, after: { cells, voided: voiding } }, by);
      }
    }
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, ...(adds ? { rows: { increment: adds } } : {}) } });
    return false;
  });
  if (stale) return { stale: true };
  inputsChanged();
  return { lines: plan.plans.length };
}

/** A line's maps as the BoM parts check reads them (#529): each map's live lines in the engine's order, by its model
 *  (lower case), and the line's parts list. Null while the inputs are not loaded. */
export async function liveMapsOf(line: ProductLine): Promise<{ maps: Map<string, CheckLine[]>; parts: string[] } | null> {
  const [inp, { at, rows }] = await Promise.all([trackingInputs(), readRows()]);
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

/** The live lines of the maps that answer a BoM's papers (#536, the BoM map): the BoM's own map and (LV, MB) its
 *  orders' FG maps (`fgs`, #731) and its line's generic ones, and the model a new line goes on (the BoM's own map; on a box line the FG map that has
 *  lines, else the generic map that has lines, else the line's first). Null while the inputs are not loaded. */
export async function mapLinesOfBom(line: ProductLine, bom: string, fgs: readonly string[] = []): Promise<{ lines: MapLine[]; model: string | null } | null> {
  const { at, rows } = await storedRows();
  if (at === null) return null;
  const models = new Set([norm(bom), ...(line === "TR" ? [] : [...fgs, ...PMAP_LINES[line]].map(norm))].filter(Boolean));
  const stored = rows.filter((r) => r.line === line && models.has(r.model) && !r.voidedAt);
  const mine = stored.map(rowView);
  const shownModel = new Map(stored.map((r) => [r.id, String(r.cells[PMAP_COLS.model] ?? "").trim()]));
  const own = stored.some((r) => r.model === norm(bom));
  const generic = line === "TR" ? null : [...fgs, ...PMAP_LINES[line]].find((m) => stored.some((r) => r.model === norm(m))) ?? PMAP_LINES[line][0];
  return {
    lines: mine.map((r) => ({ id: r.id, model: shownModel.get(r.id) ?? "", component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, bent: r.bent, drawings: r.libNames, ...(r.group.length ? { group: r.group } : {}) })),
    model: line === "TR" || own ? bom.trim() || null : generic,
  };
}
