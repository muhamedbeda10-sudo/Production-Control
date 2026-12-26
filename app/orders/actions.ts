"use server";

import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { saveDelayReasons } from "@/lib/server/managementReport";
import { refreshFigures } from "@/lib/server/refresh";
import { delayReasonsSchema } from "@/lib/schemas/managementReport";

// The new Orders page's one write (ADR 0134): why the picked late orders are late, one reason of the fixed list for all
// of them, a note each. Right: report.delays.

export const saveDelayReasonsAction = action(delayReasonsSchema, { can: "report.delays" }, async (n, { user }) => {
  const res = await saveDelayReasons(n, { id: user.id, name: user.name ?? user.email ?? null });
  if ("error" in res) throw new UserError(res.error);
  refreshFigures();
  return res;
}, "save the delay reason");
