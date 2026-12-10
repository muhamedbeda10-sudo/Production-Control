"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/server/auth";
import { intakeStageWarnings, papersOfDay, recordPapers, reviewPaperFlags, trackingInputs } from "@/lib/server/tracking";
import { paperUrl } from "@/lib/server/uploads";
import { userMessage } from "@/lib/server/errors";
import type { PaperChip } from "@/lib/tracking/paperChecks";
import { sealedFileRef } from "@/lib/server/importFiles";
import { attCells, attDraftOf, attIssues, factoryNow, intakeVocab, logCells, logDraftOf, logIssues, type AttDraft, type LogDraft, type PaperFlags } from "@/lib/tracking/intake";
import { mayRecordPapers } from "@/lib/server/paperRights";
import { moLines, paperRowLine } from "@/lib/tracking/paperLine";

// Confirm on the production report's AI review (components/report/ReportIntake.tsx): the rows the person checked are
// recorded as Log / Attendance rows of the engine's inputs (TrackRow, origin "app"), and every report screen is
// recomputed from them. Every row is typed and checked again here (audit AI-5); the duplicate check runs again inside
// the recording's transaction, under the tracking lock (LOG-8): a flagged row is recorded only when the person ticked
// "record anyway" on that row (LOG-1), and a department's attendance already recorded is replaced, never added to (LOG-3).

const MAX_ROWS = 2000;
const MAX_FILES = 20;

export type IntakeResult =
  | { ok: true; log: number; att: number; recording: number | null; replaced: number }
  | { ok: false; error: string; flags?: PaperFlags };

/** The person may record papers on the report (the same rights as Confirm). */
async function mayRecord(): Promise<boolean> {
  return (await recorder()) !== null;
}
/** The person when they may record papers, else null. */
async function recorder() {
  const user = await getCurrentUser();
  return user && mayRecordPapers(user) ? user : null;
}

/** The strip at the top of Read papers (Beda 09-12 15:26, D208): every paper the day expects, recorded or not. */
export async function expectedPapersOf(dayISO: string): Promise<PaperChip[] | null> {
  if (typeof dayISO !== "string" || !(await mayRecord())) return null;
  return papersOfDay(dayISO);
}

/** The stage warnings of the rows under review (Beda 09-12 15:25, D208): a warning only, Confirm stays open. */
export async function stageChecks(log: LogDraft[]): Promise<string[][] | null> {
  if (!Array.isArray(log) || log.length > MAX_ROWS || !(await mayRecord())) return null;
  return intakeStageWarnings(log.map(logDraftOf));
}

type Files = { sha256: string; name: string; size: number }[];
type SentFiles = { sha256: string; seal?: string; name: string; size: number }[];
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
 *  their paper recorded before (the same check Confirm makes). Null: not allowed. */
export async function duplicateChecks(input: { log: LogDraft[]; att: AttDraft[]; files: SentFiles }): Promise<PaperFlags | null> {
  const user = input ? await recorder() : null;
  if (!user) return null;
  const files = filesOf(input.files, user.id), { log, att } = rowsOf(input, files);
  if (log.length + att.length > MAX_ROWS) return null;
  return reviewPaperFlags({
    log: log.map((r) => ({ cells: logCells(r, ""), file: r.file, anyway: false })),
    att: att.map((r) => ({ cells: attCells(r, ""), file: r.file, anyway: false })),
    hashes: files.map((f) => f.sha256),
  });
}

export async function recordIntake(input: { log: LogDraft[]; att: AttDraft[]; files: SentFiles }): Promise<IntakeResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "You are not logged in: refresh the page." };
    if (!mayRecordPapers(user)) return { ok: false, error: "Reading papers on the Plan Tracker is not among your rights." };
    const files = filesOf(input?.files, user.id), { log, att } = rowsOf(input ?? {}, files);
    if (log.length + att.length === 0) return { ok: false, error: "Nothing to record." };
    if (log.length + att.length > MAX_ROWS) return { ok: false, error: `At most ${MAX_ROWS} rows at once.` };
    const inp = await trackingInputs();
    if (!inp) return { ok: false, error: "The report has no inputs yet." };
    // a production row only on a line whose Plan Tracker the person sees (its MO's plan, else its FG, names the line)
    const mos = moLines(inp);
    const off = log.flatMap((r, i) => { const l = paperRowLine(r, mos); return l && !mayRecordPapers(user, "/tracker", [l]) ? [i + 1] : []; });
    if (off.length) return { ok: false, error: `Production row${off.length === 1 ? "" : "s"} ${off.slice(0, 10).join(", ")}${off.length > 10 ? "…" : ""} ${off.length === 1 ? "is" : "are"} on a line whose Plan Tracker is not opened for your account: remove ${off.length === 1 ? "it" : "them"}, or ask the owner.` };

    const vocab = intakeVocab(inp), now = factoryNow(new Date());
    const bad = [
      ...log.flatMap((r, i) => logIssues(r, vocab, now).block.map((b) => `production row ${i + 1}: ${b}`)),
      ...att.flatMap((r, i) => attIssues(r, vocab, now).block.map((b) => `attendance row ${i + 1}: ${b}`)),
    ];
    if (bad.length) return { ok: false, error: `Fix these first: ${bad.slice(0, 5).join("; ")}${bad.length > 5 ? ` (+${bad.length - 5} more)` : ""}.` };

    // the papers the rows came from, linked to the recording where they were kept (H4)
    const used = new Set([...log, ...att].map((r) => r.file));
    const kept = await Promise.all(files.map(async (f, i) => ({ ...f, url: used.has(i) && f.sha256 ? await paperUrl(f.sha256) : null })));
    const saved = await recordPapers({
      log: log.map((r) => ({ cells: logCells(r, nameOf(files, r.file)), file: r.file, anyway: !!r.anyway })),
      att: att.map((r) => ({ cells: attCells(r, nameOf(files, r.file)), file: r.file, anyway: !!r.anyway })),
      files: kept,
    }, { id: user.id, name: user.name ?? user.email ?? null }, files.map((f) => f.name).filter(Boolean).join(", ") || "typed in the review");
    if (!saved.ok) {
      const n = [...saved.flags.log, ...saved.flags.att].filter(Boolean).length;
      return { ok: false, flags: saved.flags, error: `${n} row${n === 1 ? " is" : "s are"} already recorded or look like a paper read again (marked): remove ${n === 1 ? "it" : "them"}, or tick "record anyway" on the row.` };
    }
    revalidatePath("/tracker"); // the Plan Tracker reads the same count
    return saved;
  } catch (e) {
    // the review stays on screen with its rows: Confirm again records them once (the check above runs again)
    return { ok: false, error: `${userMessage(e, "record the papers")} Your rows are still here: press Confirm again.` };
  }
}
