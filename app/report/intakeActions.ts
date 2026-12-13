"use server";

import { revalidatePath } from "next/cache";
import { action, Refusal } from "@/lib/server/action";
import { UserError, userMessage } from "@/lib/server/errors";
import { intakeStageWarnings, papersOfDay } from "@/lib/server/tracking";
import { paperDrafts, paperRowFlags, recordPaperRows, sealedPapers } from "@/lib/server/paperIntake";
import { logDraftOf } from "@/lib/tracking/intake";
import { papersOfDaySchema, reviewRowsSchema, stageChecksSchema } from "@/lib/schemas/intake";

// Record papers' review and Confirm (components/report/ReportIntake.tsx): the checks and the recording are the one path
// of lib/server/paperIntake.ts (the assistant's card records through it too, ADR 0061). A Confirm refused for its
// flagged rows answers the flags beside the sentence (`detail`, ADR 0035), so the review marks those rows.

/** The strip at the top of Record papers (Beda 09-12 15:26, D208): every paper the day expects, recorded or not. */
export const expectedPapersOf = action(papersOfDaySchema, { can: "papers.record" }, async ({ day }) => papersOfDay(day), "read the day's papers");

/** The stage checks of the rows under review (Beda 09-12 15:25, D208): a row ahead of the stage before it needs a reason
 *  (#401); more than the plan needs is a warning only. */
export const stageChecks = action(stageChecksSchema, { can: "papers.record" }, async ({ log }) => intakeStageWarnings(log.map(logDraftOf)), "check the stages");

/** The rows under review flagged again after an edit: already recorded, a possible re-read, twice in the review, or
 *  their paper recorded before (the same check Confirm makes). */
export const duplicateChecks = action(reviewRowsSchema, { can: "papers.record" }, async (input, { user }) => {
  const files = sealedPapers(input.files, user.id), { log, att } = paperDrafts(input, files);
  return paperRowFlags(log, att, files);
}, "check the rows");

/** A Confirm that failed on the server: the review stays on screen with its rows, and Confirm again records them once
 *  (every check runs again). A refusal (UserError) is said as it is. */
const KEPT = " Your rows are still here: press Confirm again.";
const rowsKept = (e: unknown): never => {
  if (e instanceof UserError) throw e;
  throw new UserError(`${userMessage(e, "record the papers")}${KEPT}`, "error");
};

export const recordIntake = action(reviewRowsSchema, { can: "papers.record" }, async (input, { user }) => {
  const files = sealedPapers(input.files, user.id);
  const out = await recordPaperRows({ ...paperDrafts(input, files), files }, user, { retry: KEPT }).catch(rowsKept);
  if (!(out instanceof Refusal)) revalidatePath("/tracker"); // the Plan Tracker reads the same count
  return out;
}, "record the papers");
