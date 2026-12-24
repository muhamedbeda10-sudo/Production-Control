// The Parts Map's pure rules (#268, #386): which models have maps, a line's typed fields and why a line cannot be
// saved, a Part group's checks (ADR 0100). Maps are typed line by line (or pasted whole); the cutting library they
// were once seeded from left the app (#848). The rule (ADR 0015) is the engine's and does not change.
import type { Cell, Grid } from "./engine";
import type { BoxLine, ProductLine } from "@/lib/domain/lines";
import { PMAP_COLS as P } from "./engine/inputs/tables";
import { BOX_DESIGN, PLAN } from "./engine/layout";
import { partNos } from "@/lib/domain/rules/partNumbers";
import { LV_PANELS } from "@/lib/domain/rules/routing";

const WIDTH = 12; // the Part group column (P.group) is written only on a row that has one

/** A model's, line's or component's key: trimmed, spaces collapsed, lower case (how the maps are matched). */
export const norm = (v: Cell | undefined) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const yes = (v: Cell | undefined) => norm(v) === "yes";

/** Each Parts # of a paper row named off the parts map, as the engine's Machine Logs write them ("3 Top plate · 5 Side
 *  wall"; Beda 16-12, #931): the row's own BoM's (else FG's) map first, else any map of its component; a number on no map
 *  stays a number. Words only: no figure reads it. */
/** A map name that holds a part's code at each step ("402-07-MB-00072 (blank) / 401-01-MB-00009 (pressed)"): the one
 *  of the row's stage (cutting = the blank, any later stage = the pressed part), so a cutting row never reads as pressed
 *  too (Beda 16-12). A name without those marks reads whole. Display only. */
export function nameAtStage(name: string, stage: string): string {
  const steps = name.split(" / ").map((s) => /^(.*?)\s*\((blank|pressed)\)$/i.exec(s.trim()));
  if (steps.length < 2 || steps.some((m) => !m)) return name;
  const want = norm(stage) === "cutting" ? "blank" : "pressed";
  const code = steps.find((m) => m![2].toLowerCase() === want)?.[1];
  if (!code) return name;
  // the part's own words before its first code ("DM box · ") stay in front of either code
  const cut = steps[0]![1].lastIndexOf(" · "), head = cut >= 0 ? steps[0]![1].slice(0, cut + 3) : "";
  return code.startsWith(head) ? code : head + code;
}

export function partsNamesOf(pmap: Grid): (r: { bom: string; fg: string; part: string; partsNo: string; stage?: string }) => string {
  const own = new Map<string, string>(), any = new Map<string, string>();
  for (const r of pmap) {
    const name = String(r[P.name] ?? "").trim(), n = Number(r[P.partNo]);
    if (!name || !Number.isInteger(n)) continue;
    own.set(`${norm(r[P.model])}|${norm(r[P.component])}|${n}`, name);
    if (!any.has(`${norm(r[P.component])}|${n}`)) any.set(`${norm(r[P.component])}|${n}`, name);
  }
  return (r) => {
    const nos = r.partsNo ? partNos(r.partsNo) : null;
    if (!nos?.length) return "";
    const c = norm(r.part), models = [r.bom, r.fg].filter(Boolean).map(norm);
    return nos.map((n) => {
      const name = models.map((m) => own.get(`${m}|${c}|${n}`)).find(Boolean) ?? any.get(`${c}|${n}`);
      return name ? `${n} ${r.stage ? nameAtStage(name, r.stage) : name}` : String(n);
    }).join(" · ");
  };
}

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
 *  papers read (MB; an LV order's own USS / PSS). A box BoM's own map is named by its FG, the engine's look-up after
 *  the order's design (`hasPartsMap`, `planDesigns`): one map per meter box design (#731). */
export function planFgs(plan: Grid, tab: BoxLine): { fg: string; line: string }[] {
  const C = PLAN[tab], out: { fg: string; line: string }[] = [];
  for (const r of plan.slice(3)) {
    if (String(r[0] ?? "").trim() === "TOT") break;
    const fg = String(r[C.fg] ?? "").trim();
    if (fg && String(r[C.mo] ?? "").trim()) out.push({ fg, line: tab === "LV" ? String(r[C.line as number] ?? "").trim() : tab });
  }
  return out;
}

/** The designs of a box line's plan that name a map of their own (#1165): where one FG's orders carry two or more
 *  designs (two Triple MB types under one prototype FG), each design is a map, the engine's first look-up for its
 *  orders (an order's design before its FG). Each design once, with the map line its papers read. */
export function planDesigns(plan: Grid, tab: BoxLine): { design: string; line: string }[] {
  const C = PLAN[tab], byFg = new Map<string, Map<string, string>>(), lineOf = new Map<string, string>();
  for (const r of plan.slice(3)) {
    if (String(r[0] ?? "").trim() === "TOT") break;
    const fg = String(r[C.fg] ?? "").trim(), d = String(r[BOX_DESIGN] ?? "").trim();
    if (!fg || !d || !String(r[C.mo] ?? "").trim()) continue;
    const m = byFg.get(norm(fg)) ?? new Map<string, string>();
    m.set(norm(d), d); byFg.set(norm(fg), m);
    lineOf.set(norm(d), tab === "LV" ? String(r[C.line as number] ?? "").trim() : tab);
  }
  return [...byFg.values()].filter((m) => m.size > 1).flatMap((m) => [...m.values()].map((design) => ({ design, line: lineOf.get(norm(design)) ?? tab })));
}

/** Whose papers are asked about: a BoM (a box order's design) or an FG (empty: only the order is known), and when known the order and the paper's FG. */
export interface MapAsk { model: string; mo?: string; fg?: string }
/** The names a parts map may stand under for an order's papers, in the engine's own look-up order
 *  (`mapKeyFor`, lib/tracking/engine/stages.ts): the BoM or the order's design, its FG, then its line's generic map. An
 *  FG asked with no order, whose orders carry several designs, reads none of theirs (a paper that names no order does not). */
export function mapNamesFor(line: ProductLine, plan: Grid, ask: MapAsk): string[] {
  const names = (all: readonly string[]) => [...new Map(all.map((n) => [norm(n), n.trim()] as const).filter(([k]) => k)).values()];
  if (line === "TR") {
    // a paper that names its order and no BoM: the order's own BoM
    const T = PLAN.TX, noBom = !ask.model || norm(ask.model) === norm(ask.fg ?? ""), own = !noBom || !ask.mo ? undefined : plan.slice(3).find((r) => norm(r[T.mo]) === norm(ask.mo as string));
    return names([ask.model, own ? String(own[T.bom] ?? "") : "", ask.fg ?? "", own ? String(own[T.fg] ?? "") : ""]);
  }
  const C = PLAN[line], orders: { design: string; fg: string; line: string }[] = [];
  for (const r of plan.slice(3)) {
    if (String(r[0] ?? "").trim() === "TOT") break;
    const mo = norm(r[C.mo]), o = { design: String(r[BOX_DESIGN] ?? "").trim(), fg: String(r[C.fg] ?? "").trim(), line: line === "LV" ? String(r[C.line as number] ?? "").trim() : line };
    if (mo && (ask.mo ? mo === norm(ask.mo) : [o.design, o.fg].some((x) => norm(x) === norm(ask.model)))) orders.push(o);
  }
  const same = (a: string, b: string) => norm(a) === norm(b), found = names(orders.map((o) => o.design)), ofFg = same(ask.fg ?? "", ask.model) || orders.some((o) => same(o.fg, ask.model) && !same(o.design, ask.model));
  // a paper (its FG is named) reads its order's design only when it names the order and no BoM of its own
  const designs = ask.fg ? (ask.mo && ofFg ? found : []) : ask.mo || found.length === 1 ? found : [];
  return names([...(ofFg ? [...designs, ask.model] : [ask.model, ...designs]), ask.fg ?? "", ...orders.map((o) => o.fg), ...(orders.length ? orders.map((o) => o.line) : line === "MB" ? PMAP_LINES.MB : [])]);
}

/** The components in the plan's order (lib/tracking/planMarks.ts), for the rows' order. */
const COMPONENT_ORDER = ["Core", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket"];
const order = (c: string) => { const i = COMPONENT_ORDER.indexOf(c); return i < 0 ? COMPONENT_ORDER.length : i; };

// ---- A map's lines by hand (#386): shown, edited, added, voided / put back on Setup › Parts maps ----

/** The Parts Map's `line` column of each product line (a row's product line is `screenLineOf` its line column): the
 *  transformers' BoM maps (TX), the LV panels' generic maps (USS, PSS: their papers number parts by the form legend,
 *  the engine's last look-up) and the meter boxes' (MB). */
export const PMAP_LINES: Record<ProductLine, readonly string[]> = { TR: ["TX"], LV: LV_PANELS, MB: ["MB"] };

/** What a person types on a map line. `libNames`: the drawings (parts) the line is, by name (#391; the column "BOM
 *  parts"): kept as typed, one drawing on one line of a map. */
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

/** How a map line's drawing names are checked: `elsewhere` = the names the map's other live lines carry (lower
 *  case). */
export interface LinkCheck { elsewhere: ReadonlySet<string> }

/**
 * Why a map line cannot be saved (none: it can), with the component in its parts-list spelling. `parts` = the line's
 * parts list (the line's components, Configuration: the papers' part column the engine keys the map by); `taken` =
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
  return { issues, component };
}

/** Puts a line's part # among its component's taken ones (`mapLineIssues`' `taken`: one line per model + component +
 *  part #). */
export function takePartNo(taken: Map<string, Set<number>>, f: Pick<MapLineFields, "component" | "partNo">): void {
  if (f.partNo !== null) taken.set(norm(f.component), (taken.get(norm(f.component)) ?? new Set()).add(f.partNo));
}

/** A stored row with the typed fields in place: its confidence becomes "Typed" (a person said so), its reason for Bent
 *  goes when Bent flips, its drawing names are the fields' (#391), its source is kept (Change history keeps the row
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

const FIELD_WORD: Record<keyof MapLineFields, string> = { component: "Component", partNo: "Part #", name: "Name", pcs: "Pieces a unit", key: "Key part", bent: "Bent", libNames: "Drawings", group: "Parts in it" };
/** What an edit changed on a map line, each field before and after, in words. */
export function changedMapWords(before: readonly Cell[], after: readonly Cell[]): { label: string; from: string; to: string }[] {
  const a = mapLineFields(before), b = mapLineFields(after);
  const say = (v: Required<MapLineFields>[keyof MapLineFields]) => (Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v ?? "")) || "—";
  return (changedMapFields(before, after) as (keyof MapLineFields)[]).map((k) => ({ label: FIELD_WORD[k], from: say(a[k]), to: say(b[k]) }));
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

/** A map line as the tree places it (#1194): a line of its component, with a Part group's single parts under it. */
export interface MapTreeLine<T> { row: T; parts: T[]; /** Shown only for parts a filter kept: opened at first. */ viaParts: boolean }
/** A map's lines as a tree (#1194, Beda 17-12): component -> its lines -> a Part group's single parts (ADR 0100). `shown`
 *  = the lines the table's heads keep, in their order; a single part sits under every group that holds it, and at the
 *  component's level only when no live group does. A group a filter kept keeps all its parts; a group shown only for a
 *  part the filter kept shows those parts. Places lines, counts nothing. */
export function mapTreeOf<T extends { id: number; component: string; partNo: number | null; group: readonly number[]; voided: unknown }>(all: readonly T[], shown: readonly T[]): { component: string; lines: MapTreeLine<T>[] }[] {
  const key = (component: string, no: number | null) => `${norm(component)}|${no ?? ""}`;
  const groups = all.filter((r) => r.group.length);
  const holders = new Map<string, T[]>();
  for (const g of groups) for (const n of g.group) { const k = key(g.component, n); holders.set(k, [...(holders.get(k) ?? []), g]); }
  const membersOf = (g: T) => all.filter((r) => norm(r.component) === norm(g.component) && r.partNo !== null && g.group.includes(r.partNo)).sort((a, b) => (a.partNo ?? 0) - (b.partNo ?? 0));
  const lines = new Map<number, MapTreeLine<T> & { self: boolean }>(), order: number[] = [];
  const lineOf = (r: T) => { let l = lines.get(r.id); if (!l) { l = { row: r, parts: [], viaParts: false, self: false }; lines.set(r.id, l); order.push(r.id); } return l; };
  for (const r of shown) {
    const held = r.group.length ? [] : holders.get(key(r.component, r.partNo)) ?? [];
    for (const g of held) lineOf(g).parts.push(r);
    if (r.group.length || !held.some((g) => !g.voided)) lineOf(r).self = true;
  }
  const out: { component: string; lines: MapTreeLine<T>[] }[] = [];
  for (const id of order) {
    const l = lines.get(id)!, r = l.row;
    const line: MapTreeLine<T> = l.self && r.group.length ? { row: r, parts: membersOf(r), viaParts: false } : { row: r, parts: l.parts, viaParts: !l.self };
    const c = out.find((o) => norm(o.component) === norm(r.component));
    if (c) c.lines.push(line); else out.push({ component: r.component, lines: [line] });
  }
  return out;
}
