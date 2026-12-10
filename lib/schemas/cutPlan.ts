import { z } from "zod";
import { id } from "./common";

// The Machine plan's writes (app/cutplan/actions.ts).

/** Bring a plan in from Planning: its path there. */
export const bringInPlanSchema = z.object({ path: z.preprocess((v) => v ?? "", z.string().trim().min(1, { error: "Pick a plan." })) });

/** A plan on the machines. */
export const machinePlanSchema = z.object({ planId: id("Invalid plan.") });
