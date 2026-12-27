import { z } from "zod";
import { isoDay } from "./common";

/** The day whose production is drawn as a tree, and the one shift asked for (#1398). */
export const dayTreeSchema = z.object({ day: isoDay("Pick a day."), shift: z.enum(["day", "night"]).optional() });
