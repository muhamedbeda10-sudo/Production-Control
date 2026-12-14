// Gaps (#714): what a BoM's parts map or the Planning library still lacks, on ONE tab (Admin › Planning library ›
// Gaps) from two sources: the parts check of the active BoMs (lib/tracking/bomPartsCheck.ts, computed afresh, never
// stored) and the gap rows kept by hand (LibGap; a map copied from another BoM until the real one comes is kept there
// as a "Temporary parts map" row). Every other screen shows a count or a row tag and links here. Not the engine's
// Paper gaps (missing papers).
import { LINE_PARAM, type ProductLine } from "./lines";

export type GapTab = "maps" | "temporary" | "library";
export const GAP_TABS: readonly { id: GapTab; label: string }[] = [
  { id: "maps", label: "Parts maps" },
  { id: "temporary", label: "Temporary maps" },
  { id: "library", label: "Library" },
];
export const gapTabOf = (s: string | null | undefined): GapTab => GAP_TABS.find((t) => t.id === s)?.id ?? "maps";

/** How a kept gap row about a temporary parts map starts its issue. */
export const TEMPORARY_MAP = "Temporary parts map";
export const isTemporaryMap = (issue: string): boolean => issue.trim().toLowerCase().startsWith(TEMPORARY_MAP.toLowerCase());

/** The one Gaps tab (a sub-tab; the parts maps' findings of one line). */
export function gapsHref(tab: GapTab = "maps", line?: ProductLine): string {
  const q = new URLSearchParams({ table: "gaps", gap: tab });
  if (line && tab === "maps") q.set(LINE_PARAM, line);
  return `/admin/library?${q}`;
}
