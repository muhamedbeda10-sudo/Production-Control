import { z } from "zod";
import { isUserPrefKey } from "@/lib/domain/userPrefs";

/** One of the person's own view settings (app/prefs/actions.ts): a key the app keeps, and its text. */
export const userPrefSchema = z.object({
  key: z.string().refine(isUserPrefKey, { error: "Unknown setting." }),
  value: z.preprocess((v) => (v == null ? "" : String(v)), z.string()),
});

/** The person's look at the orders: `seen` = they said they have seen what moved (app/prefs/actions.ts). */
export const ordersLookSchema = z.object({ seen: z.boolean() });
