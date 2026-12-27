import { componentName } from "@/lib/domain/componentName";
import type { LibColumn } from "@/lib/domain/planLibrary";

// How Setup's tables name their columns on the screen: the short head, and what its brackets say as a hint. The full
// header stays the one the API and the Change history name a column by.

// by the header without its brackets, spaces and marks
const SAID: Record<string, string> = { bom: "BoM", fb: "FB", assembly: "Assembly", issue: "What is missing", need: "Needed", sheetsinerp: "On the ERP", workcentre: "Machine group" };
const short = (header: string) => header.replace(/\s*\(.*\)$/, "");

export const headOf = (header: string): string => SAID[short(header).replace(/[^a-z]/gi, "").toLowerCase()] ?? short(header);
export const hintOf = (c: Pick<LibColumn, "header">): string | undefined => {
  const m = c.header === "BOM (model)" ? null : /\((.*)\)$/.exec(c.header);
  return m ? m[1][0].toUpperCase() + m[1].slice(1) : undefined;
};

/** A line of a parts map by its words. */
export const mapLineWords = (r: { component: string; partNo: number | null; name: string }) => `${componentName(r.component)} #${r.partNo ?? "?"} ${r.name}`.trim();
