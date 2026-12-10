"use server";

import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { userPrefMax, type UserPrefKey } from "@/lib/domain/userPrefs";
import { userPrefSchema } from "@/lib/schemas/prefs";

/** Keep one of the signed-in person's view settings on their account. Any
 *  signed-in user may set their own; nothing else is touched. */
export const saveUserPref = action(userPrefSchema, "signedIn", async ({ key, value }, { user }) => {
  const k = key as UserPrefKey;
  const v = value.slice(0, userPrefMax(k));
  await prisma.userPref.upsert({
    where: { userId_key: { userId: user.id, key: k } },
    create: { userId: user.id, key: k, value: v },
    update: { value: v },
  });
}, "save the setting");
