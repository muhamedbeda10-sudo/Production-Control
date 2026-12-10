"use server";

import type { User } from "@prisma/client";
import { getCurrentUser, hasPerm, hiddenTabsOf, requirePerm } from "@/lib/server/auth";
import { seesMaterial } from "@/lib/domain/tabs";
import { MATERIAL_ACTUAL_PERM, MATERIAL_REMOVE_PERM } from "@/lib/domain/permissions";
import { userMessage } from "@/lib/server/errors";
import { getMoMaterial, knownMaterialList, setMoMaterial, voidMoMaterialEntry, type MoMaterialFigureBefore, type MoMaterialView } from "@/lib/server/moMaterial";

// The monthly Plan Tracker's 🧱: an order's BOM as last read and the material
// it actually took. Anyone signed in reads it; entering needs "Material —
// actual". Nothing here writes to the Daily log — the figures are the
// material's, not production.

type Fail = { ok: false; error: string };

/** The material reads follow the screens: an account that sees neither the Material tab nor the Plan
 *  Tracker's 🧱 reads no material here either, as with the search (audit SEC-11; lib/domain/tabs.ts seesMaterial). */
const NO_MATERIAL = "The material is not opened for this account — ask the owner.";
const seesMaterialOf = (user: User): boolean => seesMaterial(hiddenTabsOf(user));

const MAX_MOS = 200;

function cleanMos(mos: unknown): string[] | null {
  if (!Array.isArray(mos) || mos.length === 0 || mos.length > MAX_MOS) return null;
  const out = mos.filter((m): m is string => typeof m === "string").map((m) => m.trim()).filter((m) => m.length > 0 && m.length <= 64);
  return out.length === mos.length ? out : null;
}

function cleanNames(names: unknown): Record<string, string> {
  if (!names || typeof names !== "object") return {};
  return Object.fromEntries(Object.entries(names as Record<string, unknown>).slice(0, 100).filter((e): e is [string, string] => typeof e[1] === "string").map(([k, v]) => [k.slice(0, 64), v.slice(0, 120)]));
}

/** The material codes to suggest when one not on the BOM is typed in: every
 *  code a BOM read or an entry has carried, with its name. */
export async function materialCodesAction(): Promise<{ ok: true; codes: { code: string; name: string }[] } | Fail> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in again." };
  if (!seesMaterialOf(user)) return { ok: false, error: NO_MATERIAL };
  try {
    return { ok: true, codes: await knownMaterialList() };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the material codes") };
  }
}

export async function moMaterialAction(mos: string[], items: string[]): Promise<{ ok: true; view: MoMaterialView; canEnter: boolean; canRemove: boolean } | Fail> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in again." };
  if (!seesMaterialOf(user)) return { ok: false, error: NO_MATERIAL };
  const list = cleanMos(mos);
  if (!list || !Array.isArray(items) || items.length > 10) return { ok: false, error: "Pick an MO." };
  try {
    const view = await getMoMaterial(list, items.filter((i): i is string => typeof i === "string"));
    return { ok: true, view, canEnter: hasPerm(user, MATERIAL_ACTUAL_PERM), canRemove: hasPerm(user, MATERIAL_REMOVE_PERM) };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the MO's material") };
  }
}

export interface MoMaterialForm {
  /** One MO, or every MO of a BOM — each takes the same figures. */
  mos: string[];
  item: string;
  /** The codes changed: a figure per unit, or null to clear it. */
  lines: { code: string; value: number | null }[];
  /** Names of materials typed in that are not on the BOM, by code. */
  names?: Record<string, string>;
}

/** Set the material per unit of a component on one MO or every MO of a BOM.
 *  What is closed already keeps the material it closed with. */
export async function setMoMaterialAction(form: MoMaterialForm): Promise<{ ok: true; mos: string[]; changed: number; before: MoMaterialFigureBefore[] } | Fail> {
  const guard = await requirePerm(MATERIAL_ACTUAL_PERM);
  if (guard.error || !guard.user) return { ok: false, error: guard.error ?? "Sign in again." };
  if (!seesMaterialOf(guard.user)) return { ok: false, error: NO_MATERIAL };
  const mos = cleanMos(form?.mos);
  const lines = Array.isArray(form?.lines) && form.lines.length <= 100
    ? form.lines.map((l) => ({ code: typeof l?.code === "string" ? l.code.slice(0, 64) : "", value: typeof l?.value === "number" ? l.value : null }))
    : null;
  if (!mos || !lines || typeof form.item !== "string") return { ok: false, error: "Fill in the material." };
  try {
    const r = await setMoMaterial({ mos, item: form.item, lines, names: cleanNames(form.names) }, guard.user);
    return { ok: true, mos: r.mos, changed: r.before.length, before: r.before };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the material") };
  }
}

export async function removeMoMaterialEntryAction(id: number): Promise<{ ok: true } | Fail> {
  const guard = await requirePerm(MATERIAL_REMOVE_PERM);
  if (guard.error || !guard.user) return { ok: false, error: guard.error ?? "Sign in again." };
  if (!seesMaterialOf(guard.user)) return { ok: false, error: NO_MATERIAL };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Pick an entry." };
  try {
    await voidMoMaterialEntry(id, guard.user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "remove the entry") };
  }
}
