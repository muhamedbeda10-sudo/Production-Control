// The Parts Map's writer (#268, FLOW-2): the engine input `pmap` had no writer since the sheet was retired, so a BoM
// with no map lines never made units from its "Parts #" papers (ADR 0015), silently. A map is seeded here from the
// planner's cutting library (its cut parts of the BoM, `tx_cut_parts.csv`), each part put on the Form TX line its
// name has on the other BoMs' maps (as the sheet's D157 audit did), reviewed on Plan orders, then saved as `pmap`
// rows (lib/server/partsMap.ts). Pure: no database, no planner call. The rule (ADR 0015) is the engine's and does not
// change: only its input grows.
import type { Cell, Grid } from "./engine";
import type { BoxLine, ProductLine } from "@/lib/domain/lines";
import { PMAP_COLS as P } from "./engine/inputs/tables";
import { PLAN } from "./engine/layout";
import { round3 } from "@/lib/domain/material";
import { partNos } from "@/lib/domain/rules/partNumbers";

/** One cut part of the planner's cutting library (planner/10_TX_Library/tx_cut_parts.csv, its API's table "parts"). */
export interface LibraryPart {
  model_id: string;
  assembly: string;
  part_name: string;
  qty_per_unit: string | number;
  in_cut_set: string;
  confidence?: string;
  /** The drawing's size as the library writes it ("3thx690x64"), its thickness (mm) and its material (#391). */
  size_text?: string;
  thk_mm?: string | number;
  material?: string;
  /** The row's key and the machine that cuts it ("Bodor laser …" for a laser part; #529). */
  part_id?: string;
  machine?: string;
}

const WIDTH = 12; // the Part group column (P.group) is written only on a row that has one

/** A model's, line's or component's key: trimmed, spaces collapsed, lower case (how the maps are matched). */
export const norm = (v: Cell | undefined) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const yes = (v: Cell | undefined) => norm(v) === "yes";

/** The models (BoMs, FGs or a line's generic rows: USS, MB) the Parts Map has lines for, lower case. */
export function mappedModels(pmap: Grid): Set<string> {
  const out = new Set<string>();
  for (const r of pmap) if (norm(r[P.model]) && norm(r[P.component])) out.add(norm(r[P.model]));
  return out;
}

/** Whether the engine finds a map for an order's papers: the BoM's lines, the FG's, or its line's generic ones (the
 *  engine's own look-up order, lib/tracking/engine/logRecords.ts). */
export function hasPartsMap(models: ReadonlySet<string>, order: { bom?: Cell; fg?: Cell; line?: Cell }): boolean {
  return [order.bom, order.fg, order.line].some((k) => !!norm(k) && models.has(norm(k)));
}

/** The BoM of each order of the transformer plan (its rows after the header; a row with no MO is no order). */
export function planBoms(planTx: Grid): string[] {
  const T = PLAN.TX;
  return planTx.slice(3).filter((r) => String(r[T.mo] ?? "").trim()).map((r) => String(r[T.bom] ?? "").trim());
}

/** The FG of each order of a box line's plan (MB, LV: its rows with an MO, up to the total row) and the map line its
 *  papers read (MB; an LV order's own USS / PSS). A box BoM's own map is named by its FG, the engine's second look-up
 *  (`hasPartsMap`; a box order carries no BoM): one map per meter box design (#731). */
export function planFgs(plan: Grid, tab: BoxLine): { fg: string; line: string }[] {
  const C = PLAN[tab], out: { fg: string; line: string }[] = [];
  for (const r of plan.slice(3)) {
    if (String(r[0] ?? "").trim() === "TOT") break;
    const fg = String(r[C.fg] ?? "").trim();
    if (fg && String(r[C.mo] ?? "").trim()) out.push({ fg, line: tab === "LV" ? String(r[C.line as number] ?? "").trim() : tab });
  }
  return out;
}

/** The BoMs that have no map lines at all, each once, in the order given (original spelling). */
export function bomsWithoutMap(pmap: Grid, boms: readonly Cell[]): string[] {
  const models = mappedModels(pmap), seen = new Set<string>(), out: string[] = [];
  for (const b of boms) {
    const k = norm(b);
    if (!k || seen.has(k) || models.has(k)) continue;
    seen.add(k);
    out.push(String(b).trim());
  }
  return out;
}

/** The library's assembly → the plan's component (the first two letters of the assembly: "CF Core Frame" …). */
const ASSEMBLY: Record<string, string> = { CF: "Core", TC: "Top Cover", TN: "Tank", CB: "Cable Box", MB: "Mono Box", AR: "Arrester Bracket" };
/** The plan component a library assembly belongs to ("CB Cable Box" -> "Cable Box"); "" when it names none. */
export const componentOfAssembly = (assembly: string): string => ASSEMBLY[String(assembly ?? "").trim().slice(0, 2).toUpperCase()] ?? "";
/** The components in the plan's order (lib/tracking/planMarks.ts), for the rows' order. */
const COMPONENT_ORDER = ["Core", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket"];

/** A map line seeded for review. */
export interface SeededLine { component: string; partNo: number; name: string; pcs: number; key: boolean; bent: boolean; confidence: string; libNames: string[] }
/** What the library gives for a BoM: the lines to write, and the library's cut parts no line took. */
export interface PartsMapSeed { bom: string; line: string; lines: SeededLine[]; rows: Cell[][]; unplaced: { name: string; assembly: string; qty: number }[]; libraryParts: number }

/** The words the sheet's source column carries on a seeded line. */
export const SEED_SOURCE = "Cutting library (planner) by BoM, cut parts put on the transformers' parts form line their name has on the other BoMs (#268)";

type Vote = { lines: Map<string, number>; total: number };
type LineFacts = { name: Map<string, number>; bent: [number, number]; key: [number, number] };
const keyOf = (component: string, partNo: number) => `${component}|${partNo}`;
const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];

/**
 * The map of `bom` seeded from its cut parts in the library: each part (in the cut set) goes on the line (component +
 * part #) the other BoMs' maps of the same line put its name on (column "BOM parts", names split by " / "), the most
 * of them when they differ, among the lines of its own component when the library names the component; a line's
 * pieces per unit = the sum of its parts' quantities per unit, its name / Bent / Key those most of the other BoMs give
 * that line. A part no map names is listed, not placed. The BoM's own lines, if any, are not read.
 */
export function seedPartsMap(bom: string, library: readonly LibraryPart[], pmap: Grid, line = "TX"): PartsMapSeed {
  const self = norm(bom), ln = norm(line);
  const votes = new Map<string, Vote>(), facts = new Map<string, LineFacts>();
  for (const r of pmap) {
    if (norm(r[P.line]) !== ln || norm(r[P.model]) === self || !norm(r[P.component]) || typeof r[P.partNo] !== "number") continue;
    const k = keyOf(String(r[P.component]).trim(), r[P.partNo] as number);
    const f = facts.get(k) ?? { name: new Map(), bent: [0, 0], key: [0, 0] };
    const nm = String(r[P.name] ?? "").trim();
    if (nm) f.name.set(nm, (f.name.get(nm) ?? 0) + 1);
    f.bent[yes(r[P.bent]) ? 0 : 1]++;
    f.key[yes(r[P.key]) ? 0 : 1]++;
    facts.set(k, f);
    for (const n of String(r[P.libNames] ?? "").split(" / ")) {
      if (!norm(n)) continue;
      const v = votes.get(norm(n)) ?? { lines: new Map(), total: 0 };
      v.lines.set(k, (v.lines.get(k) ?? 0) + 1);
      v.total++;
      votes.set(norm(n), v);
    }
  }
  const groups = new Map<string, { pcs: number; names: Map<string, string>; share: number; libHigh: boolean }>();
  const unplaced: PartsMapSeed["unplaced"] = [];
  let libraryParts = 0;
  for (const p of library) {
    if (norm(p.model_id) !== self || !norm(p.in_cut_set).startsWith("yes")) continue;
    libraryParts++;
    const qty = Number(p.qty_per_unit) || 0;
    const v = votes.get(norm(p.part_name));
    const comp = componentOfAssembly(p.assembly);
    const own = v && comp ? new Map([...v.lines].filter(([k]) => k.startsWith(comp + "|"))) : null;
    const pick = own?.size ? own : v?.lines;
    if (!pick?.size) { unplaced.push({ name: String(p.part_name ?? "").trim(), assembly: String(p.assembly ?? "").trim(), qty }); continue; }
    const [k, n] = top(pick);
    const share = n / [...pick.values()].reduce((a, b) => a + b, 0);
    const g = groups.get(k) ?? { pcs: 0, names: new Map(), share: 1, libHigh: true };
    g.pcs += qty;
    if (!g.names.has(norm(p.part_name))) g.names.set(norm(p.part_name), String(p.part_name).trim());
    g.share = Math.min(g.share, share);
    g.libHigh &&= norm(p.confidence).startsWith("high");
    groups.set(k, g);
  }
  const lines: SeededLine[] = [...groups.entries()].map(([k, g]) => {
    const [component, no] = [k.slice(0, k.lastIndexOf("|")), Number(k.slice(k.lastIndexOf("|") + 1))];
    const f = facts.get(k)!;
    return {
      component, partNo: no, name: top(f.name)?.[0] ?? "", pcs: round3(g.pcs),
      key: f.key[0] > f.key[1], bent: f.bent[0] > f.bent[1],
      confidence: g.share < 2 / 3 ? "Low" : g.share === 1 && g.libHigh ? "High" : "Medium",
      libNames: [...g.names.values()],
    };
  }).sort(byMapOrder);
  return { bom: String(bom).trim(), line, lines, rows: lines.map((l) => mapRow(String(bom).trim(), line, l)), unplaced, libraryParts };
}

const order = (c: string) => { const i = COMPONENT_ORDER.indexOf(c); return i < 0 ? COMPONENT_ORDER.length : i; };

/** A seeded line as a `pmap` row, in the sheet's Parts Map columns. */
export function mapRow(bom: string, line: string, l: SeededLine): Cell[] {
  const r: Cell[] = Array(WIDTH).fill("");
  r[P.line] = line; r[P.model] = bom; r[P.component] = l.component; r[P.partNo] = l.partNo; r[P.name] = l.name; r[P.pcs] = l.pcs;
  r[P.libNames] = uniqueNames(l.libNames).join(LIB_SEP); r[P.confidence] = l.confidence; r[P.source] = SEED_SOURCE;
  r[P.bent] = l.bent ? "Yes" : "No"; r[P.bentWhy] = "as on the other BoMs"; r[P.key] = l.key ? "Yes" : "No";
  return r;
}

/** The seed's rows as one text: a save is refused when the library or the other maps moved since the review. */
export const seedSignature = (s: Pick<PartsMapSeed, "rows">): string => JSON.stringify(s.rows);

// ---- A map's lines by hand (#386): shown, edited, added, voided / put back on Admin › Planning library › Parts maps ----

/** The Parts Map's `line` column of each product line (a row's product line is `screenLineOf` its line column): the
 *  transformers' BoM maps (TX), the LV panels' generic maps (USS, PSS: their papers number parts by the form legend,
 *  the engine's last look-up) and the meter boxes' (MB). */
export const PMAP_LINES: Record<ProductLine, readonly string[]> = { TR: ["TX"], LV: ["USS", "PSS"], MB: ["MB"] };

/** What a person types on a map line. `libNames`: the cutting library's cut parts the line is (#391: the one parts list,
 *  a part # linked to its drawings; a transformer BoM's only), as the library names them. */
export interface MapLineFields { component: string; partNo: number | null; name: string; pcs: number | null; key: boolean; bent: boolean; libNames?: string[];
  /** A Part group's single parts (ADR 0100, #772): the part #s of the map's lines the line's old papers count on; empty =
   *  a part of its own. Left out: the row's group is kept. */
  group?: number[] }

/** The separator of a row's library names (how the seed and the sheet write them): a name cannot hold it. */
const LIB_SEP = " / ";
/** Library names, each once whatever its case, in their first spelling. */
const uniqueNames = (names: readonly string[]): string[] => {
  const seen = new Set<string>();
  return names.map((n) => n.trim().replace(/\s+/g, " ")).filter((n) => n && !seen.has(norm(n)) && !!seen.add(norm(n)));
};
/** A map row's library names: the column split on " / ". */
const libNamesOf = (v: Cell | undefined): string[] => uniqueNames(String(v ?? "").split(LIB_SEP));

/** A stored map row's typed fields. */
export function mapLineFields(cells: readonly Cell[]): Required<MapLineFields> {
  const num = (v: Cell | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { component: String(cells[P.component] ?? "").trim(), partNo: num(cells[P.partNo]), name: String(cells[P.name] ?? "").trim(), pcs: num(cells[P.pcs]), key: yes(cells[P.key]), bent: yes(cells[P.bent]), libNames: libNamesOf(cells[P.libNames]), group: groupOf(cells[P.group]) };
}

/** A row's Part group (ADR 0100): its parts' numbers, each once ("14, 15"); none = a part of its own. */
const groupOf = (v: Cell | undefined): number[] => [...new Set(partNos(String(v ?? "")) ?? [])];

/** Why a line's Part group cannot be saved (ADR 0100, #772), with `others` = the map's other live lines: its parts are
 *  lines of its own component, none of them a group, never the line itself; and a group is no part of another group. */
export function groupIssues(f: MapLineFields, component: string, others: readonly Required<MapLineFields>[]): string[] {
  const g = f.group ?? [], same = others.filter((o) => norm(o.component) === norm(component));
  if (!g.length) return [];
  const issues: string[] = [];
  if (g.some((n) => !Number.isInteger(n) || n < 1 || n > MAX_PART_NO)) issues.push(`a group's parts are part #s from 1 to ${MAX_PART_NO}`);
  if (f.partNo !== null && g.includes(f.partNo)) issues.push("a group cannot hold its own part #");
  if (f.libNames?.length) issues.push("a group has no drawings of its own (its parts have them): clear its drawings");
  const missing = g.filter((n) => n !== f.partNo && !same.some((o) => o.partNo === n));
  if (missing.length) issues.push(`#${missing.join(", #")} ${missing.length === 1 ? "is" : "are"} not a line of ${component} on this map`);
  const nested = g.filter((n) => same.some((o) => o.partNo === n && o.group.length));
  if (nested.length) issues.push(`#${nested.join(", #")} ${nested.length === 1 ? "is a group" : "are groups"} itself: a group holds single parts`);
  const holder = f.partNo === null ? undefined : holderOf(f.partNo, component, others);
  if (holder) issues.push(`#${f.partNo} is a part of group #${holder.partNo}: it cannot be a group too`);
  return issues;
}

/** The live Part group that holds part # `no` of `component` among `lines`, if one does. */
export const holderOf = (no: number, component: string, lines: readonly Required<MapLineFields>[]) =>
  lines.find((o) => norm(o.component) === norm(component) && o.group.includes(no));

/** One change to a map, one line at a time: never a delete (ADR 0007). */
export type PartsMapChange =
  | { kind: "edit"; line: ProductLine; id: number; fields: MapLineFields }
  | { kind: "add"; line: ProductLine; model: string; fields: MapLineFields }
  | { kind: "void"; line: ProductLine; id: number }
  | { kind: "restore"; line: ProductLine; id: number };

/** The words the source column carries on a line typed in the app. */
export const TYPED_SOURCE = "Typed in the app (Plan orders: Parts maps, #386)";

const MAX_PART_NO = 999, MAX_PCS = 9999;
/** The confidence of a line a person typed or edited. */
const TYPED = "Typed";

/** How a map line's library names are checked (#391): `library` = the BoM's cut parts (null: the change names none,
 *  so nothing is checked against it); `elsewhere` = the names the map's other live lines link; `kept` = the
 *  names the line had before an edit (lower case). */
export interface LinkCheck { library: readonly LibraryPart[] | null; elsewhere: ReadonlySet<string>; kept?: ReadonlySet<string> }

/**
 * Why a map line cannot be saved (none: it can), with the component in its parts-list spelling. `parts` = the line's
 * parts list (the line's components, Planning library: the papers' part column the engine keys the map by); `taken` =
 * the part numbers of the map's other live lines, by component, lower case (the engine keeps one line per model +
 * component + part #: a second would silently replace the first).
 */
export function mapLineIssues(f: MapLineFields, parts: readonly string[], taken: ReadonlyMap<string, ReadonlySet<number>>, links: LinkCheck | null = null): { issues: string[]; component: string } {
  const issues: string[] = [];
  const component = parts.find((p) => norm(p) === norm(f.component)) ?? "";
  if (!norm(f.component)) issues.push("pick a component");
  else if (!component) issues.push(`${f.component} is not a part of this line's parts list`);
  if (f.partNo === null || !Number.isInteger(f.partNo) || f.partNo < 1 || f.partNo > MAX_PART_NO) issues.push(`the part # is a whole number from 1 to ${MAX_PART_NO}`);
  else if (component && taken.get(norm(component))?.has(f.partNo)) issues.push(`${component} #${f.partNo} is on this map already`);
  if (!f.name.trim()) issues.push("type the part's name");
  if (f.pcs === null || !Number.isFinite(f.pcs) || f.pcs <= 0 || f.pcs > MAX_PCS) issues.push(`the pieces per unit are a number above 0, at most ${MAX_PCS}`);
  const names = f.libNames ?? [];
  if (names.some((n) => n.includes(LIB_SEP))) issues.push(`a drawing's name cannot hold "${LIB_SEP.trim()}"`);
  if (!links) return { issues, component };
  // one drawing, one line: a drawing on two lines would be counted, and nested, twice (old names too)
  const twice = names.filter((n) => links.elsewhere.has(norm(n)));
  if (twice.length) issues.push(`${twice.join(", ")} ${twice.length === 1 ? "is" : "are"} on another line of this map already`);
  if (links.library) { // a new link names one of the BoM's cut parts in the library (a name the line had may stay)
    const known = new Set(links.library.map((p) => norm(p.part_name)));
    const wrong = names.filter((n) => !known.has(norm(n)) && !links.kept?.has(norm(n)));
    if (wrong.length) issues.push(`${wrong.join(", ")} ${wrong.length === 1 ? "is not a cut part" : "are not cut parts"} of this BOM in the cutting library`);
  }
  return { issues, component };
}

/** Puts a line's part # among its component's taken ones (`mapLineIssues`' `taken`: one line per model + component +
 *  part #). */
export function takePartNo(taken: Map<string, Set<number>>, f: Pick<MapLineFields, "component" | "partNo">): void {
  if (f.partNo !== null) taken.set(norm(f.component), (taken.get(norm(f.component)) ?? new Set()).add(f.partNo));
}

/** A stored row with the typed fields in place: its confidence becomes "Typed" (a person said so), its reason for Bent
 *  goes when Bent flips, its library names are the fields' (#391), its source is kept (Change history keeps the row
 *  before). */
export function editedMapCells(cells: readonly Cell[], f: MapLineFields, component: string): Cell[] {
  const r: Cell[] = Array.from({ length: Math.max(WIDTH, cells.length) }, (_, i) => cells[i] ?? "");
  r[P.component] = component; r[P.partNo] = f.partNo ?? ""; r[P.name] = f.name.trim().replace(/\s+/g, " "); r[P.pcs] = f.pcs ?? "";
  if (yes(cells[P.bent]) !== f.bent) r[P.bentWhy] = "";
  r[P.key] = f.key ? "Yes" : "No"; r[P.bent] = f.bent ? "Yes" : "No"; r[P.confidence] = TYPED;
  if (f.libNames) r[P.libNames] = uniqueNames(f.libNames).join(LIB_SEP); // left out: the row's links are kept
  if (f.group && (f.group.length || r.length > P.group)) r[P.group] = [...new Set(f.group)].join(", "); // left out: the row's group is kept
  return r;
}

/** A new row typed in the app, in the sheet's Parts Map columns. */
export function typedMapCells(line: string, model: string, f: MapLineFields, component: string): Cell[] {
  const r: Cell[] = Array(WIDTH).fill("");
  r[P.line] = line; r[P.model] = model.trim(); r[P.source] = TYPED_SOURCE;
  return editedMapCells(r, f, component);
}

/** The typed fields that differ between two rows (Change history's changed fields). */
export function changedMapFields(before: readonly Cell[], after: readonly Cell[]): string[] {
  const a = mapLineFields(before), b = mapLineFields(after);
  const same = (k: keyof MapLineFields) => k === "libNames"
    ? JSON.stringify(a.libNames.map(norm).sort()) === JSON.stringify(b.libNames.map(norm).sort())
    : k === "group" ? JSON.stringify([...a.group].sort()) === JSON.stringify([...b.group].sort())
    : String(a[k]).trim() === String(b[k]).trim();
  return (Object.keys(a) as (keyof MapLineFields)[]).filter((k) => !same(k));
}

// ---- One parts list (#391): a TR map line linked to its cut parts in the cutting library ----

/** A library cut part as the Parts maps window shows it beside a line. */
export interface LinkedPart { name: string; assembly: string; size: string; thk: number | null; material: string; qty: number }
/** A map line's link: its library parts found, the names the library does not have (for this BoM), and the pieces per
 *  unit they add up to (null when none is found): of the line's own component's parts when a name is cut in several
 *  assemblies ("Lifting lug" on the Top Cover and the Cable Box: the line counts its own, #529). */
export interface LineLink { parts: LinkedPart[]; unknown: string[]; libPcs: number | null }

/** The BoM's cut parts in the library (the cut set). A name may be several cut parts (two sizes of one part): a link by
 *  that name takes them all, as the seed does. */
export function libraryOfModel(library: readonly LibraryPart[], model: string): LibraryPart[] {
  const m = norm(model);
  return library.filter((p) => norm(p.model_id) === m && norm(p.in_cut_set).startsWith("yes"));
}

/** A library cut part as the window shows it. */
export const linkedPart = (p: LibraryPart): LinkedPart => {
  const t = Number(p.thk_mm);
  return { name: String(p.part_name ?? "").trim(), assembly: String(p.assembly ?? "").trim(), size: String(p.size_text ?? "").trim(), thk: Number.isFinite(t) && t > 0 ? t : null, material: String(p.material ?? "").trim(), qty: Number(p.qty_per_unit) || 0 };
};

/**
 * Each live line's link to the BoM's library parts (`lib`: libraryOfModel), and the library parts no live line takes
 * (a gap of the one list: a drawing the papers never count). A line whose component cuts one of its names takes that
 * name's parts of its component and of none, leaving another component's to that component's line (#529: the Top
 * Cover's lug line does not count the Cable Box's lug); else all of them. Voided lines take no part.
 */
export function libraryLinks<R extends { id: number; libNames: readonly string[]; voided: unknown; component?: string }>(rows: readonly R[], lib: readonly LibraryPart[]): { links: Map<number, LineLink>; untaken: LinkedPart[] } {
  const byName = new Map<string, LibraryPart[]>();
  for (const p of lib) byName.set(norm(p.part_name), [...(byName.get(norm(p.part_name)) ?? []), p]);
  const taken = new Set<LibraryPart>(), links = new Map<number, LineLink>();
  for (const r of rows) {
    const found: LibraryPart[] = [], unknown: string[] = [];
    for (const n of uniqueNames(r.libNames)) { const ps = byName.get(norm(n)); if (ps) found.push(...ps); else unknown.push(n); }
    // another component's parts of a name are that component's line's (a part of no known component stays with this one)
    const mine = (p: LibraryPart) => !componentOfAssembly(p.assembly) || norm(componentOfAssembly(p.assembly)) === norm(r.component);
    const counted = r.component && found.some((p) => componentOfAssembly(p.assembly) && mine(p)) ? found.filter(mine) : found;
    if (!r.voided) for (const p of counted) taken.add(p);
    links.set(r.id, { parts: found.map(linkedPart), unknown, libPcs: counted.length ? round3(counted.reduce((t, p) => t + linkedPart(p).qty, 0)) : null });
  }
  return { links, untaken: lib.filter((p) => !taken.has(p)).map(linkedPart) };
}

/** A library name to tick on a line: a name may be several cut parts (two sizes), one tick links them all;
 *  `components` = the map components its assemblies are (lower case: the edited line's own are listed first). */
export interface LibraryChoice { name: string; qty: number; words: string[]; components: string[] }
/** A library part's drawing in a few words: its size and material. */
export const partWords = (p: LinkedPart): string => [p.size, p.material].filter(Boolean).join(" · ");
/** The BoM's cut parts to pick a line's drawings from, by name. */
export function libraryChoices(parts: readonly LinkedPart[]): LibraryChoice[] {
  const byName = new Map<string, LibraryChoice>();
  for (const p of parts) {
    const g = byName.get(norm(p.name)) ?? { name: p.name, qty: 0, words: [], components: [] };
    const c = norm(componentOfAssembly(p.assembly));
    g.qty = round3(g.qty + p.qty); if (partWords(p)) g.words.push(partWords(p)); if (c && !g.components.includes(c)) g.components.push(c);
    byName.set(norm(p.name), g);
  }
  return [...byName.values()];
}

/** A map row's name in Change history: "Parts map 10004E13M14 · Cable Box #7". */
export function mapRowSubject(cells: readonly Cell[]): string {
  const f = mapLineFields(cells), model = String(cells[P.model] ?? "").trim();
  return `Parts map ${model}${f.component ? ` · ${f.component} #${f.partNo ?? "?"}` : ""}`;
}

/** The components in the plan form's order, then the rest by name; within one, by part #. */
export function byMapOrder<T extends { component: string; partNo: number | null }>(a: T, b: T): number {
  return order(a.component) - order(b.component) || a.component.localeCompare(b.component) || (a.partNo ?? 0) - (b.partNo ?? 0);
}
