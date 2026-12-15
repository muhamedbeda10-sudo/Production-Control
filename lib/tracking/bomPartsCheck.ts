// The BoM parts check (#529): what is wrong with the parts of the BoMs on the floor now, before a paper or a plan trips
// on it, each with the fix the assistant can put on a card (ADR 0061: the parts maps' and the Planning library's own
// changes). It adds no rule: every finding is one an existing rule already makes, read over the active BoMs at once —
// a map line the parts maps' own check refuses (mapLineIssues), a TR line's link to the library's cut parts (#391:
// libraryLinks), a BoM with no map (ADR 0015: its papers make no units) or no cut parts (its map can be neither seeded
// nor linked). Pure: the server (lib/server/bomPartsCheck.ts) hands it the maps and the library.
import type { ProductLine } from "@/lib/domain/lines";
import { round3 } from "@/lib/domain/material";
import { partsMapHref } from "@/lib/domain/links";
import { componentOfAssembly, groupIssues, libraryLinks, libraryOfModel, mapLineIssues, norm, PMAP_LINES, takePartNo, type LibraryPart, type MapLineFields } from "./partsMap";

/** What a finding is. */
export type PartsIssueKind =
  | "noMap" // an active BoM whose papers find no map lines (no units made)
  | "noCutParts" // a TR BoM with no cut parts in the library's cut set (its map can be neither seeded nor linked)
  | "lineInvalid" // a live map line the parts maps' own check refuses
  | "lineUnlinked" // a TR map line linked to no cut part
  | "unknownDrawing" // a TR map line naming a drawing the BoM's cut parts do not have
  | "partOnNoLine" // a cut part of the BoM no live map line names (its pieces are never counted)
  | "piecesDiffer"; // a TR line's pieces a unit differ from its linked cut parts'

/** The card that fixes a finding, with what is known of its input (the assistant reads the rest first). */
export interface PartsFix { tool: "propose_parts_map_seed" | "propose_parts_map_change" | "propose_library_change"; input: Record<string, unknown> }

/** A finding on the line checked (`checkBomParts`' line). */
export interface PartsIssue {
  /** The BoM, or the line's generic map (USS, PSS, MB) a finding on its lines is about; none for a plant-wide one. */
  map?: string;
  kind: PartsIssueKind;
  what: string;
  /** The suggested fix in words; `card` when the assistant can prepare it, none when it is a person's. */
  fix: string;
  card?: PartsFix;
}

/** A live map line as the check reads it. */
export interface CheckLine { id: number; fields: Required<MapLineFields> }
const label = (f: Pick<MapLineFields, "component" | "partNo" | "name">) => `${f.component} #${f.partNo ?? "?"} ${f.name}`.trim();

/** The live lines' own check: what the parts maps' screen would refuse on each (a part # twice: the later line, which the
 *  engine keeps in place of the earlier one). */
function lineFindings(line: ProductLine, map: string, lines: readonly CheckLine[], parts: readonly string[]): PartsIssue[] {
  const out: PartsIssue[] = [], taken = new Map<string, Set<number>>();
  for (const l of lines) {
    const { issues, component } = mapLineIssues(l.fields, parts, taken);
    issues.push(...groupIssues(l.fields, component || l.fields.component, lines.filter((o) => o !== l).map((o) => o.fields)));
    if (issues.length) out.push({ map, kind: "lineInvalid", what: `${label(l.fields)}: ${issues.join(", ")}`, fix: "Correct the line, or void it if it is a copy.", card: { tool: "propose_parts_map_change", input: { kind: "edit", line, line_id: l.id } } });
    takePartNo(taken, l.fields);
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
    if (l.fields.group.length) continue; // a Part group: its drawings are its parts' (ADR 0100; its own are refused by the line check)
    if (!l.fields.libNames.length) out.push({ map: bom, kind: "lineUnlinked", what: `${label(l.fields)} is linked to no cut part: the plan and the papers cannot be matched on it.`, fix: "Tick its drawings among the BoM's cut parts.", card: edit(l) });
    else if (link?.unknown.length) out.push({ map: bom, kind: "unknownDrawing", what: `${label(l.fields)} names ${link.unknown.join(", ")}, not a cut part of ${bom} in the library.`, fix: "Pick its drawings again from the BoM's cut parts.", card: edit(l) });
    const libPcs = link?.libPcs ?? null;
    if (libPcs !== null && l.fields.pcs !== null && round3(l.fields.pcs) !== libPcs) {
      out.push({ map: bom, kind: "piecesDiffer", what: `${label(l.fields)}: ${l.fields.pcs} pieces a unit on the map, ${libPcs} in its cut parts.`, fix: `Set the map's pieces to ${libPcs} if the library is right, else correct the cut parts' quantity.`, card: edit(l, { pcs: libPcs }) });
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
    map: bom, kind: "partOnNoLine", what: `Cut part ${g.name}${g.component ? ` (${g.component})` : ""}${g.sizes.length ? ` ${g.sizes.join(", ")}` : ""} × ${g.qty} is on no line of the map: its pieces are never counted.`,
    fix: "Add it to the drawings of its component's line, or add a line for it.",
    card: { tool: "propose_parts_map_change", input: { kind: "add", line: "TR", map: bom, set: { ...(g.component ? { component: g.component } : {}), name: g.name, pcs: g.qty, drawings: [g.name] } } },
  });
  return out;
}

/** A BoM whose papers find no map lines, and its fix (TR: seeded from its cut parts once it has some). */
function noMap(line: ProductLine, bom: string, cutParts: boolean): PartsIssue {
  const what = "its papers by Parts # make no units.";
  if (line !== "TR") return { map: bom, kind: "noMap", what: `${bom}'s papers find no map lines (its own or ${PMAP_LINES[line].join(" / ")}): ${what}`, fix: `Add map lines to the map its papers' line names (${PMAP_LINES[line].join(" or ")}).`, card: { tool: "propose_parts_map_change", input: { kind: "add", line } } };
  if (!cutParts) return { map: bom, kind: "noMap", what: `${bom} has no parts map: ${what}`, fix: "Add its cut parts first, then start its map." };
  return { map: bom, kind: "noMap", what: `${bom} has no parts map: ${what}`, fix: "Start its map from the library's cut parts.", card: { tool: "propose_parts_map_seed", input: { bom } } };
}

/**
 * Every finding on a line's active BoMs. `boms`: the active BoMs (Trace's landing list) and whether their papers find a
 * map; `maps`: each map's live lines in the engine's order, by its model (lower case); `parts`: the line's parts list;
 * `library`: the TR BoMs' cut parts in the library (any rows: the cut set is taken here).
 */
export function checkBomParts(a: {
  line: ProductLine; boms: readonly { bom: string; hasMap: boolean; fgs?: readonly string[] }[]; maps: ReadonlyMap<string, readonly CheckLine[]>;
  parts: readonly string[]; library: readonly LibraryPart[];
}): PartsIssue[] {
  const out: PartsIssue[] = [], boms = new Map(a.boms.map((b) => [norm(b.bom), b] as const));
  const linesOf = (map: string) => a.maps.get(norm(map)) ?? [];
  if (a.line !== "TR") {
    const fgs = new Set<string>();
    for (const { bom, hasMap, fgs: own } of boms.values()) {
      if (!hasMap) out.push(noMap(a.line, bom, false));
      out.push(...lineFindings(a.line, bom, linesOf(bom), a.parts));
      for (const fg of own ?? []) if (norm(fg) !== norm(bom)) fgs.add(fg);
    }
    // a box BoM's orders' FG maps (a design's own map, #731), each checked once
    for (const fg of fgs) out.push(...lineFindings(a.line, fg, linesOf(fg), a.parts));
    // a box line's BoMs read their line's generic maps (the engine's last look-up), checked once
    if (boms.size) for (const m of PMAP_LINES[a.line]) out.push(...lineFindings(a.line, m, linesOf(m), a.parts));
    return out;
  }
  const byModel = new Map<string, LibraryPart[]>();
  for (const p of a.library) byModel.set(norm(p.model_id), [...(byModel.get(norm(p.model_id)) ?? []), p]);
  for (const { bom, hasMap } of boms.values()) {
    const lib = libraryOfModel(byModel.get(norm(bom)) ?? [], bom), lines = linesOf(bom);
    if (!lib.length) out.push({ map: bom, kind: "noCutParts", what: `${bom} has no cut parts in the Planning library's cut set: its map can be neither seeded nor linked.`, fix: "Add its cut parts in Planning library › Cut parts (from its drawings)." });
    if (!hasMap) out.push(noMap("TR", bom, lib.length > 0));
    out.push(...lineFindings("TR", bom, lines, a.parts));
    if (lines.length && lib.length) out.push(...linkFindings(bom, lines, lib));
  }
  return out;
}

/** The findings counted by kind (the tool's head line). */
export function countByKind(issues: readonly PartsIssue[]): Partial<Record<PartsIssueKind, number>> {
  const out: Partial<Record<PartsIssueKind, number>> = {};
  for (const i of issues) out[i.kind] = (out[i.kind] ?? 0) + 1;
  return out;
}

/** Each kind as the Gaps tab names it (#714). */
export const PARTS_ISSUE_LABEL: Record<PartsIssueKind, string> = {
  noMap: "No parts map", noCutParts: "No cut parts", lineInvalid: "Invalid map line", lineUnlinked: "Line not linked", unknownDrawing: "Unknown drawing",
  partOnNoLine: "Cut part on no line", piecesDiffer: "Pieces differ",
};
/** Kinds that leave an open order's papers without units: critical; the rest need a look. */
const CRITICAL = new Set<PartsIssueKind>(["noMap"]);
export const isCriticalPartsIssue = (i: Pick<PartsIssue, "kind">): boolean => CRITICAL.has(i.kind);

/** A finding as the Gaps tab lists it: its label, weight and the screen that fixes it. */
export interface PartsGap extends PartsIssue { label: string; critical: boolean; href: string }
const LIBRARY_KINDS = new Set<PartsIssueKind>(["noCutParts"]);
export function partsGapsOf(line: ProductLine, issues: readonly PartsIssue[]): PartsGap[] {
  return issues.map((i) => ({
    ...i, label: PARTS_ISSUE_LABEL[i.kind], critical: isCriticalPartsIssue(i),
    href: LIBRARY_KINDS.has(i.kind) && i.map ? `/admin/library?${new URLSearchParams({ table: "parts", model: i.map })}`
      : partsMapHref(line, i.map),
  })).sort((a, b) => Number(b.critical) - Number(a.critical) || (a.map ?? "").localeCompare(b.map ?? ""));
}
