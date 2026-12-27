// The title the report writes on a figure names its own day and shift ("TANK  ·  TX  ·  Welding  ·  Tue 08-12-2026  ·
// Day + Night"): a link that carries only the title still opens on them (ADR 0145). Pure.
import { componentWords } from "./componentName";
export interface FigureTitle { day: string | null; shift: "" | "Day" | "Night" }
export function figureTitle(title: string): FigureTitle {
  const words = title.split("·").map((w) => w.trim()), last = words.at(-1) ?? "", at = title.match(/\b(\d{2})-(\d{2})-(\d{4})\b/);
  return { day: at ? `${at[3]}-${at[2]}-${at[1]}` : null, shift: last === "Day" || last === "Night" ? last : "" };
}

/** Whether a figure as the facts keep it is the one a report's link names: the report writes its components by their one
 *  name ("BODY" is "Box assy", lib/domain/componentName.ts). */
export const sameFigure = (kept: string, asked: string): boolean => kept === asked || componentWords(kept) === asked;
