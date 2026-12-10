import { z } from "zod";
import { id } from "./common";

// The monthly Plan Tracker's 🧱 (app/tracker/materialActions.ts): an order's material, read and entered.

const MAX_MOS = 200;
/** One MO, or every MO of a BOM: 1 to 200 codes, each 1 to 64 characters. */
const mos = (message: string) => z.array(z.string().trim().min(1).max(64), { error: message }).min(1, { error: message }).max(MAX_MOS, { error: message });

export const moMaterialSchema = z.object({ mos: mos("Pick an MO."), items: z.array(z.unknown(), { error: "Pick an MO." }).max(10, { error: "Pick an MO." }) });

const FILL = "Fill in the material.";
/** Set the material per unit of a component on one MO or every MO of a BOM: a figure per code changed (null clears
 *  it), and the names of materials typed in that are not on the BOM. */
export const setMoMaterialSchema = z.object({
  mos: mos(FILL),
  item: z.string({ error: FILL }),
  lines: z.array(z.unknown(), { error: FILL }).max(100, { error: FILL }).transform((ls) => ls.map((l) => {
    const o = (l && typeof l === "object" ? l : {}) as Record<string, unknown>;
    return { code: typeof o.code === "string" ? o.code.slice(0, 64) : "", value: typeof o.value === "number" ? o.value : null };
  })),
  names: z.unknown().optional().transform((n): Record<string, string> => (n && typeof n === "object"
    ? Object.fromEntries(Object.entries(n as Record<string, unknown>).slice(0, 100).filter((e): e is [string, string] => typeof e[1] === "string").map(([k, v]) => [k.slice(0, 64), v.slice(0, 120)]))
    : {})),
});

export const removeMaterialEntrySchema = z.object({ id: id("Pick an entry.") });
