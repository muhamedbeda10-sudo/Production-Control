"use server";

import { userCan } from "@/lib/server/access";
import { action } from "@/lib/server/action";
import { getMoMaterial, knownMaterialList, setMoMaterial, voidMoMaterialEntry } from "@/lib/server/moMaterial";
import { noInput } from "@/lib/schemas/common";
import { moMaterialSchema, removeMaterialEntrySchema, setMoMaterialSchema } from "@/lib/schemas/material";

// The monthly Plan Tracker's 🧱: an order's BOM as last read and the material
// it actually took. Read by whom sees the Material tab or the 🧱; entering and
// removing need their keys as well (the access matrix: material.read / .enter /
// .remove, lib/domain/access.ts). Nothing here writes to the Daily log — the
// figures are the material's, not production.

/** The material codes to suggest when one not on the BOM is typed in: every
 *  code a BOM read or an entry has carried, with its name. */
export const materialCodesAction = action(noInput, { can: "material.read" }, () => knownMaterialList(), "read the material codes");

export const moMaterialAction = action(moMaterialSchema, { can: "material.read" }, async ({ mos, items }, { user }) => ({
  view: await getMoMaterial(mos, items.filter((i): i is string => typeof i === "string")),
  canEnter: userCan(user, "material.enter"),
  canRemove: userCan(user, "material.remove"),
}), "read the MO's material");

/** Set the material per unit of a component on one MO or every MO of a BOM.
 *  What is closed already keeps the material it closed with. */
export const setMoMaterialAction = action(setMoMaterialSchema, { can: "material.enter" }, async (form, { user }) => {
  const r = await setMoMaterial(form, user);
  return { mos: r.mos, changed: r.before.length, before: r.before };
}, "save the material");

export const removeMoMaterialEntryAction = action(removeMaterialEntrySchema, { can: "material.remove" }, async ({ id }, { user }) => {
  await voidMoMaterialEntry(id, user);
}, "remove the entry");
