"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { FLAGS, FLAG_STATE_LABEL } from "@/lib/domain/flags";
import { featureFlagSchema } from "@/lib/schemas/flags";

// Admin → Feature flags (ADR 0031): the owner's alone. Every change is in Change history (the FeatureFlag trigger,
// the owner named as its actor).

/** Sets one flag: its state, the accounts it is on for (state "users") and a note. Answers the sentence to show. */
export const setFeatureFlag = action(featureFlagSchema, "owner", async ({ key, state, userIds: asked, note }, { user }) => {
  // only active accounts are kept (a closed one is not silently back on when it is opened again); the list is
  // kept when the state is not "users", for the next time
  const userIds = asked.length
    ? (await prisma.user.findMany({ where: { id: { in: asked }, active: true }, select: { id: true }, orderBy: { id: "asc" } })).map((u) => u.id)
    : [];
  if (state === "users" && !userIds.length) throw new UserError("Tick at least one account, or pick Owner only.");
  const data = { state, userIds, note, updatedBy: user.name };
  await prisma.featureFlag.upsert({ where: { key }, create: { key, ...data }, update: data });
  // a flag can change any screen and the menu: every page is read again
  revalidatePath("/", "layout");
  return `${FLAGS[key].label}: ${FLAG_STATE_LABEL[state]}.`;
}, "save the flag");
