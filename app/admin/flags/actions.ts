"use server";

import { action } from "@/lib/server/action";
import { saveFeatureFlag } from "@/lib/server/flags";
import { featureFlagSchema } from "@/lib/schemas/flags";

// Admin → Feature flags (ADR 0031): the owner's alone. Every change is in Change history (the FeatureFlag trigger,
// the owner named as its actor); the write is lib/server/flags.ts, which the owner's card through the API calls too.

/** Sets one flag: its state, the accounts it is on for (state "users") and a note. Answers the sentence to show. */
export const setFeatureFlag = action(featureFlagSchema, { can: "flags.manage" }, async (input, { user }) => saveFeatureFlag(user, input), "save the flag");
