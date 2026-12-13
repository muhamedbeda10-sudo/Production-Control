import "server-only";
import { actorOf } from "@/lib/server/access";
import type { User } from "@prisma/client";
import { refuse } from "@/lib/server/action";
import { intakeStageWarnings, recordPapers, reviewPaperFlags, trackingInputs } from "@/lib/server/tracking";
import { paperUrl } from "@/lib/server/uploads";
import { UserError, userMessage } from "@/lib/server/errors";
import { sealedFileRef } from "@/lib/server/importFiles";
import { recordLines } from "@/lib/server/paperRights";
import { aheadStops, attCells, attDraftOf, attIssues, factoryNow, intakeVocab, logCells, logDraftOf, logIssues, type AttDraft, type LogDraft, type PaperFlags } from "@/lib/tracking/intake";
import { namesOrder } from "@/lib/tracking/paperChecks";
import { moLines, paperRowLine } from "@/lib/tracking/paperLine";
import { INTAKE_MAX_ROWS as MAX_ROWS } from "@/lib/schemas/intake";

// Recording papers: the rows a person checked become Log / Attendance rows of the engine's inputs (TrackRow, origin
// "app"). One path for every way rows come in — Record papers' Confirm (app/report/intakeActions.ts) and the assistant's
// card (lib/server/ai/tools/recordActions.ts, ADR 0061): every row is typed and checked again here (audit AI-5), the
// duplicate check runs again inside the recording's transaction under the tracking lock (LOG-8), a flagged row is
// recorded only when "record anyway" is ticked on it (LOG-1), and a department's attendance already recorded is
// replaced, never added to (LOG-3).

const MAX_FILES = 20;

/** A paper the rows came from: its hash (empty: none named), its name and size. */
export type PaperFile = { sha256: string; name: string; size: number };

/** The papers named by a review sent from the browser: a file is named by its hash only when the read route hashed it
 *  for this person (its seal, audit SEC-10); else the rows are recorded as typed, with no paper named. */
export const sealedPapers = (x: unknown, userId: number): PaperFile[] => (Array.isArray(x) ? x.slice(0, MAX_FILES) : []).map((f) => {
  const o = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
  return { sha256: sealedFileRef(o, userId)?.sha256 ?? "", name: typeof o.name === "string" ? o.name.slice(0, 200) : "", size: Number.isFinite(o.size) ? Math.max(0, Math.floor(o.size as number)) : 0 };
});

/** The rows as the server takes them: typed field by field, a paper index only when it names one of the papers. */
export function paperDrafts(input: { log?: unknown; att?: unknown }, files: readonly PaperFile[]): { log: LogDraft[]; att: AttDraft[] } {
  const fileIn = <T extends { file: number }>(r: T): T => (r.file < files.length ? r : { ...r, file: -1 });
  const log = (Array.isArray(input.log) ? input.log : []).slice(0, MAX_ROWS + 1).map((x) => fileIn(logDraftOf(x)));
  const att = (Array.isArray(input.att) ? input.att : []).slice(0, MAX_ROWS + 1).map((x) => fileIn(attDraftOf(x)));
  return { log, att };
}

/** Where a row was read from, in its note: its paper, else the source the rows came from (none: typed in the app). */
export const paperSourceOf = (files: readonly PaperFile[], i: number, source = "") => (i < 0 ? source : files[i]?.name || "an uploaded file");

/** The flags of rows under review: already recorded, a possible re-read, twice in the review, or their paper recorded
 *  before (the same check the recording makes). */
export function paperRowFlags(log: readonly LogDraft[], att: readonly AttDraft[], files: readonly PaperFile[]): Promise<PaperFlags | null> {
  return reviewPaperFlags({
    log: log.map((r) => ({ cells: logCells(r, ""), file: r.file, anyway: false })),
    att: att.map((r) => ({ cells: attCells(r, ""), file: r.file, anyway: false })),
    hashes: files.map((f) => f.sha256),
  });
}

/** The checks a recording refuses on, before anything is written: a production row on a line whose Plan Tracker the
 *  person does not see, a row the lists or the clock refuse (UserError, the rows named); and per production row the
 *  stages it takes past the stage before (#401), checked over every day of the rows — null when no row names its order. */
export async function checkPaperRows(log: readonly LogDraft[], att: readonly AttDraft[], user: User): Promise<{ ahead: string[][]; stages: Awaited<ReturnType<typeof intakeStageWarnings>> | null }> {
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

  // the review's live check may not have answered: checked again over every day of the rows. Only a row naming its order can be ahead.
  const stages = log.some(namesOrder) ? await intakeStageWarnings([...log], Infinity) : null;
  return { ahead: stages?.ahead ?? log.map((): string[] => []), stages };
}

/** How rows came in when no paper is named: `source` = where they were read from (the assistant: a chat message; none:
 *  typed in Record papers' review), `retry` = what a failed save adds for the person (the review's "press Confirm again"). */
export interface PaperSource { source?: string; retry?: string }

/** Records checked rows as one recording, as `user`: refused (nothing written) when a row is ahead of the stage before
 *  with no reason on it, or flagged and not ticked "record anyway" — each refusal carrying what the review marks. */
export async function recordPaperRows(rows: { log: LogDraft[]; att: AttDraft[]; files: readonly PaperFile[] }, user: User, how: PaperSource = {}) {
  const { log, att, files } = rows;
  const { ahead, stages } = await checkPaperRows(log, att, user);
  // a row that takes its stage past the stage before it (welding ahead of cutting) is recorded only with the reason typed
  // on it (#401); a reason on any other row is dropped
  const rowsNoWhy = log.flatMap((r, i) => (aheadStops(ahead[i], r.ahead) ? [i + 1] : []));
  if (stages && rowsNoWhy.length) {
    return refuse(`Production row${rowsNoWhy.length === 1 ? "" : "s"} ${rowsNoWhy.slice(0, 10).join(", ")}${rowsNoWhy.length > 10 ? "…" : ""}: ahead of the stage before (${ahead[rowsNoWhy[0] - 1][0]}). Say why on the row, or fix it.`, stages, "conflict");
  }

  // the papers the rows came from, linked to the recording where they were kept (H4)
  const used = new Set([...log, ...att].map((r) => r.file));
  const saved = await (async () => {
    const kept = await Promise.all(files.map(async (f, i) => ({ ...f, url: used.has(i) && f.sha256 ? await paperUrl(f.sha256) : null })));
    return recordPapers({
      log: log.map((r, i) => ({ cells: logCells(r, paperSourceOf(files, r.file, how.source), ahead[i].length ? r.ahead : undefined), file: r.file, anyway: !!r.anyway })),
      att: att.map((r) => ({ cells: attCells(r, paperSourceOf(files, r.file, how.source)), file: r.file, anyway: !!r.anyway })),
      files: kept,
    }, actorOf(user), files.map((f) => f.name).filter(Boolean).join(", ") || how.source || "typed in the review");
  })().catch((e: unknown) => {
    // also a refusal from the recording itself: nothing was written, the rows can be sent again as they are
    throw new UserError(`${userMessage(e, "record the papers")}${how.retry ?? ""}`, "error");
  });
  if (!saved.ok) {
    const n = [...saved.flags.log, ...saved.flags.att].filter(Boolean).length;
    return refuse(`${n} row${n === 1 ? " is" : "s are"} already recorded or look like a paper read again (marked): remove ${n === 1 ? "it" : "them"}, or tick "record anyway" on the row.`, saved.flags, "conflict");
  }
  const { log: nLog, att: nAtt, recording, replaced } = saved;
  return { log: nLog, att: nAtt, recording, replaced };
}
