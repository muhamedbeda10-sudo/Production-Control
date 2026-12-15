"use server";

import { action } from "@/lib/server/action";
import { saveUserPrefOf } from "@/lib/server/userPrefs";
import { userPrefSchema } from "@/lib/schemas/prefs";

/** Keep one of the signed-in person's view settings on their account. Any
 *  signed-in user may set their own; nothing else is touched. */
export const saveUserPref = action(userPrefSchema, "signedIn", async ({ key, value }, { user }) => {
  await saveUserPrefOf(user.id, key, value);
}, "save the setting");
