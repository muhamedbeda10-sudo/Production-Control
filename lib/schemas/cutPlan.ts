import { z } from "zod";
import { formText, id } from "./common";

// The Machine plan's writes (app/cutplan/actions.ts).

/** Bring a plan in from Planning: its path there. */
export const bringInPlanSchema = z.object({ path: formText(1000).refine((p) => p.length > 0, { error: "Pick a plan." }) });

/** A plan on the machines. */
export const machinePlanSchema = z.object({ planId: id("Invalid plan.") });
