"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/server/auth";
import { canTypeAtt } from "@/lib/server/attTyping";
import { saveNoProduction } from "@/lib/server/zeroPapers";
import { factoryNow } from "@/lib/tracking/intake";
import { noProductionIssue, type NoProductionTick } from "@/lib/tracking/zeroPapers";
import { userMessage } from "@/lib/server/errors";

// The Shifts page's "No production" tick (#269): a department's shift with nothing made, written as the engine's Zero
// Papers row (untick: voided). The right is the one typing that department's attendance needs.

export async function tickNoProduction(input: NoProductionTick): Promise<{ ok: true; changed: boolean } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
  const issue = noProductionIssue(input ?? {}, factoryNow(new Date()));
  if (issue) return { ok: false, error: issue };
  const t: NoProductionTick = { date: input.date, shift: input.shift, dept: input.dept.trim(), on: input.on === true };
  if (!canTypeAtt(user, t.dept)) return { ok: false, error: `You do not record ${t.dept} — ask the admin.` };
  try {
    const res = await saveNoProduction(t, { id: user.id, name: user.name ?? user.email ?? null });
    if ("error" in res) return { ok: false, error: res.error };
    for (const p of ["/shifts", "/tracker", "/"]) revalidatePath(p);
    return { ok: true, changed: res.changed };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the no-production mark") };
  }
}
