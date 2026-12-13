import { z } from "zod";

// Record papers' checks on the rows under review (app/report/intakeActions.ts). Each row is typed field by field by the
// intake's own readers (logDraftOf / attDraftOf, lib/tracking/intake.ts); here only the lists' shape and size.

export const INTAKE_MAX_ROWS = 2000;
const ROWS = `At most ${INTAKE_MAX_ROWS} rows at once.`;
const list = z.array(z.unknown(), { error: "Not a review." });

/** The strip of the day's papers: the day. */
export const papersOfDaySchema = z.object({ day: z.string({ error: "Pick the day." }) });

/** The stage warnings: the production rows under review. */
export const stageChecksSchema = z.object({ log: list.max(INTAKE_MAX_ROWS, { error: ROWS }) });

/** The flags: the rows under review and the papers they came from. */
export const reviewRowsSchema = z.object({ log: list, att: list, files: list })
  .refine((r) => r.log.length + r.att.length <= INTAKE_MAX_ROWS, { error: ROWS });
