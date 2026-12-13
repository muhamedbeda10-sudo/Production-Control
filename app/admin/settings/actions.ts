"use server";

import { action } from "@/lib/server/action";
import { saveShiftHours as writeShiftHours } from "@/lib/server/settings";
import { shiftHoursSchema } from "@/lib/schemas/settings";

// Plant-wide settings: the switches on the Settings row (id 1), which also carries the lead times and capacity
// defaults. The write is lib/server/settings.ts and the gate the matrix's settings.shiftHours (the card through the API
// has both too, ADR 0080).

/** The hours the plant's two shifts and the "+OT" button are worth: the planner's to set. */
export const saveShiftHours = action(shiftHoursSchema, { can: "settings.shiftHours" }, writeShiftHours, "save the shift hours");
