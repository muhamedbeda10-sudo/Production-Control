import type { User } from "@prisma/client";
import { hasPerm } from "./auth";
import { linePermKey } from "@/lib/domain/permissions";
import { canEditOrder, type OrderEditRights } from "@/lib/domain/registryView";

// Which parts of "Edit order" (components/OrderEditModal.tsx) an account may
// change — the one place an order's data is edited, on both lines:
//
//   all        — an admin: every field, the MO included.
//   qty        — an admin, or the line's order-quantity key: the Required quantity.
//   specs      — a transformer's Fins / RAL / CRC / SFM: an admin, or the order-quantity key.
//   components — which components a transformer needs: the components key.
//   odoo       — the Closed (Odoo) quantities: the line's Close-out key.
//
// The components and the Closed quantities follow the account's ticks, an
// admin's too (hasPerm) — the same keys that open them on the tracker's menu
// and on the Closing page; an admin's Edit order always held the rest.

/** The parts of the order form open to `user` on an order of `line`. */
export function orderEditRights(user: User, line: string): OrderEditRights {
  const tr = line !== "LV";
  const admin = user.isAdmin;
  return {
    all: admin,
    qty: admin || hasPerm(user, linePermKey(line, "qty")),
    specs: tr && (admin || hasPerm(user, "tracker.qty")),
    components: tr && hasPerm(user, "tracker.components"),
    odoo: hasPerm(user, linePermKey(line, "closeout")),
  };
}

/** May `user` open "Edit order" on an order of `line` at all? */
export const mayEditOrders = (user: User | null | undefined, line: string): boolean => !!user && canEditOrder(orderEditRights(user, line));
