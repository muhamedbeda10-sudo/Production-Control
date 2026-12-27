"use server";

import { action } from "@/lib/server/action";
import { saveUserPrefOf } from "@/lib/server/userPrefs";
import { movedOrders } from "@/lib/server/panel/moved";
import { userCan } from "@/lib/server/access";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { ordersLookSchema, userPrefSchema } from "@/lib/schemas/prefs";

/** Keep one of the signed-in person's view settings on their account. Any
 *  signed-in user may set their own; nothing else is touched. */
export const saveUserPref = action(userPrefSchema, "signedIn", async ({ key, value }, { user }) => {
  await saveUserPrefOf(user.id, key, value);
}, "save the setting");

/** What moved on the orders since the signed-in person last looked, over the lines they see; this look is kept on their
 *  own account and nothing else is touched. */
export const lookAtOrders = action(ordersLookSchema, "signedIn", async ({ seen }, { user }) => {
  return movedOrders(user.id, PRODUCT_LINES.filter((l) => userCan(user, "tracker.read", l)), seen);
}, "read what moved on the orders");
