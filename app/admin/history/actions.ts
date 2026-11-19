"use server";

import { restoreDeleted, type RestoreOutcome } from "@/lib/server/auditRestore";

/** Put the row a line of the history deleted back — an admin's
 *  (lib/server/auditRestore.ts checks it, and that the row may come back). */
export async function restoreFromHistory(auditId: number): Promise<RestoreOutcome> {
  return restoreDeleted(Number(auditId));
}
