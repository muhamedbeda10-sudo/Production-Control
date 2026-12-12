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

/** A plan code out of a form field: "" when blank, null when it is not a code. */
export function readPlanCode(raw: string): string | null {
  if (raw.trim() === "") return "";
  return normalizePlantCode(raw) || null;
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

/** A figure out of a form field, to `decimals`: null when blank, NaN when it is not one in 0 < n ≤ max (rounded
 *  first: a figure that rounds to 0 is none). */
function readBounded(raw: string, max: number, decimals: number): number | null {
  const s = raw.trim().replace(",", ".");
  if (s === "") return null;
  const n = Math.round(Number(s) * 10 ** decimals) / 10 ** decimals;
  return Number.isFinite(n) && n > 0 && n <= max ? n : NaN;
}

/** A thickness in mm out of a form field: null when blank, NaN when it is not
 *  a thickness (0 < t ≤ 100). */
export const readThickness = (raw: string): number | null => readBounded(raw, 100, 2);

/** The highest speed setting Plant setup takes: the database's check holds the same. */
export const MAX_SPEED_PCT = 200;
/** A machine's cutting speed setting out of a form field, in % of its parameter speed (#493, ADR 0057): null when
 *  blank (= 100), NaN when it is not a setting (0 < p ≤ 200). */
export const readSpeedPct = (raw: string): number | null => readBounded(raw.trim().replace(/%$/, ""), MAX_SPEED_PCT, 1);

/** The most minutes a sheet's handling may be: the database's check holds the same. */
export const MAX_HANDLING_MIN = 120;
/** A laser's handling time out of a form field, in minutes a 1220 x 2440 sheet (#526, ADR 0068): null when blank (none),
 *  NaN when it is not a time (0 < m ≤ 120). */
export const readHandlingMin = (raw: string): number | null => readBounded(raw, MAX_HANDLING_MIN, 1);

/** Why a thickness range is refused — null when it holds. */
export function thicknessRefusal(min: number | null, max: number | null): string | null {
  if (Number.isNaN(min) || Number.isNaN(max)) return "A thickness is a number of mm above 0 (up to 100).";
  if (min !== null && max !== null && min > max) return "The thinnest it cuts cannot be more than the thickest.";
  return null;
}

/** A machine as the checks read it. */
export interface MachineFields {
  code: string;
  name: string;
  /** "" = none; null = typed but not a code. */
  planCode: string | null;
  thkMinMm: number | null;
  thkMaxMm: number | null;
  /** null = none typed (100 %); NaN = typed but not a setting. */
  cutSpeedPct: number | null;
  /** null = none typed; NaN = typed but not a time. */
  handlingMinPerSheet: number | null;
  lines: string;
}

/** Why a machine's fields are refused — null when they hold. */
export function machineRefusal(f: MachineFields): string | null {
  if (!f.code) return "Enter the machine's code — the plant's asset code (B4-10): letters, digits, - and _, up to 20.";
  if (!f.name.trim()) return "Enter the machine's name.";
  if (f.planCode === null) return "The plan code is letters, digits, - and _, up to 20 (BOD1).";
  if (!f.lines) return "Pick at least one line the machine works for.";
  if (Number.isNaN(f.cutSpeedPct)) return "The cutting speed is a percentage above 0 (up to 200); leave it blank for 100.";
  if (Number.isNaN(f.handlingMinPerSheet)) return `The handling time is minutes a sheet above 0 (up to ${MAX_HANDLING_MIN}); leave it blank for none.`;
  return thicknessRefusal(f.thkMinMm, f.thkMaxMm);
}

/** Why a machine may not move to another department — null when it may: a
 *  machine with records (stops, output, its queue, sheets cut) keeps its
 *  department, so those records stay where they were counted. */
export function deptMoveRefusal(from: string, to: string, records: number): string | null {
  if (from === to || records === 0) return null;
  return `This machine has ${records} record(s) in ${from === "Cut" ? "Fabrication" : from} — it stays in that department. Put it in a work centre of ${from === "Cut" ? "Fabrication" : from}, or add a new machine.`;
}

/** One worker of a machine's crew as a save sends it. */
export interface CrewPick {
  workerId: number;
  main: boolean;
}

/** The crew out of the form's JSON — null when it cannot be read. A worker
 *  listed twice counts once (main if either says so). */
export function parseCrew(json: string): CrewPick[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json || "[]");
  } catch {
    return null;
  }
  if (!Array.isArray(raw) || raw.length > 500) return null;
  const byWorker = new Map<number, boolean>();
  for (const r of raw as Record<string, unknown>[]) {
    const id = Number(r?.workerId);
    if (!Number.isInteger(id) || id <= 0) return null;
    byWorker.set(id, (byWorker.get(id) ?? false) || r?.main === true);
  }
  return [...byWorker].map(([workerId, main]) => ({ workerId, main }));
}

/** How a centre's or a machine's place reads: "ATC · Laser & punch cutting". */
export function placeLabel(site: string | null | undefined, center: string | null | undefined): string {
  return [site, center].filter(Boolean).join(" · ") || "Not placed";
}
