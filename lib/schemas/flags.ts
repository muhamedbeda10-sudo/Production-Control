import { z } from "zod";
import { isFlagKey, isFlagState, type FlagKey, type FlagState } from "@/lib/domain/flags";
import { formText } from "./common";

export const FLAG_NOTE_MAX = 300;

/** Admin → Feature flags, one flag (app/admin/flags/actions.ts): its state, the accounts it is on for ("1,2,3") and a note. */
export const featureFlagSchema = z.object({
  key: z.custom<FlagKey>(isFlagKey, { error: "There is no such flag — refresh the page." }),
  state: z.custom<FlagState>(isFlagState, { error: "Pick who the flag is on for." }),
  userIds: z.preprocess(
    (v) => String(v ?? "").split(",").filter(Boolean).map(Number),
    z.array(z.number().int().positive(), { error: "An account in the list is not valid — refresh the page." }),
  ),
  note: formText(FLAG_NOTE_MAX, `The note is longer than ${FLAG_NOTE_MAX} characters.`),
});
