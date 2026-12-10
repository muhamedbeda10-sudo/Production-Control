"use server";

import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { userPrefMax } from "@/lib/domain/userPrefs";
import { userPrefSchema } from "@/lib/schemas/prefs";

/** Keep one of the signed-in person's view settings on their account. Any
 *  signed-in user may set their own; nothing else is touched. */
export const saveUserPref = action(userPrefSchema, "signedIn", async ({ key, value }, { user }) => {
  const v = value.slice(0, userPrefMax(key));
  await prisma.userPref.upsert({
    where: { userId_key: { userId: user.id, key } },
    create: { userId: user.id, key, value: v },
    update: { value: v },
  });
}, "save the setting");
