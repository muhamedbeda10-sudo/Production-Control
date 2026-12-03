import "server-only";
import type { User } from "@prisma/client";
import { hasPerm } from "@/lib/server/auth";
import { aiImportsOn } from "@/lib/server/aiImports";
import { loadMasterOrdersOf } from "@/lib/server/loads";
import { isOnHold } from "@/lib/domain/hold";
import { DEPTS } from "@/lib/domain/constants";
import { ledgerPermKey } from "@/lib/domain/permissions";
import { lvPermKey } from "@/lib/domain/lv";
import { PHOTO_LV_STAGES, type PhotoLine, type PhotoOrder } from "@/lib/domain/photoOutput";

// What a photo's read is measured against (lib/domain/photoOutput.ts): the
// line's open orders, in the sheet's fill order, and the departments (the
// panels' stages) the person records — each behind its own key.

/** The departments (TR) or stages (LV) this person records. */
export function photoDeptsOf(user: User | null, line: PhotoLine = "TR"): string[] {
  // reading a photo into the records is the AI's import: off while imports are manual
  if (!user || !aiImportsOn()) return [];
  return line === "LV"
    ? PHOTO_LV_STAGES.filter((s) => hasPerm(user, lvPermKey(s)))
    : DEPTS.filter((d) => hasPerm(user, ledgerPermKey(d, "CF")));
}

/** The line's open orders, in the order its Plan Tracker fills them. */
export async function photoOrders(line: PhotoLine = "TR"): Promise<PhotoOrder[]> {
  // the line asked for, whichever line the screens show
  const orders = await loadMasterOrdersOf(line);
  return orders
    .filter((o) => o.status === "open")
    .map((o) => ({ mo: o.mo, bom: o.bom, kva: o.kva, required: o.planQty, onHold: isOnHold(o) }));
}
