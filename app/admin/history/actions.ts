"use server";

import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { restoreDeleted } from "@/lib/server/auditRestore";
import { restoreSchema } from "@/lib/schemas/history";

/** Put the row a line of the history deleted back — an admin's
 *  (lib/server/auditRestore.ts checks it, and that the row may come back). Answers what came back. */
export const restoreFromHistory = action(restoreSchema, "signedIn", async ({ auditId }) => {
  const r = await restoreDeleted(auditId);
  if (!r.ok) throw new UserError(r.error, r.forbidden ? "forbidden" : "invalid");
  return r.what;
}, "put the row back");
