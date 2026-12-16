"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { markPaperReviewed, reviewLogChange, saveLogChange, trackingInputs } from "@/lib/server/tracking";
import { fixPicksInForce } from "@/lib/server/intakeVocab";
import { fixLines } from "@/lib/server/paperRights";
import { noInput } from "@/lib/schemas/common";
import { markReviewedSchema, reviewLogSchema, saveLogSchema, turnPaperSchema } from "@/lib/schemas/log";
import { turnRecordingPaper } from "@/lib/server/paperIntake";

// Fix / void on the Log (H4): never deletes. Review first (the MOs whose figures move), then Confirm, refused when the
// inputs moved since the review. The right: the matrix's papers.fix (the one that records papers, report.record), each row on a line
// whose Plan Tracker the person sees (fixLines, #635).

const NO_INPUTS = "The report has no inputs yet.";

/** The review of a change: the MOs whose figures move and the rows flagged; `at` is what Confirm sends back. */
export const reviewLog = action(reviewLogSchema, { can: "papers.fix" }, async ({ change }, { user }) => {
  const r = await reviewLogChange(change, fixLines(user));
  if (!r) throw new UserError(NO_INPUTS);
  if ("error" in r) throw new UserError(r.error);
  return r;
}, "review the change");

export const saveLog = action(saveLogSchema, { can: "papers.fix" }, async ({ change, at, reason }, { user }) => {
  const r = await saveLogChange(change, at, { id: user.id, name: user.name ?? user.email ?? null }, reason, fixLines(user));
  if ("stale" in r) throw new UserError("Something was recorded since the review: review it again.", "stale");
  if ("error" in r) throw new UserError(r.error);
  revalidatePath("/log");
  revalidatePath("/tracker");
  return r.rows;
}, "save the change");

/** The lists a fix picks from (#904): stages, machines, the open orders by line, the parts by line and by parts map. */
export const fixVocab = action(noInput, { can: "papers.fix" }, async () => {
  const inp = await trackingInputs();
  if (!inp) throw new UserError(NO_INPUTS);
  return fixPicksInForce(inp);
}, "read the lists");

/** A paper's review mark (#931): who looked at all its rows and when; moves no figure, kept in Change history. */
export const markReviewed = action(markReviewedSchema, { can: "papers.fix" }, async ({ recording, on }, { user }) => {
  if (!(await markPaperReviewed(recording, on, { id: user.id, name: user.name ?? user.email ?? null }))) throw new UserError("This paper is no longer recorded: refresh the page.");
  revalidatePath("/log");
  return on;
}, "mark the paper reviewed");

/** A kept photo's turn, saved from the viewer's Turn button so it opens upright next time, on every screen (#930). */
export const turnPaper = action(turnPaperSchema, { can: "papers.fix" }, async ({ recording, index, name, turn }, { user }) =>
  turnRecordingPaper(recording, index, name, turn, user), "keep the paper's turn");
