import { z } from "zod";
import { isoDay } from "./common";

/** One paper of the day, to stand beside its tree (#1400). */
export const dayPaperSchema = z.object({ recording: z.number().int().positive() });
/** The day whose production is drawn as a tree, and the one shift asked for (#1398). */
export const dayTreeSchema = z.object({ day: isoDay("Pick a day."), shift: z.enum(["day", "night"]).optional() });
