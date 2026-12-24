"use server";

import { userCan } from "@/lib/server/access";
import { action } from "@/lib/server/action";
import { refreshFigures } from "@/lib/server/refresh";
import { UserError } from "@/lib/server/errors";
import { closePhotoOf, markPaperReviewed, reviewLogChange, saveLogChange, trackingInputs } from "@/lib/server/tracking";
import { acceptFindings, sayRowRight, putBackFindings } from "@/lib/server/dataQuality";
import { fixPicksInForce } from "@/lib/server/intakeVocab";
import { fixLines } from "@/lib/server/paperRights";
import { noInput } from "@/lib/schemas/common";
import { acceptFindingsSchema, addPaperAttSchema, closePhotoSchema, markReviewedSchema, putBackFindingsSchema, rowRightSchema, reviewLogSchema, reviewTypedSchema, saveLogSchema, saveTypedSchema, turnPaperSchema } from "@/lib/schemas/log";
import { addPaperAttendance, recordTypedRows, reviewTypedRows, turnRecordingPaper } from "@/lib/server/paperIntake";
import { logDraftOf } from "@/lib/tracking/intake";

// Fix / void on the Log (H4): never deletes. Review first (the MOs whose figures move), then Confirm, refused when the
// inputs moved since the review. The right: the matrix's papers.fix (the one that records papers, report.record), each row on a line
// whose Plan Tracker the person sees (fixLines, #635).

const NO_INPUTS = "The report has no inputs yet.";

/** A change refused; one whose row moved meanwhile also reads the page again, so the row stands as it is now (#1291). */
function refused(r: { error: string; moved?: boolean }): never {
  if (r.moved) refreshFigures();
  throw new UserError(r.error);
}

/** The review of a change: the MOs whose figures move and the rows flagged; `at` is what Confirm sends back. */
export const reviewLog = action(reviewLogSchema, { can: "papers.fix" }, async ({ change }, { user }) => {
  const r = await reviewLogChange(change, fixLines(user));
  if (!r) throw new UserError(NO_INPUTS);
  if ("error" in r) refused(r);
  return r;
}, "review the change");

export const saveLog = action(saveLogSchema, { can: "papers.fix" }, async ({ change, at, reason }, { user }) => {
  const r = await saveLogChange(change, at, { id: user.id, name: user.name ?? user.email ?? null }, reason, fixLines(user));
  if ("stale" in r) throw new UserError("Something was recorded since the review: review it again.", "stale");
  if ("error" in r) refused(r);
  refreshFigures();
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
  refreshFigures();
  return on;
}, "mark the paper reviewed");

/** A kept photo's turn, saved from the viewer's Turn button so it opens upright next time, on every screen (#930). */
export const turnPaper = action(turnPaperSchema, { can: "papers.fix" }, async ({ recording, index, name, turn }, { user }) =>
  turnRecordingPaper(recording, index, name, turn, user), "keep the paper's turn");

/** Rows typed on the Log (#941, Beda 16-12): read as a paper's rows (never sure-marked "hard to read"), no paper. */
const draftsOf = (rows: readonly Record<string, unknown>[]) => rows.map((r) => logDraftOf({ ...r, file: -1 }));

/** The review of rows typed on the Log: the MOs that move, the rows flagged, each row's words. */
export const reviewTyped = action(reviewTypedSchema, { can: "papers.record" }, async ({ rows }, { user }) => reviewTypedRows(draftsOf(rows), user), "review the rows");

/** Rows typed on the Log saved as reviewed, into the open paper's recording when one is open. */
export const saveTyped = action(saveTypedSchema, { can: "papers.record" }, async ({ rows, at, anyway, into }, { user }) => {
  const r = await recordTypedRows(draftsOf(rows), anyway, at, into, user);
  refreshFigures();
  return r;
}, "save the rows");

/** Attendance rows typed on Log › Attendance (Beda 16-12): the open paper's own rows, else a typed recording's. */
export const addPaperAtt = action(addPaperAttSchema, { can: "papers.record" }, async ({ recording, rows }, { user }) => {
  const r = await addPaperAttendance(rows, recording, user);
  refreshFigures();
  return r;
}, "add the attendance row");

/** Data quality findings that will not be fixed, off the list with their reason (#1254). */
export const acceptQuality = action(acceptFindingsSchema, { can: "quality.accept" }, async ({ marks, reason }, { user }) => {
  const n = await acceptFindings(marks, reason, user.name ?? user.email ?? null);
  refreshFigures();
  return n;
}, "accept the findings");

/** A row is right as recorded, its unusual quantity (#1257) or its hard reading (#1270): that reason asks no more. */
export const rowRight = action(rowRightSchema, { can: "quality.accept" }, async ({ id, say }, { user }) => {
  await sayRowRight(id, say, user.name ?? user.email ?? null);
  const closed = userCan(user, "papers.fix") ? await closePhotoOf(id, { id: user.id, name: user.name ?? user.email ?? null }) : null;
  refreshFigures();
  return { closed };
}, "keep the row as right");

/** A row that asked was fixed: its photo is reviewed when nothing on it asks any more (R011). */
export const closePhoto = action(closePhotoSchema, { can: "papers.fix" }, async ({ id }, { user }) => {
  const closed = await closePhotoOf(id, { id: user.id, name: user.name ?? user.email ?? null });
  if (closed !== null) refreshFigures();
  return { closed };
}, "mark the photo reviewed");

/** Accepted findings back on the list. */
export const putBackQuality = action(putBackFindingsSchema, { can: "quality.accept" }, async ({ marks }) => {
  const n = await putBackFindings(marks);
  refreshFigures();
  return n;
}, "put the findings back");
