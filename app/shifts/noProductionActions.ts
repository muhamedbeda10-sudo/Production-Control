"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { assertMayTickNoProduction, saveNoProduction } from "@/lib/server/zeroPapers";
import { noProductionSchema } from "@/lib/schemas/shifts";

// The Shifts page's "No production" tick (#269): a department's shift with nothing made, written as the engine's Zero
// Papers row (untick: voided). The right is the one typing that department's attendance needs.

export const tickNoProduction = action(noProductionSchema, "signedIn", async (t, { user }) => {
  assertMayTickNoProduction(user, t, new Date());
  const res = await saveNoProduction(t, { id: user.id, name: user.name ?? user.email ?? null });
  if ("error" in res) throw new UserError(res.error);
  for (const p of ["/shifts", "/tracker", "/"]) revalidatePath(p);
  return res.changed;
}, "save the no-production mark");
