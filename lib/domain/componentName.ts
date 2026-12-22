// One name for a component on every screen, report and Excel file (#1254, Beda 22-12: the full names): the plans and the
// papers write a meter box's and a panel's parts by short keys (BODY, M. D., ENCLOSURE), and those keys stay what is
// stored, typed, read by the engine and given by the API; what a person reads is the part's name (meterBox.ts
// MB_PART_LABEL). A name that is no such key (a transformer's component, a part's own name) reads as it is. Pure.
import { MB_PART_LABEL, type MbPart } from "./meterBox";

/** The plans' keys (the engine's MBP and LVP) and the part each one is. */
export const PLAN_PARTS: Readonly<Record<string, MbPart>> = {
  "BODY": "BOX", "M. D.": "DOOR", "IN. D. T": "ITD", "IN. D. B": "IBD", "BOTT": "BTM", "HNG COV": "HNG", "Glass": "GLS", "Aluminum": "INS",
  "ENCLOSURE": "CASE", "SKID BASE": "SKID",
};

/** A component as a person reads it: "BODY" -> "Box assy". */
export function componentName(name: string): string {
  const part = Object.hasOwn(PLAN_PARTS, name) ? PLAN_PARTS[name] : undefined;
  return part ? MB_PART_LABEL[part] : name;
}

// a key inside a line of words: standing alone, then its stage, its count, its parts or the end ("Cutting: BODY 0/1 · BOTT 2/6")
// (a report figure's title writes it in capitals: "GLASS  ·  MB  ·  Bending")
const BY_CAPITALS = new Map(Object.keys(PLAN_PARTS).map((k) => [k.toUpperCase(), componentName(k)]));
const KEYS = [...new Set([...Object.keys(PLAN_PARTS), ...BY_CAPITALS.keys()])].map((k) => k.replace(/\./g, "\\.")).join("|");
const IN_WORDS = new RegExp(`(?<![\\w.])(${KEYS})(?= at | ×| +·| #?\\d|$)`, "g");

/** The components named inside a line of words, by the same names. */
export const componentWords = (text: string): string => text.replace(IN_WORDS, (k) => BY_CAPITALS.get(k.toUpperCase()) ?? k);
