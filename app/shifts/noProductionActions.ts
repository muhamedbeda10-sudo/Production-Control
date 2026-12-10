"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { canTypeAtt } from "@/lib/server/attTyping";
import { UserError } from "@/lib/server/errors";
import { saveNoProduction } from "@/lib/server/zeroPapers";
import { factoryNow } from "@/lib/tracking/intake";
import { noProductionIssue } from "@/lib/tracking/zeroPapers";
import { noProductionSchema } from "@/lib/schemas/shifts";

// The Shifts page's "No production" tick (#269): a department's shift with nothing made, written as the engine's Zero
// Papers row (untick: voided). The right is the one typing that department's attendance needs.

export const tickNoProduction = action(noProductionSchema, "signedIn", async (t, { user }) => {
  const issue = noProductionIssue(t, factoryNow(new Date()));
  if (issue) throw new UserError(issue);
  if (!canTypeAtt(user, t.dept)) throw new UserError(`You do not record ${t.dept} — ask the admin.`, "forbidden");
  const res = await saveNoProduction(t, { id: user.id, name: user.name ?? user.email ?? null });
  if ("error" in res) throw new UserError(res.error);
  for (const p of ["/shifts", "/tracker", "/"]) revalidatePath(p);
  return res.changed;
}, "save the no-production mark");
