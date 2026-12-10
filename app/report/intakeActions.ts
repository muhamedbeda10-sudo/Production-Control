"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser, hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { appendAppRows, intakeStageWarnings, papersOfDay, trackingInputs, type RecordedFile } from "@/lib/server/tracking";
import { paperUrl } from "@/lib/server/uploads";
import type { PaperChip } from "@/lib/tracking/paperChecks";
import { noteImport, sealedFileRef } from "@/lib/server/importFiles";
import { canSeePath } from "@/lib/domain/tabs";
import { factoryDayISO } from "@/lib/domain/dates";
import { isSha256 } from "@/lib/domain/importGuard";
import { INTAKE_PERM, alreadyIn, attCells, attIssues, intakeVocab, logCells, logIssues, type AttDraft, type LogDraft } from "@/lib/tracking/intake";

// Confirm on the production report's AI review (components/report/ReportIntake.tsx): the rows the person checked are
// recorded as Log / Attendance rows of the engine's inputs (TrackRow, origin "app"), and every report screen is
// recomputed from them. Every row is checked again here; a row the inputs already hold is refused unless the person
// ticked "record them anyway" (a paper read twice is not counted twice by mistake).

const MAX_ROWS = 2000;

export type IntakeResult =
  | { ok: true; log: number; att: number; recording: number | null }
  | { ok: false; error: string; dupLog?: number[]; dupAtt?: number[] };

/** The person may record papers on the report (the same rights as Confirm). */
async function mayRecord(): Promise<boolean> {
  const user = await getCurrentUser();
  return !!user && canSeePath(hiddenTabsOf(user), "/report") && hasPerm(user, INTAKE_PERM);
}

/** The strip at the top of Read papers (Beda 09-12 15:26, D208): every paper the day expects, recorded or not. */
export async function expectedPapersOf(dayISO: string): Promise<PaperChip[] | null> {
  if (typeof dayISO !== "string" || !(await mayRecord())) return null;
  return papersOfDay(dayISO);
}

/** The stage warnings of the rows under review (Beda 09-12 15:25, D208): a warning only, Confirm stays open. */
export async function stageChecks(log: LogDraft[]): Promise<string[][] | null> {
  if (!Array.isArray(log) || log.length > MAX_ROWS || !(await mayRecord())) return null;
  return intakeStageWarnings(log);
}

export async function recordIntake(input: {
  log: LogDraft[];
  att: AttDraft[];
  files: { sha256: string; seal?: string; name: string; size: number }[];
  recordDuplicates: boolean;
}): Promise<IntakeResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in: refresh the page." };
  if (!canSeePath(hiddenTabsOf(user), "/report") || !hasPerm(user, INTAKE_PERM)) return { ok: false, error: "Recording papers on the production report is not among your rights." };
  const log = Array.isArray(input.log) ? input.log : [], att = Array.isArray(input.att) ? input.att : [];
  if (log.length + att.length === 0) return { ok: false, error: "Nothing to record." };
  if (log.length + att.length > MAX_ROWS) return { ok: false, error: `At most ${MAX_ROWS} rows at once.` };
  const inp = await trackingInputs();
  if (!inp) return { ok: false, error: "The report has no inputs yet." };

  const vocab = intakeVocab(inp), today = factoryDayISO(new Date());
  const bad = [
    ...log.flatMap((r, i) => logIssues(r, vocab, today).block.map((b) => `production row ${i + 1}: ${b}`)),
    ...att.flatMap((r, i) => attIssues(r, vocab, today).block.map((b) => `attendance row ${i + 1}: ${b}`)),
  ];
  if (bad.length) return { ok: false, error: `Fix these first: ${bad.slice(0, 5).join("; ")}${bad.length > 5 ? ` (+${bad.length - 5} more)` : ""}.` };

  // a file is named by its hash only when the read route hashed it for this person (its seal, audit SEC-10)
  const files = (Array.isArray(input.files) ? input.files : []).map((f) => f && { ...f, sha256: sealedFileRef(f, user.id)?.sha256 ?? "" });
  const nameOf = (i: number) => (i < 0 ? "" : String(files[i]?.name ?? "") || "an uploaded file");
  const logRows = log.map((r) => logCells(r, nameOf(r.file)));
  const attRows = att.map((r) => attCells(r, nameOf(r.file)));
  const dup = alreadyIn(inp, logRows, attRows);
  const dupLog = dup.log.flatMap((d, i) => (d ? [i] : [])), dupAtt = dup.att.flatMap((d, i) => (d ? [i] : []));
  if ((dupLog.length || dupAtt.length) && !input.recordDuplicates) {
    return { ok: false, dupLog, dupAtt, error: `${dupLog.length + dupAtt.length} row${dupLog.length + dupAtt.length === 1 ? " is" : "s are"} already recorded (marked): remove ${dupLog.length + dupAtt.length === 1 ? "it" : "them"}, or tick "record them anyway".` };
  }

  const by = user.name ?? user.email ?? null;
  // the papers the rows came from, linked to the recording where they were kept (H4)
  const used = files.flatMap((f, i) => (f && [...log, ...att].some((r) => r.file === i) ? [f] : []));
  const kept: RecordedFile[] = await Promise.all(used.map(async (f) => ({ name: String(f.name).slice(0, 200), size: Number(f.size) || 0, url: isSha256(f.sha256) ? await paperUrl(f.sha256) : null })));
  const saved = await appendAppRows({ log: logRows, att: attRows }, { id: user.id, name: by }, files.map((f) => f?.name).filter(Boolean).join(", ") || "typed in the review", kept);
  const days = [...new Set([...log, ...att].map((r) => r.date))].sort();
  const linesOf = (i: number) => log.filter((r) => r.file === i).length + att.filter((r) => r.file === i).length;
  // a file is kept as read only when rows of it were recorded (a file the AI could not read can be sent again)
  await Promise.all(files.map((f, i) => (f && isSha256(f.sha256) && linesOf(i) > 0 ? noteImport({
    kind: "report",
    file: { sha256: f.sha256, name: String(f.name).slice(0, 200), size: Number(f.size) || 0, importId: null },
    own: [],
    line: null,
    about: `Production report ${days.join(", ")}`,
    lines: linesOf(i),
    again: (dupLog.length + dupAtt.length) > 0,
    user: { id: user.id, name: user.name ?? null },
  }) : null)));
  revalidatePath("/tracker"); // the Plan Tracker reads the same count
  return { ok: true, ...saved };
}
