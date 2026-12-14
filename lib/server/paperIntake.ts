import "server-only";
import { actorOf } from "@/lib/server/access";
import type { User } from "@prisma/client";
import { refuse } from "@/lib/server/action";
import { intakeStageWarnings, recordPapers, reviewPaperFlags, trackingInputs } from "@/lib/server/tracking";
import { paperUrl } from "@/lib/server/uploads";
import { UserError, userMessage } from "@/lib/server/errors";
import { recordLines } from "@/lib/server/paperRights";
import { aheadStops, attCells, attIssues, factoryNow, intakeVocab, logCells, logIssues, type AttDraft, type LogDraft, type PaperFlags } from "@/lib/tracking/intake";
import { namesOrder } from "@/lib/tracking/paperChecks";
import { moLines, OFF_LINE, offLine, paperRowLine } from "@/lib/tracking/paperLine";

// Recording papers: the rows a person checked become Log / Attendance rows of the engine's inputs (TrackRow, origin
// "app"). Rows come in through the API's card (lib/server/ai/tools/recordActions.ts, ADR 0061; Record papers left the
// app 13-12, #625): every row is typed and checked again here (audit AI-5), the
// duplicate check runs again inside the recording's transaction under the tracking lock (LOG-8), a flagged row is
// recorded only when "record anyway" is ticked on it (LOG-1), and a department's attendance already recorded is
// replaced, never added to (LOG-3).

/** A paper the rows came from: its hash (empty: none named), its name and size. */
export type PaperFile = { sha256: string; name: string; size: number };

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
  const off = log.flatMap((r, i) => (offLine(paperRowLine(r, mos), mine) ? [i + 1] : []));
  if (off.length) throw new UserError(`Production rows ${off.slice(0, 10).join(", ")}${off.length > 10 ? "…" : ""}: ${OFF_LINE}. Remove them, or ask the owner.`, "forbidden");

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

/** What only needs a look on each production row (machine, MO, FG or part not in the lists, counted as pieces only,
 *  hard to read): kept with the row, never a refusal (brief 03). The same check the refusals above come from. */
export async function paperRowWarnings(log: readonly LogDraft[]): Promise<string[][]> {
  const inp = log.length ? await trackingInputs() : null;
  if (!inp) return log.map(() => []);
  const vocab = intakeVocab(inp), now = factoryNow(new Date());
  return log.map((r) => logIssues(r, vocab, now).warn);
}

/** How rows came in when no paper is named: `source` = where they were read from (a WhatsApp waiting paper, the API). */
export interface PaperSource { source?: string; /** the words the rows were read from, kept with the recording (#673) */ text?: string }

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
      text: how.text,
    }, actorOf(user), files.map((f) => f.name).filter(Boolean).join(", ") || how.source || "typed in the review");
  })().catch((e: unknown) => {
    // also a refusal from the recording itself: nothing was written, the rows can be sent again as they are
    throw new UserError(userMessage(e, "record the papers"), "error");
  });
  if (!saved.ok) {
    const n = [...saved.flags.log, ...saved.flags.att].filter(Boolean).length;
    return refuse(`${n} row${n === 1 ? " is" : "s are"} already recorded or look like a paper read again (marked): remove ${n === 1 ? "it" : "them"}, or tick "record anyway" on the row.`, saved.flags, "conflict");
  }
  const { log: nLog, att: nAtt, recording, replaced } = saved;
  return { log: nLog, att: nAtt, recording, replaced };
}
