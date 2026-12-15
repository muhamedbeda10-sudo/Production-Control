// The BoM parts check (#529): what is wrong with the parts maps of the BoMs on the floor now, before a paper trips on
// it, each with the fix the assistant can put on a card (ADR 0061: the parts maps' own changes). It adds no rule: every
// finding is one an existing rule already makes, read over the active BoMs at once — a map line the parts maps' own
// check refuses (mapLineIssues), a BoM with no map (ADR 0015: its papers make no units). Pure: the server
// (lib/server/bomPartsCheck.ts) hands it the maps.
import type { ProductLine } from "@/lib/domain/lines";
import { partsMapHref } from "@/lib/domain/links";
import { groupIssues, mapLineIssues, norm, PMAP_LINES, takePartNo, type MapLineFields } from "./partsMap";

/** What a finding is. */
export type PartsIssueKind =
  | "noMap" // an active BoM whose papers find no map lines (no units made)
  | "lineInvalid"; // a live map line the parts maps' own check refuses

/** The card that fixes a finding, with what is known of its input (the assistant reads the rest first). */
export interface PartsFix { tool: "propose_parts_map_change"; input: Record<string, unknown> }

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

/** A BoM whose papers find no map lines, and its fix (TR: its own map's first line). */
function noMap(line: ProductLine, bom: string): PartsIssue {
  const what = "its papers by Parts # make no units.";
  if (line !== "TR") return { map: bom, kind: "noMap", what: `${bom}'s papers find no map lines (its own or ${PMAP_LINES[line].join(" / ")}): ${what}`, fix: `Add map lines to the map its papers' line names (${PMAP_LINES[line].join(" or ")}).`, card: { tool: "propose_parts_map_change", input: { kind: "add", line } } };
  return { map: bom, kind: "noMap", what: `${bom} has no parts map: ${what}`, fix: "Start its map: add its lines from the BoM's drawings.", card: { tool: "propose_parts_map_change", input: { kind: "add", line, map: bom } } };
}

/**
 * Every finding on a line's active BoMs. `boms`: the active BoMs (Trace's landing list) and whether their papers find a
 * map; `maps`: each map's live lines in the engine's order, by its model (lower case); `parts`: the line's parts list.
 */
export function checkBomParts(a: {
  line: ProductLine; boms: readonly { bom: string; hasMap: boolean; fgs?: readonly string[] }[]; maps: ReadonlyMap<string, readonly CheckLine[]>;
  parts: readonly string[];
}): PartsIssue[] {
  const out: PartsIssue[] = [], boms = new Map(a.boms.map((b) => [norm(b.bom), b] as const));
  const linesOf = (map: string) => a.maps.get(norm(map)) ?? [];
  if (a.line !== "TR") {
    const fgs = new Set<string>();
    for (const { bom, hasMap, fgs: own } of boms.values()) {
      if (!hasMap) out.push(noMap(a.line, bom));
      out.push(...lineFindings(a.line, bom, linesOf(bom), a.parts));
      for (const fg of own ?? []) if (norm(fg) !== norm(bom)) fgs.add(fg);
    }
    // a box BoM's orders' FG maps (a design's own map, #731), each checked once
    for (const fg of fgs) out.push(...lineFindings(a.line, fg, linesOf(fg), a.parts));
    // a box line's BoMs read their line's generic maps (the engine's last look-up), checked once
    if (boms.size) for (const m of PMAP_LINES[a.line]) out.push(...lineFindings(a.line, m, linesOf(m), a.parts));
    return out;
  }
  for (const { bom, hasMap } of boms.values()) {
    if (!hasMap) out.push(noMap("TR", bom));
    out.push(...lineFindings("TR", bom, linesOf(bom), a.parts));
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
  noMap: "No parts map", lineInvalid: "Invalid map line",
};
/** Kinds that leave an open order's papers without units: critical; the rest need a look. */
const CRITICAL = new Set<PartsIssueKind>(["noMap"]);
export const isCriticalPartsIssue = (i: Pick<PartsIssue, "kind">): boolean => CRITICAL.has(i.kind);

/** A finding as the Gaps tab lists it: its label, weight and the screen that fixes it. */
export interface PartsGap extends PartsIssue { label: string; critical: boolean; href: string }
export function partsGapsOf(line: ProductLine, issues: readonly PartsIssue[]): PartsGap[] {
  return issues.map((i) => ({
    ...i, label: PARTS_ISSUE_LABEL[i.kind], critical: isCriticalPartsIssue(i),
    href: partsMapHref(line, i.map),
  })).sort((a, b) => Number(b.critical) - Number(a.critical) || (a.map ?? "").localeCompare(b.map ?? ""));
}
