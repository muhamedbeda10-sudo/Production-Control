// Plant setup (Admin → Plant setup): the places of the plant, the work
// centres in them and the machines in those — what a plan needs to put work
// on a machine, and who works each machine as a rule. Pure: the checks the
// screen and its actions share, so both say the same thing.
//
// A work centre belongs to one of the departments the app counts machines in
// (`PLANT_DEPTS`) and does one of that department's kinds of work
// (`PLANT_CENTERS`) — the same `dept` and `center` a machine already carries,
// which the shift log's machine stops (machineWorkCentre in shifts.ts) read.
// A machine placed in a centre takes
// both from it, so a machine added on the screen is counted like the others.

import { SHOP_LABEL, SHOP_LINES, type ShopLine } from "./lines";

/** The departments machines stand in, in shop-floor order. */
export const PLANT_DEPTS = ["Cut", "Welding", "ShotBlast", "Painting"] as const;
export type PlantDept = (typeof PLANT_DEPTS)[number];

export const PLANT_DEPT_LABEL: Record<PlantDept, string> = {
  Cut: "Fabrication",
  Welding: "Welding",
  ShotBlast: "Shot blast",
  Painting: "Painting",
};

export function isPlantDept(x: unknown): x is PlantDept {
  return typeof x === "string" && (PLANT_DEPTS as readonly string[]).includes(x);
}

/** The kinds of work each department's centres do — the machine's `center`. */
export const PLANT_CENTERS: Record<PlantDept, readonly string[]> = {
  Cut: ["Cutting", "Tubes", "RollBlank", "Fins", "Bending"],
  Welding: ["Welding"],
  ShotBlast: ["Line"],
  Painting: ["Line"],
};

export const PLANT_CENTER_LABEL: Record<string, string> = {
  Cutting: "Laser / punch",
  Tubes: "Tube laser",
  RollBlank: "Roll blanking",
  Fins: "Fin folding",
  Bending: "Bending",
  Welding: "Welding",
  Line: "Line",
};

export function isPlantCenter(dept: PlantDept, center: string): boolean {
  return PLANT_CENTERS[dept].includes(center);
}

/** A code as the plant writes it: trimmed, upper case. Letters, digits, - _ .
 *  and / only, 1 to 20 of them — "" when it is not one. */
export function normalizePlantCode(raw: string): string {
  const code = raw.trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9._/-]{0,19}$/.test(code) ? code : "";
}

/** The shops a place or a machine works for, out of a CSV — known ones only, in the app's order. A machine serves a
 *  shop (the box shop "LV" makes the panels and the meter boxes alike), not a product line. */
export function parsePlantLines(csv: string | null | undefined): ShopLine[] {
  const set = new Set((csv ?? "").split(",").map((s) => s.trim()));
  return SHOP_LINES.filter((l) => set.has(l));
}

/** The lines as they are stored — "" when none is a line. */
export function serializePlantLines(lines: Iterable<string>): string {
  const set = new Set(lines);
  return SHOP_LINES.filter((l) => set.has(l)).join(",");
}

/** The lines as a person reads them. */
export function plantLinesLabel(csv: string | null | undefined): string {
  const lines = parsePlantLines(csv);
  return lines.length === SHOP_LINES.length ? "Both shops" : lines.map((l) => SHOP_LABEL[l]).join(", ");
}

/** A machine as the checks read it. */
export interface MachineFields {
  code: string;
  name: string;
  lines: string;
}

/** Why a machine's fields are refused — null when they hold. */
export function machineRefusal(f: MachineFields): string | null {
  if (!f.code) return "Enter the machine's code — the plant's asset code (B4-10): letters, digits, - and _, up to 20.";
  if (!f.name.trim()) return "Enter the machine's name.";
  if (!f.lines) return "Pick at least one line the machine works for.";
  return null;
}

/** Why a machine may not move to another department — null when it may: a
 *  machine with records (stops, output, its queue, sheets cut) keeps its
 *  department, so those records stay where they were counted. */
export function deptMoveRefusal(from: string, to: string, records: number): string | null {
  if (from === to || records === 0) return null;
  return `This machine has ${records} record(s) in ${from === "Cut" ? "Fabrication" : from} — it stays in that department. Put it in a work centre of ${from === "Cut" ? "Fabrication" : from}, or add a new machine.`;
}


/** How a centre's or a machine's place reads: "ATC · Laser & punch cutting". */
export function placeLabel(site: string | null | undefined, center: string | null | undefined): string {
  return [site, center].filter(Boolean).join(" · ") || "Not placed";
}
