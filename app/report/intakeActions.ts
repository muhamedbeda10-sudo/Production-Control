"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { User } from "@prisma/client";
import { action, refuse } from "@/lib/server/action";
import { intakeStageWarnings, papersOfDay, recordPapers, reviewPaperFlags, trackingInputs } from "@/lib/server/tracking";
import { paperUrl } from "@/lib/server/uploads";
import { UserError, userMessage } from "@/lib/server/errors";
import { sealedFileRef } from "@/lib/server/importFiles";
import { aheadStops, attCells, attDraftOf, attIssues, factoryNow, intakeVocab, logCells, logDraftOf, logIssues } from "@/lib/tracking/intake";
import { namesOrder } from "@/lib/tracking/paperChecks";
import { recordLines } from "@/lib/server/paperRights";
import { moLines, paperRowLine } from "@/lib/tracking/paperLine";
import { INTAKE_MAX_ROWS as MAX_ROWS, papersOfDaySchema, reviewRowsSchema, stageChecksSchema } from "@/lib/schemas/intake";

// Confirm on the production report's AI review (components/report/ReportIntake.tsx): the rows the person checked are
// recorded as Log / Attendance rows of the engine's inputs (TrackRow, origin "app"), and every report screen is
// recomputed from them. Every row is typed and checked again here (audit AI-5); the duplicate check runs again inside
// the recording's transaction, under the tracking lock (LOG-8): a flagged row is recorded only when the person ticked
// "record anyway" on that row (LOG-1), and a department's attendance already recorded is replaced, never added to (LOG-3).
// A Confirm refused for its flagged rows answers the flags beside the sentence (`detail`, ADR 0035), so the review
// marks those rows.

const MAX_FILES = 20;

/** The strip at the top of Read papers (Beda 09-12 15:26, D208): every paper the day expects, recorded or not. */
export const expectedPapersOf = action(papersOfDaySchema, { can: "papers.record" }, async ({ day }) => papersOfDay(day), "read the day's papers");

/** The stage checks of the rows under review (Beda 09-12 15:25, D208): a row ahead of the stage before it needs a reason
 *  (#401); more than the plan needs is a warning only. */
export const stageChecks = action(stageChecksSchema, { can: "papers.record" }, async ({ log }) => intakeStageWarnings(log.map(logDraftOf)), "check the stages");

type Files = { sha256: string; name: string; size: number }[];
/** The papers named by the review: a file is named by its hash only when the read route hashed it for this person (its
 *  seal, audit SEC-10); else the rows are recorded as typed, with no paper named. */
const filesOf = (x: unknown, userId: number): Files => (Array.isArray(x) ? x.slice(0, MAX_FILES) : []).map((f) => {
  const o = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
  return { sha256: sealedFileRef(o, userId)?.sha256 ?? "", name: typeof o.name === "string" ? o.name.slice(0, 200) : "", size: Number.isFinite(o.size) ? Math.max(0, Math.floor(o.size as number)) : 0 };
});
/** The rows as the server takes them: typed field by field, a paper index only when it names one of the papers. */
function rowsOf(input: { log?: unknown; att?: unknown }, files: Files) {
  const fileIn = <T extends { file: number }>(r: T): T => (r.file < files.length ? r : { ...r, file: -1 });
  const log = (Array.isArray(input.log) ? input.log : []).slice(0, MAX_ROWS + 1).map((x) => fileIn(logDraftOf(x)));
  const att = (Array.isArray(input.att) ? input.att : []).slice(0, MAX_ROWS + 1).map((x) => fileIn(attDraftOf(x)));
  return { log, att };
}
const nameOf = (files: Files, i: number) => (i < 0 ? "" : files[i]?.name || "an uploaded file");

/** The rows under review flagged again after an edit: already recorded, a possible re-read, twice in the review, or
 *  their paper recorded before (the same check Confirm makes). */
export const duplicateChecks = action(reviewRowsSchema, { can: "papers.record" }, async (input, { user }) => {
  const files = filesOf(input.files, user.id), { log, att } = rowsOf(input, files);
  return reviewPaperFlags({
    log: log.map((r) => ({ cells: logCells(r, ""), file: r.file, anyway: false })),
    att: att.map((r) => ({ cells: attCells(r, ""), file: r.file, anyway: false })),
    hashes: files.map((f) => f.sha256),
  });
}, "check the rows");

/** A Confirm that failed on the server: the review stays on screen with its rows, and Confirm again records them once
 *  (every check runs again). A refusal (UserError) is said as it is. */
const rowsKept = (e: unknown): never => {
  if (e instanceof UserError) throw e;
  throw new UserError(`${userMessage(e, "record the papers")} Your rows are still here: press Confirm again.`, "error");
};

export const recordIntake = action(reviewRowsSchema, { can: "papers.record" }, (input, { user }) => recordReview(input, user).catch(rowsKept), "record the papers");

async function recordReview(input: z.output<typeof reviewRowsSchema>, user: User) {
  const files = filesOf(input.files, user.id), { log, att } = rowsOf(input, files);
  if (log.length + att.length === 0) throw new UserError("Nothing to record.");
  const inp = await trackingInputs();
  if (!inp) throw new UserError("The report has no inputs yet.", "error");
  // a production row only on a line whose Plan Tracker the person sees (its MO's plan, else its FG, names the line)
  const mos = log.length ? moLines(inp) : new Map(), mine = recordLines(user);
  const off = log.flatMap((r, i) => { const l = paperRowLine(r, mos); return l && !mine.has(l) ? [i + 1] : []; });
  if (off.length) throw new UserError(`Production rows ${off.slice(0, 10).join(", ")}${off.length > 10 ? "…" : ""}: on a line whose Plan Tracker is not opened for your account. Remove them, or ask the owner.`, "forbidden");

  const vocab = intakeVocab(inp), now = factoryNow(new Date());
  const bad = [
    ...log.flatMap((r, i) => logIssues(r, vocab, now).block.map((b) => `production row ${i + 1}: ${b}`)),
    ...att.flatMap((r, i) => attIssues(r, vocab, now).block.map((b) => `attendance row ${i + 1}: ${b}`)),
  ];
  if (bad.length) throw new UserError(`Fix these first: ${bad.slice(0, 5).join("; ")}${bad.length > 5 ? ` (+${bad.length - 5} more)` : ""}.`);

  // a row that takes its stage past the stage before it (welding ahead of cutting) is recorded only with the reason typed
  // on it (#401), checked again here over every day of the rows: the review's live check may not have answered; a reason
  // on any other row is dropped. Only a row naming its order can be ahead.
  const stages = log.some(namesOrder) ? await intakeStageWarnings(log, Infinity) : null;
  const ahead = stages?.ahead ?? log.map((): string[] => []);
  const rowsNoWhy = log.flatMap((r, i) => (aheadStops(ahead[i], r.ahead) ? [i + 1] : []));
  if (stages && rowsNoWhy.length) {
    return refuse(`Production row${rowsNoWhy.length === 1 ? "" : "s"} ${rowsNoWhy.slice(0, 10).join(", ")}${rowsNoWhy.length > 10 ? "…" : ""}: ahead of the stage before (${ahead[rowsNoWhy[0] - 1][0]}). Say why on the row, or fix it.`, stages, "conflict");
  }

  // the papers the rows came from, linked to the recording where they were kept (H4)
  const used = new Set([...log, ...att].map((r) => r.file));
  const saved = await (async () => {
    const kept = await Promise.all(files.map(async (f, i) => ({ ...f, url: used.has(i) && f.sha256 ? await paperUrl(f.sha256) : null })));
    return recordPapers({
      log: log.map((r, i) => ({ cells: logCells(r, nameOf(files, r.file), ahead[i].length ? r.ahead : undefined), file: r.file, anyway: !!r.anyway })),
      att: att.map((r) => ({ cells: attCells(r, nameOf(files, r.file)), file: r.file, anyway: !!r.anyway })),
      files: kept,
    }, { id: user.id, name: user.name ?? user.email ?? null }, files.map((f) => f.name).filter(Boolean).join(", ") || "typed in the review");
  })().catch((e: unknown) => {
    // also a refusal from the recording itself: the rows stay on screen either way
    throw new UserError(`${userMessage(e, "record the papers")} Your rows are still here: press Confirm again.`, "error");
  });
  if (!saved.ok) {
    const n = [...saved.flags.log, ...saved.flags.att].filter(Boolean).length;
    return refuse(`${n} row${n === 1 ? " is" : "s are"} already recorded or look like a paper read again (marked): remove ${n === 1 ? "it" : "them"}, or tick "record anyway" on the row.`, saved.flags, "conflict");
  }
  revalidatePath("/tracker"); // the Plan Tracker reads the same count
  const { log: nLog, att: nAtt, recording, replaced } = saved;
  return { log: nLog, att: nAtt, recording, replaced };
}
