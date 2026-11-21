import "server-only";
import type { User } from "@prisma/client";
import { hasPerm } from "@/lib/server/auth";
import { loadMasterOrdersOf } from "@/lib/server/loads";
import { isOnHold } from "@/lib/domain/hold";
import { DEPTS, type Dept } from "@/lib/domain/constants";
import { ledgerPermKey } from "@/lib/domain/permissions";
import type { PhotoOrder } from "@/lib/domain/photoOutput";

// What a photo's read is measured against (lib/domain/photoOutput.ts): the
// transformers' open orders, in the sheet's fill order, and the departments
// the person records — each behind its own key, as on its Floor page.

/** The transformer departments this person records (Fab, Weld, SHB, Paint). */
export function photoDeptsOf(user: User | null): Dept[] {
  return user ? DEPTS.filter((d) => hasPerm(user, ledgerPermKey(d, "CF"))) : [];
}

/** The open transformer orders, in the order the Plan Tracker lists them. */
export async function photoOrders(): Promise<PhotoOrder[]> {
  // the transformers' line whichever line the screens show
  const orders = await loadMasterOrdersOf("TR");
  return orders
    .filter((o) => o.status === "open")
    .map((o) => ({ mo: o.mo, bom: o.bom, kva: o.kva, required: o.planQty, onHold: isOnHold(o) }));
}
