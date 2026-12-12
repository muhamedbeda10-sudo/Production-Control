// The BoM parts check (#529): what is wrong with the parts of the BoMs on the floor now, before a paper or a plan trips
// on it, each with the fix the assistant can put on a card (ADR 0061: the parts maps' and the Planning library's own
// changes). It adds no rule: every finding is one an existing rule already makes, read over the active BoMs at once —
// a map line the parts maps' own check refuses (mapLineIssues), a TR line's link to the library's cut parts (#391:
// libraryLinks), a BoM with no map (ADR 0015: its papers make no units) or no cut parts (ADR 0053: the plan cuts none of
// it), a laser part with no thickness or one no active laser cuts (ADR 0054: the plan's release check fails on it).
// Pure: the server (lib/server/bomPartsCheck.ts) hands it the maps, the library and Plant setup's lasers.
import type { ProductLine } from "@/lib/domain/lines";
import { round3 } from "@/lib/domain/material";
import { componentOfAssembly, libraryLinks, libraryOfModel, mapLineIssues, norm, PMAP_LINES, type LibraryPart, type MapLineFields } from "./partsMap";

/** What a finding is. */
export type PartsIssueKind =
  | "noMap" // an active BoM whose papers find no map lines (no units made)
  | "noCutParts" // a TR BoM with no cut parts in the library's cut set (the plan cuts none of it)
  | "noThickness" // a laser cut part with no thickness
  | "thicknessNotCut" // a laser cut part no active laser's range holds
  | "lineInvalid" // a live map line the parts maps' own check refuses
  | "lineUnlinked" // a TR map line linked to no cut part
  | "unknownDrawing" // a TR map line naming a drawing the BoM's cut parts do not have
  | "partOnNoLine" // a cut part of the BoM no live map line names (its pieces are never counted)
  | "piecesDiffer"; // a TR line's pieces a unit differ from its linked cut parts'

/** The card that fixes a finding, with what is known of its input (the assistant reads the rest first). */
export interface PartsFix { tool: "propose_parts_map_seed" | "propose_parts_map_change" | "propose_library_change"; input: Record<string, unknown> }

export interface PartsIssue {
  line: ProductLine;
  /** The BoM, or the line's generic map (USS, PSS, MB) a finding on its lines is about. */
  map: string;
  kind: PartsIssueKind;
  what: string;
  /** The suggested fix in words; `card` when the assistant can prepare it, none when it is Plant setup's or a person's. */
  fix: string;
  card?: PartsFix;
}

/** A live map line as the check reads it. */
export interface CheckLine { id: number; fields: Required<MapLineFields> }
/** A laser in Plant setup: its plan code and the thickness range it cuts (an open end = null). */
export interface LaserRange { code: string; thkMin: number | null; thkMax: number | null }

/** A laser part of the library: its machine is a Bodor laser (the planner's parts_source.py LASER). */
const isLaserPart = (p: LibraryPart) => norm(p.machine).startsWith("bodor laser");
/** Whether one of the lasers cuts this thickness (the planner's machines.cuts, ADR 0054). */
const anyCuts = (lasers: readonly LaserRange[], thk: number) => lasers.some((l) => (l.thkMin === null || thk >= l.thkMin) && (l.thkMax === null || thk <= l.thkMax));
const thkOf = (p: LibraryPart) => { const t = Number(p.thk_mm); return Number.isFinite(t) && t > 0 ? t : null; };
const label = (f: Pick<MapLineFields, "component" | "partNo" | "name">) => `${f.component} #${f.partNo ?? "?"} ${f.name}`.trim();
const rangeWords = (l: LaserRange) => `${l.code} ${l.thkMin ?? 0}–${l.thkMax ?? "any"} mm`;

/** The live lines' own check: what the parts maps' screen would refuse on each (a part # twice: the later line, which the
 *  engine keeps in place of the earlier one). */
function lineFindings(line: ProductLine, map: string, lines: readonly CheckLine[], parts: readonly string[]): PartsIssue[] {
  const out: PartsIssue[] = [], taken = new Map<string, Set<number>>();
  for (const l of lines) {
    const { issues } = mapLineIssues(l.fields, parts, taken);
    if (issues.length) out.push({ line, map, kind: "lineInvalid", what: `${label(l.fields)}: ${issues.join(", ")}`, fix: "Correct the line, or void it if it is a copy.", card: { tool: "propose_parts_map_change", input: { kind: "edit", line, line_id: l.id } } });
    if (l.fields.partNo !== null) taken.set(norm(l.fields.component), (taken.get(norm(l.fields.component)) ?? new Set()).add(l.fields.partNo));
  }
  return out;
}

/** A TR BoM's cut parts: none in the cut set, laser parts with no thickness or one no active laser cuts. */
function libraryFindings(bom: string, lib: readonly LibraryPart[], lasers: readonly LaserRange[] | null): PartsIssue[] {
  const out: PartsIssue[] = [];
  const libCard = (p: LibraryPart): PartsFix => ({ tool: "propose_library_change", input: { table: "parts", key: String(p.part_id ?? "") } });
  for (const p of lib.filter(isLaserPart)) {
    const thk = thkOf(p), name = String(p.part_name ?? "").trim();
    if (thk === null) out.push({ line: "TR", map: bom, kind: "noThickness", what: `${name} (${p.part_id ?? "?"}) has no thickness: the plan cannot put it on a laser or a sheet.`, fix: "Type its thickness (thk_mm) from the drawing.", card: libCard(p) });
    else if (lasers?.length && !anyCuts(lasers, thk)) out.push({ line: "TR", map: bom, kind: "thicknessNotCut", what: `${name} (${p.part_id ?? "?"}) is ${thk} mm: no active laser cuts it (${lasers.map(rangeWords).join(", ")}), so the plan's release check fails.`, fix: "Check its thickness on the drawing; if it is right, a laser's range in Plant setup (Thinnest / Thickest) must hold it.", card: libCard(p) });
  }
  return out;
}

/** A TR map's link to its BoM's cut parts (#391): lines with no drawing or an unknown one, pieces that differ, cut parts
 *  on no line. */
function linkFindings(bom: string, lines: readonly CheckLine[], lib: readonly LibraryPart[]): PartsIssue[] {
  const out: PartsIssue[] = [];
  const edit = (l: CheckLine, set?: Record<string, unknown>): PartsFix => ({ tool: "propose_parts_map_change", input: { kind: "edit", line: "TR", line_id: l.id, ...(set ? { set } : {}) } });
  const { links, untaken } = libraryLinks(lines.map((l) => ({ id: l.id, libNames: l.fields.libNames, component: l.fields.component, voided: false })), lib);
  for (const l of lines) {
    const link = links.get(l.id);
    if (!l.fields.libNames.length) out.push({ line: "TR", map: bom, kind: "lineUnlinked", what: `${label(l.fields)} is linked to no cut part: the plan and the papers cannot be matched on it.`, fix: "Tick its drawings among the BoM's cut parts.", card: edit(l) });
    else if (link?.unknown.length) out.push({ line: "TR", map: bom, kind: "unknownDrawing", what: `${label(l.fields)} names ${link.unknown.join(", ")}, not a cut part of ${bom} in the library.`, fix: "Pick its drawings again from the BoM's cut parts.", card: edit(l) });
    if (link?.libPcs !== null && link?.libPcs !== undefined && l.fields.pcs !== null && round3(l.fields.pcs) !== link.libPcs) {
      out.push({ line: "TR", map: bom, kind: "piecesDiffer", what: `${label(l.fields)}: ${l.fields.pcs} pieces a unit on the map, ${link.libPcs} in its cut parts.`, fix: `Set the map's pieces to ${link.libPcs} if the library is right, else correct the cut parts' quantity.`, card: edit(l, { pcs: link.libPcs }) });
    }
  }
  // one finding per drawing name and component (two sizes of one part are one line's)
  const loose = new Map<string, { name: string; component: string; qty: number; sizes: string[] }>();
  for (const p of untaken) {
    const component = componentOfAssembly(p.assembly), k = `${norm(p.name)}|${norm(component)}`;
    const g = loose.get(k) ?? { name: p.name, component, qty: 0, sizes: [] };
    g.qty = round3(g.qty + p.qty); if (p.size) g.sizes.push(p.size);
    loose.set(k, g);
  }
  for (const g of loose.values()) out.push({
    line: "TR", map: bom, kind: "partOnNoLine", what: `Cut part ${g.name}${g.component ? ` (${g.component})` : ""}${g.sizes.length ? ` ${g.sizes.join(", ")}` : ""} × ${g.qty} is on no line of the map: its pieces are never counted.`,
    fix: "Add it to the drawings of its component's line, or add a line for it.",
    card: { tool: "propose_parts_map_change", input: { kind: "add", line: "TR", map: bom, set: { ...(g.component ? { component: g.component } : {}), name: g.name, pcs: g.qty, drawings: [g.name] } } },
  });
  return out;
}

/**
 * Every finding on a line's active BoMs. `boms`: the active BoMs (Trace's landing list) and whether their papers find a
 * map; `maps`: each map's live lines in the engine's order, by its model (lower case); `parts`: the line's parts list;
 * `library`: the TR BoMs' cut parts in the library (any rows: the cut set is taken here); `lasers`: the active lasers'
 * ranges (none: no laser part is cut; null: Plant setup has no laser, so no thickness is checked against a range).
 */
export function checkBomParts(a: {
  line: ProductLine; boms: readonly { bom: string; hasMap: boolean }[]; maps: ReadonlyMap<string, readonly CheckLine[]>;
  parts: readonly string[]; library: readonly LibraryPart[]; lasers: readonly LaserRange[] | null;
}): PartsIssue[] {
  const out: PartsIssue[] = [], checked = new Set<string>();
  let laserParts = false;
  const checkMap = (map: string) => {
    const k = norm(map), lines = a.maps.get(k);
    if (!lines?.length || checked.has(k)) return;
    checked.add(k);
    out.push(...lineFindings(a.line, map, lines, a.parts));
  };
  const seen = new Set<string>();
  for (const { bom, hasMap } of a.boms) {
    if (seen.has(norm(bom))) continue;
    seen.add(norm(bom));
    const lib = a.line === "TR" ? libraryOfModel(a.library, bom) : [];
    if (a.line === "TR" && !lib.length) out.push({ line: "TR", map: bom, kind: "noCutParts", what: `${bom} has no cut parts in the Planning library's cut set: no cutting plan cuts it.`, fix: "Add its cut parts in Planning library › Cut parts (from its drawings)." });
    if (!hasMap) {
      out.push(a.line === "TR"
        ? { line: "TR", map: bom, kind: "noMap", what: `${bom} has no parts map: its papers by Parts # make no units.`, fix: lib.length ? "Start its map from the library's cut parts." : "Add its cut parts first, then start its map.", ...(lib.length ? { card: { tool: "propose_parts_map_seed" as const, input: { bom } } } : {}) }
        : { line: a.line, map: bom, kind: "noMap", what: `${bom}'s papers find no map lines (its own or ${PMAP_LINES[a.line].join(" / ")}): its papers by Parts # make no units.`, fix: `Add map lines to the map its papers' line names (${PMAP_LINES[a.line].join(" or ")}).`, card: { tool: "propose_parts_map_change", input: { kind: "add", line: a.line } } });
    }
    checkMap(bom);
    if (a.line === "TR") {
      out.push(...libraryFindings(bom, lib, a.lasers));
      laserParts ||= lib.some(isLaserPart);
      const lines = a.maps.get(norm(bom));
      if (lines?.length && lib.length) out.push(...linkFindings(bom, lines, lib));
    }
  }
  if (laserParts && a.lasers?.length === 0) out.push({ line: "TR", map: "Plant setup", kind: "thicknessNotCut", what: "No laser is active in Plant setup: no plan can put these BoMs' laser parts on a machine.", fix: "Switch a laser on in Plant setup." });
  // a box line's BoMs read their line's generic maps (the engine's last look-up)
  if (a.line !== "TR" && a.boms.length) PMAP_LINES[a.line].forEach(checkMap);
  return out;
}

/** The findings counted by kind (the tool's head line). */
export function countByKind(issues: readonly PartsIssue[]): Partial<Record<PartsIssueKind, number>> {
  const out: Partial<Record<PartsIssueKind, number>> = {};
  for (const i of issues) out[i.kind] = (out[i.kind] ?? 0) + 1;
  return out;
}
