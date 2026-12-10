// The Parts Map's writer (#268, FLOW-2): the engine input `pmap` had no writer since the sheet was retired, so a BoM
// with no map lines never made units from its "Parts #" papers (ADR 0015), silently. A map is seeded here from the
// planner's cutting library (its cut parts of the BoM, `tx_cut_parts.csv`), each part put on the Form TX line its
// name has on the other BoMs' maps (as the sheet's D157 audit did), reviewed on Plan orders, then saved as `pmap`
// rows (lib/server/partsMap.ts). Pure: no database, no planner call. The rule (ADR 0015) is the engine's and does not
// change: only its input grows.
import type { Cell, Grid } from "./engine";
import { PMAP_COLS as P } from "./engine/inputs/tables";

/** One cut part of the planner's cutting library (planner/10_TX_Library/tx_cut_parts.csv, its API's table "parts"). */
export interface LibraryPart {
  model_id: string;
  assembly: string;
  part_name: string;
  qty_per_unit: string | number;
  in_cut_set: string;
  confidence?: string;
}

/** The map line's other columns, as the sheet's Parts Map had them (PMAP_COLS names the ones the engine reads). */
const COL = { ...P, libNames: 6, confidence: 7, source: 8, bentWhy: 10 } as const;
const WIDTH = 12;

const norm = (v: Cell | undefined) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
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
    for (const n of String(r[COL.libNames] ?? "").split(" / ")) {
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
    const comp = ASSEMBLY[String(p.assembly ?? "").trim().slice(0, 2).toUpperCase()];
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
      component, partNo: no, name: top(f.name)?.[0] ?? "", pcs: Math.round(g.pcs * 1000) / 1000,
      key: f.key[0] > f.key[1], bent: f.bent[0] > f.bent[1],
      confidence: g.share < 2 / 3 ? "Low" : g.share === 1 && g.libHigh ? "High" : "Medium",
      libNames: [...g.names.values()],
    };
  }).sort((a, b) => order(a.component) - order(b.component) || a.component.localeCompare(b.component) || a.partNo - b.partNo);
  return { bom: String(bom).trim(), line, lines, rows: lines.map((l) => mapRow(String(bom).trim(), line, l)), unplaced, libraryParts };
}

const order = (c: string) => { const i = COMPONENT_ORDER.indexOf(c); return i < 0 ? COMPONENT_ORDER.length : i; };

/** A seeded line as a `pmap` row, in the sheet's Parts Map columns. */
export function mapRow(bom: string, line: string, l: SeededLine): Cell[] {
  const r: Cell[] = Array(WIDTH).fill("");
  r[P.line] = line; r[P.model] = bom; r[P.component] = l.component; r[P.partNo] = l.partNo; r[P.name] = l.name; r[P.pcs] = l.pcs;
  r[COL.libNames] = l.libNames.join(" / "); r[COL.confidence] = l.confidence; r[COL.source] = SEED_SOURCE;
  r[P.bent] = l.bent ? "Yes" : "No"; r[COL.bentWhy] = "as on the other BoMs"; r[P.key] = l.key ? "Yes" : "No";
  return r;
}

/** The seed's rows as one text: a save is refused when the library or the other maps moved since the review. */
export const seedSignature = (s: Pick<PartsMapSeed, "rows">): string => JSON.stringify(s.rows);
