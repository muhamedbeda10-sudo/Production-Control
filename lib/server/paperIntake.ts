import "server-only";
import { actorOf } from "@/lib/server/access";
import type { Prisma, User } from "@prisma/client";
import { refuse } from "@/lib/server/action";
import { inputsStamp, intakeStageWarnings, recordPapers, reviewInputsChange, reviewPaperFlags, trackingInputs } from "@/lib/server/tracking";
import { attFixIssue, type AttFix, type MovedMo } from "@/lib/tracking/recordingLog";
import { paperUrl } from "@/lib/server/uploads";
import { prisma } from "@/lib/db";
import { audited } from "@/lib/server/audited";
import type { RecordedFile } from "@/lib/server/tracking";
import { UserError, userMessage } from "@/lib/server/errors";
import { recordLines } from "@/lib/server/paperRights";
import { attCells, attDraftOf, attIssues, factoryNow, intakeVocab, logCells, logIssues, type AttDraft, type LogDraft, type PaperFlags, type RowFlag, type RowTicks } from "@/lib/tracking/intake";
import { namesOrder } from "@/lib/tracking/paperChecks";
import { moLines, OFF_LINE, offLine, paperRowLine } from "@/lib/tracking/paperLine";
import { extraCells, extraIssues, type ExtraDraft } from "@/lib/tracking/extraWork";
import { offRouteOf } from "@/lib/tracking/routingCheck";
import { routingOf } from "@/lib/domain/rules/routing";
import { placeOf } from "@/lib/tracking/logReview";

// Recording papers: the rows a person checked become Log / Attendance rows of the engine's inputs (TrackRow, origin
// "app"). Rows come in through the API's card (lib/server/ai/tools/recordActions.ts, ADR 0061; Record papers left the
// app 13-12, #625): every row is typed and checked again here (audit AI-5), the
// duplicate check runs again inside the recording's transaction under the tracking lock (LOG-8), a flagged row is
// recorded only when "record anyway" is ticked on it (LOG-1), an attendance row that looks recorded already too, and a
// department's figure typed on Shifts is replaced only with its own tick (ADR 0120, 0133).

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
export async function checkPaperRows(log: readonly LogDraft[], att: readonly AttDraft[], user: User, extra: readonly ExtraDraft[] = []): Promise<{ ahead: string[][]; stages: Awaited<ReturnType<typeof intakeStageWarnings>> | null }> {
  if (log.length + att.length + extra.length === 0) throw new UserError("Nothing to record.");
  const inp = await trackingInputs();
  if (!inp) throw new UserError("The report has no inputs yet.", "error");
  // a production row only on a line whose Plan Tracker the person sees (its MO's plan, else its FG, names the line)
  const mos = log.length ? moLines(inp) : new Map(), mine = recordLines(user);
  const off = log.flatMap((r, i) => (offLine(paperRowLine(r, mos), mine) ? [i + 1] : []));
  if (off.length) throw new UserError(`Production rows ${off.slice(0, 10).join(", ")}${off.length > 10 ? "…" : ""}: ${OFF_LINE}. Remove them, or ask the owner.`, "forbidden");
  const offExtra = extra.flatMap((r, i) => (r.line && offLine(r.line, mine) ? [i + 1] : []));
  if (offExtra.length) throw new UserError(`Extra work rows ${offExtra.slice(0, 10).join(", ")}: ${OFF_LINE}. Remove them, or ask the owner.`, "forbidden");

  const vocab = intakeVocab(inp), now = factoryNow(new Date());
  const bad = [
    ...log.flatMap((r, i) => logIssues(r, vocab, now).block.map((b) => `production row ${i + 1}: ${b}`)),
    ...att.flatMap((r, i) => attIssues(r, vocab, now).block.map((b) => `attendance row ${i + 1}: ${b}`)),
    ...extra.flatMap((r, i) => extraIssues(r, vocab.machines, now).block.map((b) => `extra work row ${i + 1}: ${b}`)),
  ];
  if (bad.length) throw new UserError(`Fix these first: ${bad.slice(0, 5).join("; ")}${bad.length > 5 ? ` (+${bad.length - 5} more)` : ""}.`);

  // the review's live check may not have answered: checked again over every day of the rows. Only a row naming its order can be ahead.
  const stages = log.some(namesOrder) ? await intakeStageWarnings([...log], Infinity) : null;
  return { ahead: stages?.ahead ?? log.map((): string[] => []), stages };
}

/** What only needs a look on each production row (machine, MO, FG or part not in the lists, counted as pieces only,
 *  hard to read, off its part's route: #762): kept with the row, never a refusal (brief 03). The same check the refusals
 *  above come from. */
export async function paperRowWarnings(log: readonly LogDraft[]): Promise<string[][]> {
  const inp = log.length ? await trackingInputs() : null;
  if (!inp) return log.map(() => []);
  const vocab = intakeVocab(inp), now = factoryNow(new Date()), routing = routingOf(inp.settings.routing), mos = moLines(inp);
  return log.map((r) => {
    const off = offRouteOf(routing, { ...r, line: paperRowLine(r, mos) });
    return [...logIssues(r, vocab, now).warn, ...(off ? [`off route: ${off}`] : [])];
  });
}

/** How rows came in when no paper is named: `source` = where they were read from (the API). */
export interface PaperSource {
  source?: string;
  /** the words the rows were read from, kept with the recording (#673) */ text?: string;
  /** where each row is written on its paper, when the reader said (#931) */ places?: RowPlaces;
  /** the recording the rows join (rows typed on the Log beside an open paper, #941) */ into?: number | null;
}
/** Each row's band on its paper (top / bottom from 0 to 1), by the rows' order; null where not given. */
export interface RowPlaces { log: (Band | null)[]; att: (Band | null)[]; extra: (Band | null)[] }
type Band = { top: number; bottom: number };

/** A row's band on the paper it came from (none on a row typed with no paper). */
const placeAt = (b: Band | null | undefined, file: number) => (b && file >= 0 ? placeOf({ file, ...b }) : null);

/** Records checked rows as one recording, as `user`: refused (nothing written) when a row is flagged and not ticked
 *  "record anyway", the refusal carrying what the review marks. */
export async function recordPaperRows(rows: { log: LogDraft[]; att: AttDraft[]; extra?: (ExtraDraft & { anyway?: boolean })[]; files: readonly PaperFile[] }, user: User, how: PaperSource = {}) {
  const { log, att, files } = rows, extra = rows.extra ?? [];
  // a row ahead of the stage before (welding ahead of cutting) is recorded as it is: papers reach the office out of
  // order, the later stage closes the earlier one with all its parts (ADR 0025, #797) and its paper adds nothing on top
  // when it comes (ADR 0090, superseding ADR 0041); a reason given is kept in its note
  const { ahead } = await checkPaperRows(log, att, user, extra);

  // the papers the rows came from, linked to the recording where they were kept (H4)
  const used = new Set([...log, ...att, ...extra].map((r) => r.file));
  const saved = await (async () => {
    const kept = await Promise.all(files.map(async (f, i) => ({ ...f, url: used.has(i) && f.sha256 ? await paperUrl(f.sha256) : null })));
    return recordPapers({
      log: log.map((r, i) => ({ cells: logCells(r, paperSourceOf(files, r.file, how.source), ahead[i].length ? r.ahead : undefined), file: r.file, anyway: !!r.anyway, place: placeAt(how.places?.log[i], r.file) })),
      att: att.map((r, i) => ({ cells: attCells(r, paperSourceOf(files, r.file, how.source)), file: r.file, anyway: !!r.anyway, replace: !!r.replace, place: placeAt(how.places?.att[i], r.file) })),
      extra: extra.map((r, i) => ({ cells: extraCells(r, paperSourceOf(files, r.file, how.source)), file: r.file, anyway: !!r.anyway, place: placeAt(how.places?.extra[i], r.file) })),
      files: kept,
      text: how.text,
      into: how.into,
    }, actorOf(user), files.map((f) => f.name).filter(Boolean).join(", ") || how.source || "typed in the review");
  })().catch((e: unknown) => {
    // also a refusal from the recording itself: nothing was written, the rows can be sent again as they are
    throw new UserError(userMessage(e, "record the papers"), "error");
  });
  if (!saved.ok) {
    const marked = [...saved.flags.log, ...saved.flags.att, ...(saved.flags.extra ?? [])].filter((f) => f !== null), n = marked.length;
    const ticks = [marked.some((f) => f.again) && '"record anyway"', marked.some((f) => f.replaces) && '"replace the typed figure"'].filter(Boolean).join(" / ");
    return refuse(`${n} row${n === 1 ? " looks" : "s look"} already recorded (marked): remove ${n === 1 ? "it" : "them"}, or tick ${ticks} on the row.`, saved.flags, "conflict");
  }
  const { log: nLog, att: nAtt, extra: nExtra, recording, replaced } = saved;
  return { log: nLog, att: nAtt, extra: nExtra, recording, replaced };
}

/** A photo's turn (#930): how far right it is turned to read upright (0, 90, 180, 270), kept on the recording's file so
 *  every viewer opens it upright; set from the viewer's Turn button or the API's card. The file is named by its place
 *  in the recording and its name (refused when they no longer match). One Change history row; the rows do not change. */
export async function turnRecordingPaper(id: number, index: number, name: string, turn: number, user: User): Promise<string> {
  if (![0, 90, 180, 270].includes(turn)) throw new UserError("A turn is 0, 90, 180 or 270 degrees.");
  return prisma.$transaction(async (tx) => {
    const r = await tx.trackRecording.findUnique({ where: { id }, select: { files: true } });
    if (!r) throw new UserError(`There is no recording ${id}.`);
    const files = r.files as unknown as RecordedFile[];
    if (files[index]?.name !== name) throw new UserError(`Recording ${id} has no paper ${name} there: read it again.`, "stale");
    if ((files[index].turn ?? 0) === turn) return `${name} is already turned ${turn}°.`;
    const after = files.map((f, i) => (i === index ? { ...f, turn } : f));
    await tx.trackRecording.update({ where: { id }, data: { files: after as unknown as Prisma.InputJsonValue } });
    await audited(tx, { entity: "TrackRecording", id, action: "update", before: { files: r.files } as never, after: { files: after } as never, reason: "paper turned upright" }, actorOf(user));
    return `${name} (recording ${id}) now opens turned ${turn}°.`;
  });
}

/** A recording as it reads now, for a card that adds its paper later (#677): its papers and words, or null. */
export async function recordingPapers(id: number): Promise<{ files: RecordedFile[]; text: string | null } | null> {
  const r = await prisma.trackRecording.findUnique({ where: { id }, select: { files: true, text: true } });
  return r ? { files: r.files as unknown as RecordedFile[], text: r.text } : null;
}

/** Adds the paper and / or the words a recording's rows were read from, after it was recorded (#677: a photo sent in the
 *  project chat, words that came with it): the rows do not change; a paper kept already is not added twice, new words
 *  follow the ones kept. One Change history row. Refused (stale) when the recording moved since `was`. */
export async function addRecordingPaper(id: number, paper: PaperFile | null, text: string | null, was: { files: RecordedFile[]; text: string | null }, user: User): Promise<string> {
  const url = paper ? await paperUrl(paper.sha256) : null;
  return prisma.$transaction(async (tx) => {
    const r = await tx.trackRecording.findUnique({ where: { id }, select: { files: true, text: true } });
    if (!r) throw new UserError(`There is no recording ${id}.`);
    const files = r.files as unknown as RecordedFile[];
    if (JSON.stringify(files) !== JSON.stringify(was.files) || r.text !== was.text) throw new UserError(`Recording ${id} changed since the card was made: propose it again.`, "stale");
    const add = paper && !files.some((f) => f.sha256 === paper.sha256) ? [{ name: paper.name, url, size: paper.size, sha256: paper.sha256 }] : [];
    const words = text?.trim() ? (r.text ? `${r.text}\n\n${text.trim()}` : text.trim()) : r.text;
    if (!add.length && words === r.text) return `Recording ${id} already holds that paper and those words: nothing changed.`;
    const after = { files: [...files, ...add], text: words };
    await tx.trackRecording.update({ where: { id }, data: { files: after.files as unknown as Prisma.InputJsonValue, text: words } });
    await audited(tx, { entity: "TrackRecording", id, action: "update", before: { files: r.files, text: r.text } as never, after: after as never }, actorOf(user));
    return `Recording ${id}: ${add.length ? "its paper kept" : ""}${add.length && words !== r.text ? " and " : ""}${words !== r.text ? "its words kept" : ""}; its rows unchanged.`;
  });
}

// ---------------------------------------------------------------- rows typed on the Log (#941)

/** Where a row typed on the Log says it came from. */
export const TYPED_ON_LOG = "typed on the Log";

/** What a person sees before rows typed on the Log are saved (Beda 16-12, #941): every MO whose figures move, the rows
 *  flagged (already recorded, a possible re-read: each saved only with its own tick) and each row's words (where the
 *  engine places it, why not, ahead of the stage before, the intake's warnings). The checks a paper's rows meet: the
 *  same services as the API's card (checkPaperRows, paperRowFlags, paperRowWarnings, the engine's what-if run); a row
 *  naming a BoM and no MO is placed by the engine on the BoM's orders in their turn (ADR 0050, 0081). */
export interface TypedReview { at: number | null; moved: MovedMo[]; flags: (RowFlag | null)[]; notes: string[][] }

const typedCells = (log: readonly LogDraft[], ahead: readonly string[][]) => log.map((r, i) => logCells(r, TYPED_ON_LOG, ahead[i]?.length ? r.ahead : undefined));

export async function reviewTypedRows(log: LogDraft[], user: User): Promise<TypedReview> {
  const { ahead } = await checkPaperRows(log, [], user);
  const flags = await paperRowFlags(log, [], []);
  const cells = typedCells(log, ahead);
  const [review, looks] = await Promise.all([
    reviewInputsChange(`typed|${JSON.stringify(cells)}`, (inp) => ({ log: [...inp.log, ...cells] }), cells.length),
    paperRowWarnings(log),
  ]);
  const verdict = (i: number) => {
    const c = review?.checks[i];
    return !c ? [] : c.check.startsWith("✓") ? (c.placed ? [`placed: ${c.placed}`] : []) : [`not counted: ${c.check}`];
  };
  return {
    at: review?.at ?? (await inputsStamp()), moved: review?.moved ?? [], flags: flags?.log ?? log.map(() => null),
    notes: log.map((_, i) => [...verdict(i), ...ahead[i].map((w) => `ahead: ${w}`), ...looks[i]]),
  };
}

/** An attendance row typed on Log › Attendance for the paper open there (Beda 16-12): recorded as that paper's own row
 *  (`into`), through the same intake as a paper's rows; the department shift is the sum of its papers' rows (ADR 0120). A
 *  row that looks recorded already is refused with its flag, saved with its tick (ADR 0133). */
export async function addPaperAttendance(rows: readonly ({ date: string; shift: string; dept: string; fix: AttFix } & RowTicks)[], recording: number | null, user: User) {
  rows.forEach((row, i) => {
    const issue = attFixIssue(row.fix);
    if (issue) throw new UserError(`Row ${i + 1}, ${row.dept || "no department"}: ${issue}.`);
    if (!row.dept.trim()) throw new UserError(`Row ${i + 1}: pick its department.`);
  });
  const att = rows.map((row) => attDraftOf({ ...row.fix, date: row.date, shift: row.shift, dept: row.dept, sure: true, file: -1, anyway: row.anyway, replace: row.replace }));
  return recordPaperRows({ log: [], att, files: [] }, user, { source: TYPED_ON_LOG, into: recording });
}

/** Saves rows typed on the Log as reviewed: refused when other records came in since the review (`at`), a flagged row
 *  saved only with its tick (`anyway`, by row), joined to the open paper's recording when one is open (`into`). */
export async function recordTypedRows(log: LogDraft[], anyway: readonly number[], at: number | null, into: number | null, user: User) {
  if ((await inputsStamp()) !== at) return refuse("Other records came in since the review: review the rows again.", undefined, "stale");
  return recordPaperRows({ log: log.map((r, i) => (anyway.includes(i) ? { ...r, anyway: true } : r)), att: [], files: [] }, user, { source: TYPED_ON_LOG, into });
}
