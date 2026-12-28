import "server-only";
import { actorOf } from "@/lib/server/access";
import { FIGURE_SCREENS } from "@/lib/server/refresh";
import { dayPapers, attRowCells, inputsStamp, logRowCells, logView, mtrPageView, reviewInputsChange, reviewLogChange, saveLogChange, trackingInputs } from "@/lib/server/tracking";
import { intakeVocabInForce } from "@/lib/server/intakeVocab";
import { addRecordingPaper, turnRecordingPaper, checkPaperRows, recordingPapers, paperRowWarnings, paperSourceOf, recordPaperRows, type PaperFile, type RowPlaces } from "@/lib/server/paperIntake";
import { flagsOf, foundOf, type Beside, type ByKind, type Found, type Gave } from "@/lib/server/paperHold";
import { fixLines } from "@/lib/server/paperRights";
import { apiFileExt, keptFile, type ApiFileKind } from "@/lib/server/ai/apiFiles";
import { storePaper } from "@/lib/server/uploads";
import { Refusal } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { AHEAD_MAX, paperReadingRules, attCells, factoryNow, logCells, shiftDay, shiftNow, SHIFT_NAMES, attDraftOf, logDraftOf, flagStops, type AttDraft, type LogDraft, type RowFlag } from "@/lib/tracking/intake";
import { attFixOf, logFixOf, logRowWords, rowSubject, type AttFix, type LogFix } from "@/lib/tracking/recordingLog";
import { logChangeSchema } from "@/lib/schemas/log";
import { EXTRA_KINDS, extraDraftOf, type ExtraDraft } from "@/lib/tracking/extraWork";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import type { MovedMo, MovedStage } from "@/lib/tracking/recordingLog";
import type { Cell, LogCheck } from "@/lib/tracking/engine";
import type { LogChange, RecordedFile } from "@/lib/server/tracking";
import { proposeTool } from "../actions";
import { capped, guarded, json } from "./result";
import type { AiActionChange as AiActionChangeRow } from "@/lib/domain/aiActions";
import type { NumberSchema } from "@/lib/domain/aiInput";
import type { ActionDef, ReadTool } from "./types";

// Recording and Records, as the assistant does them for the person (ADR 0061): it records papers typed through the API and
// fixes, voids or puts back recorded rows — each a card prepared by the screens' own checks (Record papers'
// lib/server/paperIntake.ts, Records' reviewLogChange) and, approved, saved by the screens' own writes as that person,
// marked in Change history as the assistant's. It reads the lists a row is checked against and Records' rows.

const DAY = { type: "string", format: "date", description: "A day, YYYY-MM-DD (the shift's start day)." } as const;
const SHIFT = { type: "string", enum: [...SHIFT_NAMES], description: "Day or Night." } as const;
export const TEXT = (description: string, maxLength = 120) => ({ type: "string", maxLength, description }) as const;
const NUM = (description: string): NumberSchema => ({ type: ["number", "null"], minimum: 0, maximum: 100_000, description });

/** The screens a recorded row's figures show on (refreshed once a card is approved). */
export const TRACKING_SCREENS = FIGURE_SCREENS;

// ---------------------------------------------------------------- reads

/** The lists, narrowed to the entries holding `search` (any case). */
const narrowed = (xs: readonly string[], search: string | undefined) => {
  const s = search?.trim().toLowerCase();
  return s ? xs.filter((x) => x.toLowerCase().includes(s)) : xs;
};

/** The reader's rules name Record papers' fields: what they are on propose_record_papers. */
const READ_AS_TOOL = "These are the factory's paper-reading rules: their partsNo is parts_no here; where a rule says sure = false or to say something in note, tell the person in your answer instead.";

const getRecordingLists: ReadTool<{ search?: string; reading_rules?: boolean }> = {
  kind: "read", name: "get_recording_lists", title: "Reading the recording lists", access: "papers.record", cacheable: true,
  description: "The lists a recorded row is checked against — stages, machines, departments (attendance), FGs, parts, the open MOs and BOMs — and the shift running now (its day and Day / Night). Read it before propose_record_papers or a fix with propose_log_change: a row is refused unless its stage, machine, FG, part, MO and BOM are written exactly as these lists have them. `search` narrows every list to the entries holding that text (an MO's digits, a machine's name). reading_rules: true adds the factory's rules for reading its papers, as Record papers' reader has them — read them before reading a photo of a paper.",
  schema: { type: "object", additionalProperties: false, properties: { search: TEXT("Text the entries must hold, any case (e.g. 49333, BOD, core). Left out: the whole lists.", 60), reading_rules: { type: "boolean", description: "Add the rules for reading a paper (a photo sent through the API or waiting from WhatsApp)." } } },
  run: guarded(async (i, ctx) => {
    const inp = await trackingInputs();
    if (!inp) return { ok: false, text: "The report has no inputs yet." };
    const v = await intakeVocabInForce(inp);
    const lists = Object.fromEntries((["stages", "machines", "depts", "fgs", "parts", "mos", "boms"] as const).map((k) => [k, capped(narrowed(v[k] ?? [], i.search), String)]));
    const running = shiftNow(factoryNow(ctx.now));
    // the factory's paper-reading rules: a paper with no day is the running shift's day, one with no shift a Day paper, as
    // Record papers takes it (its fields: partsNo = parts_no; "sure" and "note" = say it in the answer)
    return json({ shiftNow: running, ...lists, ...(i.reading_rules ? { readingRules: [READ_AS_TOOL, ...paperReadingRules({ dayISO: running.date, shift: "" })] } : {}) });
  }, "read the recording lists"),
};

const VOIDED = ["live", "voided", "all"] as const;
const getLogRows: ReadTool<{ from: string; to?: string; mo?: string; machine?: string; stage?: string; line?: string; rows?: (typeof VOIDED)[number] }> = {
  kind: "read", name: "get_log_rows", title: "Reading Records", access: "log.read", cacheable: true,
  description: "The recorded rows of a day or a period, as the Records page lists them — production rows (id, day, shift, stage, machine, FG, part, Parts #, qty, MO, BOM, line, where the engine placed it, who recorded it and from what, voided or not) attendance rows (id, day, shift, department, present, absent, overtime) and extra work (lines on no plan: id, line, stage, machine, item, qty, kind, MO), and the MTR rows of the period (TR supply: id, day, SOI, MSN, product, qty, MTR #, status, MO). The ids are what propose_log_change fixes, voids or puts back (extra work and MTR rows: void / put back only; an MTR row of an older batch that its SOI would count on a newer MO is voided, #1135). `mo` also matches an MTR row's SOI. At most 31 days at once; narrow with mo / machine / stage / line.",
  schema: {
    type: "object", additionalProperties: false, required: ["from"],
    properties: {
      from: DAY, to: { ...DAY, description: "The last day (default: the same day)." },
      mo: TEXT("Only rows naming this MO, or placed on it (any part of its number)."), machine: TEXT("Only rows of this machine (any part of its name)."),
      stage: TEXT("Only rows of this stage."), line: { type: "string", enum: ["TR", "LV", "MB"], description: "Only rows of this line." },
      rows: { type: "string", enum: [...VOIDED], description: "live (default), voided or all." },
    },
  },
  run: guarded(async (i) => {
    const to = i.to ?? i.from;
    if (to < i.from || addDaysISO(i.from, 30) < to) return { ok: false, text: "Pick a period of at most 31 days, from before to." };
    const v = await logView(i.from, to);
    if (!v) return { ok: false, text: "The report has no inputs yet." };
    const has = (x: string, want?: string) => !want || x.toLowerCase().includes(want.toLowerCase());
    const shown = (voided: unknown) => (i.rows ?? "live") === "all" || ((i.rows ?? "live") === "voided") === !!voided;
    const log = v.entries.filter((e) => shown(e.voided) && (has(e.mo, i.mo) || has(e.placedMo, i.mo)) && has(e.machine, i.machine) && has(e.stage, i.stage) && (!i.line || e.line === i.line));
    const att = i.mo || i.machine || i.stage || i.line ? [] : v.att.filter((a) => shown(a.voided));
    const extra = v.extra.filter((e) => shown(e.voided) && has(e.mo, i.mo) && has(e.machine, i.machine) && has(e.stage, i.stage) && (!i.line || e.line === i.line));
    // the MTR rows (TR's supply) of the period; a gone row (not in the sheet) is never counted and not listed
    const mtr = i.machine || i.stage || (i.line && i.line !== "TR") ? [] : (await mtrPageView(v.from, v.to)).rows.filter((e) => !e.gone && shown(e.voided) && (has(e.mo, i.mo) || has(e.soi, i.mo)));
    return json({
      from: v.from, to: v.to,
      production: { count: log.length, ...capped(log, (e) => ({ id: e.id, day: e.day, shift: e.shift, stage: e.stage, machine: e.machine, fg: e.fg, part: e.part, partsNo: e.partsNo || undefined, qty: e.qty, mo: e.mo, bom: e.bom, line: e.line, placed: e.placed, note: e.note || undefined, by: e.by, source: e.source, voided: e.voided ?? undefined })) },
      attendance: { count: att.length, ...capped(att, (a) => ({ id: a.id, day: a.day, shift: a.shift, dept: a.dept, present: a.present, absent: a.absent, vacation: a.vacation ?? undefined, rental: a.rental ?? undefined, overtime: a.overtime, leadman: a.leadman ?? undefined, recording: a.recording ?? undefined, by: a.by, voided: a.voided ?? undefined })) },
      extra: { count: extra.length, ...capped(extra, (e) => ({ id: e.id, day: e.day, shift: e.shift, line: e.line, stage: e.stage, machine: e.machine, item: e.part, qty: e.qty, kind: e.extra, mo: e.mo || undefined, note: e.note || undefined, by: e.by, voided: e.voided ?? undefined })) },
      mtr: { count: mtr.length, ...capped(mtr, (e) => ({ id: e.id, day: e.day, soi: e.soi, msn: e.msn, product: e.product, qty: e.qty, mtrNo: e.mtrNo, status: e.status, mo: e.mo || undefined, voided: e.voided ?? undefined })) },
    }, [{ label: "Records", href: `/records?day=${v.from}${v.to !== v.from ? `&to=${v.to}` : ""}` }]);
  }, "read Records"),
};

const getDayPapers: ReadTool<{ day: string }> = {
  kind: "read", name: "get_day_papers", title: "Reading a day's papers", access: "log.read", cacheable: true,
  description: "A day's production with its papers (#673): each recording that holds a live row of the day — who recorded it and when, the words its rows were read from (`text`), its kept papers (`photo` = GET it with the token) and its production and attendance rows (ids as get_log_rows has them); the day's rows of no recording (typed on Records, the sheet's) last, recording null. Use it to answer \"send me day X's production\" with the photos.",
  schema: { type: "object", additionalProperties: false, required: ["day"], properties: { day: DAY } },
  run: guarded(async (i) => {
    const papers = await dayPapers(i.day);
    if (!papers) return { ok: false, text: "The report has no inputs yet." };
    return json({
      day: i.day,
      papers: papers.map((p) => ({
        recording: p.recording, at: p.at, by: p.by, text: p.text ?? undefined,
        files: p.files.map((f) => ({ name: f.name, photo: f.url ? `/api/v1${f.url}` : null })),
        production: p.log.map((e) => ({ id: e.id, shift: e.shift, stage: e.stage, machine: e.machine, fg: e.fg, part: e.part, partsNo: e.partsNo || undefined, qty: e.qty, mo: e.mo, bom: e.bom, line: e.line, placed: e.placed, note: e.note || undefined })),
        attendance: p.att.map((a) => ({ id: a.id, shift: a.shift, dept: a.dept, present: a.present, absent: a.absent, vacation: a.vacation ?? undefined, rental: a.rental ?? undefined, overtime: a.overtime, leadman: a.leadman ?? undefined, note: a.note || undefined })),
        extra: p.extra.length ? p.extra.map((e) => ({ id: e.id, shift: e.shift, line: e.line, stage: e.stage, machine: e.machine, item: e.part, qty: e.qty, kind: e.extra, mo: e.mo || undefined, note: e.note || undefined })) : undefined,
      })),
    }, [{ label: "Records", href: `/records?day=${i.day}` }]);
  }, "read the day's papers"),
};

// ---------------------------------------------------------------- record papers

/** Where a row is written on its paper: a band from the top (0) to the foot (1) of the paper held upright (#931). */
interface PlaceIn { top: number; bottom: number }
interface ProdIn { sure?: boolean; place?: PlaceIn; date?: string; shift?: string; stage: string; machine?: string; fg?: string; part?: string; qty: number; parts_no?: string; mo?: string; bom?: string; note?: string; ahead_reason?: string; record_anyway?: boolean }
interface AttIn { sure?: boolean; place?: PlaceIn; date?: string; shift?: string; dept: string; present: number; absent?: number | null; vacation?: number | null; rental?: number | null; overtime?: number | null; leadman?: number | null; note?: string; replace?: boolean; record_anyway?: boolean }
interface ExtraIn { place?: PlaceIn; date?: string; shift?: string; line: string; stage: string; machine?: string; item: string; qty: number; kind: string; mo?: string; note?: string; record_anyway?: boolean }
interface RecordIn { production?: ProdIn[]; attendance?: AttIn[]; extra?: ExtraIn[]; photo_file_id?: number; source_text?: string; into_recording?: number }
/** An extra-work row as the card keeps it: the person's yes on a flagged one. */
type ExtraRow = ExtraDraft & { anyway?: boolean };

/** What the card was made on: the rows as checked (their day and shift filled), the inputs' stamp, and the paper they
 *  were read from (a photo, Excel file or PDF sent through the API, kept as Record papers keeps a paper it read). */
interface RecordSnap {
  at: number | null; log: LogDraft[]; att: AttDraft[]; files: PaperFile[];
  /** Extra work (ADR 0090): lines on no plan, kept with the recording. Older cards have none. */
  extra?: ExtraRow[];
  /** The words the rows were read from, kept with the recording (#673). */
  text?: string;
  /** The recorded paper the rows join (rows missed on it, #1019), else a new recording. */
  into?: number;
  /** The production cells previewed and the sets they left on each stage they move (brief 03): a save after the inputs
   *  moved shows the new balances first when they differ. Older cards have none. */
  cells?: Cell[][]; sets?: string[];
  /** Where each row is written on the photo, when the reader said (#931): Records zooms onto it. */
  places?: RowPlaces;
  /** What asks for a look on each row, for a card that shows the rows themselves (#1372). */
  said?: { production: string[][]; attendance: string[][]; extra: string[][] };
  /** Who typed or read the rows, for their note; none: the API. */ source?: string;
  /** Beside each row of the input, why it is held back (#1419): recorded already, here or on another paper. The rows kept
   *  above are the others alone. `by`: the card of the answer that has the row, where it only waits. */
  held?: HeldBack; by?: ByKind<number | null>;
  /** What was only marked to be looked at. */ looks?: ByKind<string[]>;
  /** The extra work held back, and that of the papers beside it: what it repeats answers for no other row. */
  left?: Beside["held"]; taken?: Beside["held"];
  /** The rows held back for a card that only waits, by that card; the papers that were saved without a row of this one
   *  (written on it when they are), and those among them whose row is not on it any more. */
  leftTo?: ({ card: number } & Omit<Gave, "name">)[]; gave?: Gave[]; lost?: string[];
}
/** By the kinds of the input; null: the row is recorded. */
type HeldBack = ByKind<string | null>;

/** Where a typed row says it came from, in its note and the recording's source. */
const SOURCE = "the API";
/** The most rows one card holds: every one is shown, so the person approves only what they saw. */
const MAX_PRODUCTION = 60, MAX_ATTENDANCE = 30, MAX_EXTRA = 30, MAX_LOG_ROWS = 100;
/** The MOs that move, listed up to this many (the rest counted). */
const MAX_MOVED = 40;

/** The rows as Record papers' review holds them, typed cell by cell as every recording path types them (audit AI-5); what
 *  the person did not name, the shift running now. */
export function chatDrafts(input: RecordIn, now: Date, withPhoto: boolean): { log: LogDraft[]; att: AttDraft[]; extra: ExtraRow[] } {
  // the rows of a photo name it as their paper (the recording's one file)
  const file = withPhoto ? 0 : -1;
  const clock = factoryNow(now), running = shiftNow(clock);
  // a shift named with no day is its last one begun (a night paper typed in the morning is last night's)
  const when = (r: { date?: string; shift?: string }) => {
    const shift = SHIFT_NAMES.find((s) => s === r.shift);
    if (r.date) return { date: r.date, shift: shift ?? "" };
    return shift ? { date: shiftDay(clock.today, shift, clock), shift } : running;
  };
  return {
    log: (input.production ?? []).map((r) => logDraftOf({ ...r, ...when(r), partsNo: r.parts_no, ahead: r.ahead_reason, anyway: r.record_anyway === true, sure: r.sure !== false, file })),
    att: (input.attendance ?? []).map((r) => attDraftOf({ ...r, ...when(r), anyway: r.record_anyway === true, sure: r.sure !== false, file })),
    extra: (input.extra ?? []).map((r) => ({ ...extraDraftOf({ ...r, ...when(r), file }), ...(r.record_anyway === true ? { anyway: true } : {}) })),
  };
}

const flagWords = (f: RowFlag) => f.why.join(", ");
const attWords = (r: AttDraft) => `${rowSubject("att", attCells(r, ""))}: ${r.present ?? 0} present${r.absent ? `, ${r.absent} absent` : ""}${r.overtime ? `, ${r.overtime} h overtime` : ""}`;
const movedLine = (m: MovedMo): AiActionChangeRow => ({ label: `MO ${m.mo}`, before: `${m.was.done} done${m.was.status ? ` · ${m.was.status}` : ""}`, after: `${m.now.done} done${m.now.status ? ` · ${m.now.status}` : ""}` });
/** The engine's verdict on a new row as Records shows it: where it was placed, or why it was not. */
const engineVerdict = (c: LogCheck | undefined): string[] =>
  !c ? [] : c.check.startsWith("✓") ? (c.placed ? [`placed: ${c.placed}`] : []) : [`not counted: ${c.check}`];
const MAX_STAGES = 12, MAX_PARTS = 6;
const partWords = (p: MovedStage["parts"][number]) =>
  `${p.no !== null ? `#${p.no}` : p.name} ${p.was} → ${p.now} of ${p.needed} pcs${p.excess ? ` (${p.excess} over)` : ""}${p.next ? `, next set short ${p.next}` : ""}`;
const stageLine = (m: MovedStage): AiActionChangeRow => ({
  label: `MO ${m.mo} · ${m.component}${m.stage ? ` · ${m.stage}` : ""}`,
  before: `${m.was} of ${m.plan} sets`,
  after: [`${m.now} of ${m.plan} sets, ${m.left} left${m.now > m.plan ? `, ${m.now - m.plan} over` : ""}`,
    ...m.parts.slice(0, MAX_PARTS).map(partWords), ...(m.parts.length > MAX_PARTS ? [`${m.parts.length - MAX_PARTS} more parts`] : [])].join(" · "),
});
/** The stages a paper moves, sets before and after with each part's pieces (brief 03), the first MAX_STAGES listed. */
const stageLines = (stages: readonly MovedStage[]): AiActionChangeRow[] =>
  [...stages.slice(0, MAX_STAGES).map(stageLine), ...(stages.length > MAX_STAGES ? [{ label: "More stages", after: `${stages.length - MAX_STAGES} more move` }] : [])];
/** What a recheck compares: each moved stage's sets after the paper. */
const setsOf = (stages: readonly MovedStage[]) => stages.map((m) => `${m.mo}|${m.component}|${m.stage}|${m.now}`).sort();

/** The MOs that move, the first MAX_MOVED listed and the rest counted. */
export const movedLines = (moved: readonly MovedMo[]): AiActionChangeRow[] =>
  [...moved.slice(0, MAX_MOVED).map(movedLine), ...(moved.length > MAX_MOVED ? [{ label: "More MOs", after: `${moved.length - MAX_MOVED} more move` }] : [])];

/** What a paper may be: a photo, or the Excel file / PDF a department sends instead (#684). */
const PAPER_KINDS: readonly ApiFileKind[] = ["image", "excel", "pdf"];

/** The paper the rows were read off: a photo, Excel file or PDF sent through the API (the account's own, #684); none,
 *  or why not. */
async function paperOf(input: RecordIn, ctx: { user: { id: number } }) {
  if (!input.photo_file_id) return null;
  const f = await keptFile(ctx.user.id, input.photo_file_id, PAPER_KINDS, { bytes: true });
  if (!f) return `File #${input.photo_file_id} is not a paper this account sent (POST /api/v1/files: a photo, Excel file or PDF): send its fileId, or leave photo_file_id out.`;
  return { sha256: f.sha256, ext: apiFileExt(f.kind as ApiFileKind, f.type), name: f.name, size: f.size, bytes: Buffer.from(f.data) };
}

const ROW_FIELDS = {
  date: { ...DAY, description: "The shift's start day, YYYY-MM-DD. Left out: the shift running now." },
  shift: { ...SHIFT, description: "Day or Night. Left out with no date: the shift running now." },
  place: {
    type: "object", additionalProperties: false, required: ["top", "bottom"],
    description: "Where the row is written on the photo sent (photo_file_id): a band from the top (0) to the foot (1) of the paper held upright (a photo taken sideways: as it reads once turned), e.g. {top: 0.42, bottom: 0.47}. Records zooms onto it when the row is opened. Leave out when not sure.",
    properties: { top: { type: "number", minimum: 0, maximum: 1 }, bottom: { type: "number", minimum: 0, maximum: 1 } },
  },
} as const;
const SURE = { type: "boolean", description: "false when a figure or code of the row was hard to read or chosen by you (say what in note): Records tints it for a look." } as const;

/** Why each row is left out of the recording; none where the person said to record it. */
const heldOf = (log: readonly LogDraft[], att: readonly AttDraft[], extra: readonly ExtraRow[], { held }: Found): HeldBack => ({
  production: held.production.map((w, i) => (log[i].anyway ? null : w)), attendance: held.attendance.map((w, i) => (att[i].anyway || att[i].replace ? null : w)), extra: held.extra.map((w, i) => (extra[i].anyway ? null : w)),
});
/** The rows held back for a card that only waits, by that card. */
function leftTo(all: { log: readonly LogDraft[]; att: readonly AttDraft[]; extra: readonly ExtraRow[] }, held: HeldBack, by: Found["by"]): NonNullable<RecordSnap["leftTo"]> {
  const cards = [...new Set([...by.production, ...by.attendance, ...by.extra])].filter((x): x is number => x !== null);
  const of = <T,>(rows: readonly T[], k: keyof HeldBack, card: number): T[] => rows.filter((_, i) => held[k][i] && by[k][i] === card);
  return cards.map((card) => ({ card, log: of(all.log, "production", card), att: of(all.att, "attendance", card), extra: of(all.extra, "extra", card) }));
}
/** Whether a waiting paper would be held back or marked otherwise now that a paper before it changed (#1419). */
export async function paperMoved(input: unknown, snapshot: unknown, beside: readonly Beside[]): Promise<boolean> {
  const s = snapshot as RecordSnap, { log, att, extra } = chatDrafts(input as RecordIn, new Date(), !!s.files?.length), now = await foundOf({ log, att, extra }, s.files ?? [], beside, s.gave);
  return JSON.stringify([heldOf(log, att, extra, now), now.by, now.looks]) !== JSON.stringify([s.held, s.by, s.looks]);
}
const placesOf = (rows: readonly unknown[], held?: readonly (string | null)[]): number[] => rows.flatMap((_, i) => (held?.[i] ? [] : [i]));
/** What is said of the rows that are recorded, in the places they have on the card. */
const spread = (all: readonly unknown[], at: readonly number[], of: (i: number) => string[]): string[][] => { const out: string[][] = all.map(() => []); at.forEach((place, i) => { out[place] = of(i); }); return out; };
const heldLines = (h: HeldBack): AiActionChangeRow[] => ([["Production", h.production], ["Attendance", h.attendance], ["Extra work", h.extra]] as const)
  .flatMap(([label, why]) => why.flatMap((w, i) => (w ? [{ label: `${label} ${i + 1}`, after: `Held back: ${w}` }] : [])));

const recordPapers: ActionDef<RecordIn> = {
  name: "propose_record_papers", title: "Record production", access: "papers.record", screens: TRACKING_SCREENS,
  description: "PROPOSE recording production, attendance and / or extra work (a line on no plan: recut, repair, repaint, a part made extra) read off a paper (a paper's lines, a quantity made, a department's people), as Record papers records a paper — all three lines TR, LV and MB, by machine and Parts #. It changes nothing by itself: it shows the person an approval card with every row and the MOs whose figures move; the rows are recorded only when they tap Approve, as them, checked again then. Write each field exactly as get_recording_lists has it. A row the person gave no day or shift for takes the shift running now (the card shows it). A row ahead of the stage before (welding before cutting: papers come out of order) is recorded and marked on the card; the engine counts the earlier stage up to it until its paper comes. A refusal says which row and why: fix the row, or ask the person (a row already recorded or a possible re-read needs their yes in record_anyway; attendance: record each paper's OWN figures, one row per department per paper — never add another paper's people into it; the department's shift is the sum of its papers' rows (ADR 0120); a row that looks recorded already (the same machine in both notes, or the same figures) needs their yes in record_anyway, so name the machine at the start of the note; a figure typed on Records for it is replaced only with replace).",
  schema: {
    type: "object", additionalProperties: false,
    properties: {
      production: {
        type: "array", maxItems: MAX_PRODUCTION, description: `Production rows: one per machine, part (or Parts #) and order, as a paper's line. At most ${MAX_PRODUCTION} on a card: more go on another card.`,
        items: {
          type: "object", additionalProperties: false, required: ["stage", "qty"],
          properties: {
            ...ROW_FIELDS, sure: SURE, stage: TEXT("The stage, as the lists have it."), machine: TEXT("The machine (needed on cutting / punching)."), fg: TEXT("The FG code."), part: TEXT("The part / component, as the lists have it."),
            qty: { type: "number", minimum: 0, maximum: 100_000, description: "The pieces (or units) made." }, parts_no: TEXT("The Parts # as the paper writes it (1, 3-5).", 60),
            mo: TEXT("The MO, as the lists have it."), bom: TEXT("The BOM."), note: TEXT("A note kept on the row.", 300),
            ahead_reason: TEXT("Optional: why this row goes past the stage before (welding ahead of cutting), when the person said; kept in its note. Never needed to record it.", AHEAD_MAX),
            record_anyway: { type: "boolean", description: "Only when the person said to record a row flagged as already recorded / a possible re-read." },
          },
        },
      },
      attendance: {
        type: "array", maxItems: MAX_ATTENDANCE, description: "Attendance rows: one per department and shift.",
        items: {
          type: "object", additionalProperties: false, required: ["dept", "present"],
          properties: {
            ...ROW_FIELDS, sure: SURE, dept: TEXT("The department, as the lists have it (depts)."), present: { type: "number", minimum: 0, maximum: 2000, description: "People present." },
            absent: NUM("People absent."), vacation: NUM("On vacation."), rental: NUM("Rented workers."), overtime: NUM("Overtime hours."), leadman: NUM("Leadmen."), note: TEXT("A note kept on the row.", 300),
            replace: { type: "boolean", description: "Only when the person said to replace the department's figure typed on Records for that shift (another paper's rows are never replaced: they add up)." },
            record_anyway: { type: "boolean", description: "Only when the person said to record a row flagged as recorded already (a possible repeat, twice in this review, its paper recorded before): it is another crew." },
          },
        },
      },
      extra: {
        type: "array", maxItems: MAX_EXTRA, description: "Extra work: a paper's line that is on no plan and no parts map (a part cut again, a repair, a repaint, a part made extra, a logo plate). Kept with the paper and shown on Records (Extra work) and the Production report's Extra work page; it moves no plan figure. Never put such a line in production.",
        items: {
          type: "object", additionalProperties: false, required: ["line", "stage", "item", "qty", "kind"],
          properties: {
            ...ROW_FIELDS, line: { type: "string", enum: [...PRODUCT_LINES], description: "The product line the work was for: TR, LV or MB." },
            stage: TEXT("The stage it was done at, as the lists have it."), machine: TEXT("The machine, when the paper names one."),
            item: TEXT("What was made, as the paper writes it (GF logo plate, wire mesh, cable box cover)."),
            qty: { type: "number", minimum: 0, maximum: 100_000, description: "The pieces made." },
            kind: { type: "string", enum: [...EXTRA_KINDS], description: "Recut (cut again), Repair, Repaint, Rework (another step done again: studs, grinding), Scrap (pieces thrown away: they are never taken off the good pieces; why goes in the note), Extra part (made beyond the plan), Other." },
            mo: TEXT("The MO it was done for, when the paper names one."), note: TEXT("A note kept on the row.", 300),
            record_anyway: { type: "boolean", description: "Only when the person said to record a row flagged as already recorded." },
          },
        },
      },
      photo_file_id: { type: "integer", minimum: 1, description: "When the rows were read off a paper sent with POST /api/v1/files (a photo, or the Excel file / PDF a department sent): its fileId. The file is kept with the recording as its paper, and a paper recorded before is flagged." },
      source_text: TEXT("The words the rows were read from, as sent (a supervisor's message, the caption with the photo, a typed paper): kept with the recording and given back by get_day_papers.", 4000),
      into_recording: { type: "integer", minimum: 1, description: "Rows MISSED on a paper already recorded (a recording of get_day_papers): they join that recording, shown with its paper on Records, instead of making a new one. Not with photo_file_id." },
    },
  },
  parse: (raw) => {
    const r = raw as RecordIn;
    return (r.production?.length ?? 0) + (r.attendance?.length ?? 0) + (r.extra?.length ?? 0) ? r : "Give at least one production, attendance or extra work row.";
  },
  async prepare(input, ctx) {
    if (input.into_recording && input.photo_file_id) return "Send into_recording (rows missed on a paper recorded already) or photo_file_id (a new paper), not both.";
    const paper = await paperOf(input, ctx);
    if (typeof paper === "string") return paper;
    // the photo kept where Record papers keeps the papers it reads, under its hash (kept once, whatever the card becomes)
    if (paper) await storePaper(paper.sha256, paper.ext, paper.bytes);
    const files: PaperFile[] = paper ? [{ sha256: paper.sha256, name: paper.name, size: paper.size }] : [];
    const { log: allLog, att: allAtt, extra: allExtra } = chatDrafts(input, ctx.now, paper !== null);
    let { ahead } = await checkPaperRows(allLog, allAtt, ctx.user, allExtra);
    const all = { log: allLog, att: allAtt, extra: allExtra }, near = ctx.papersBeside ? await foundOf(all, files, ctx.papersBeside, ctx.paperGave) : null, held = near && heldOf(allLog, allAtt, allExtra, near);
    const found = near?.flags ?? (await flagsOf(all, files));
    if (!held) {
      const ask = [
        ...allExtra.flatMap((r, i) => (found.extra[i] && !r.anyway ? [`extra work row ${i + 1}: ${flagWords(found.extra[i]!)} (record_anyway)`] : [])),
        ...allLog.flatMap((r, i) => (found.log[i] && !r.anyway ? [`production row ${i + 1}: ${flagWords(found.log[i]!)} (record_anyway)`] : [])),
        ...allAtt.flatMap((r, i) => { const f = found.att[i]; return flagStops(f, r) ? [`attendance row ${i + 1}: ${flagWords(f!)} (${[f!.replaces && "replace", f!.again && "record_anyway"].filter(Boolean).join(" and ")})`] : []; }),
      ];
      if (ask.length) return `Flagged: ${ask.join("; ")}. Tell the person and ask whether to record them anyway; send their yes on the row, or leave the row out.`;
    }
    // the rows that will be recorded, and their places on the card
    const at = { log: placesOf(allLog, held?.production), att: placesOf(allAtt, held?.attendance), extra: placesOf(allExtra, held?.extra) };
    const log = at.log.map((i) => allLog[i]), att = at.att.map((i) => allAtt[i]), extra = at.extra.map((i) => allExtra[i]);
    // a row held back closes no stage of the others
    if (log.length < allLog.length) ahead = log.length ? (await checkPaperRows(log, [], ctx.user)).ahead : [];
    // said on the row, also where the recording itself would not ask
    const over = { log: at.log.map((i) => !!allLog[i].anyway && !!(found.log[i] || near?.held.production[i])), extra: at.extra.map((i) => !!allExtra[i].anyway && !!(found.extra[i] || near?.held.extra[i])) };
    // a yes counts only for the flag the person was told of: a row flagged after the card refuses at the save
    // (or for the row it was held back for: the paper that has it may be saved first)
    log.forEach((r, k) => { if (!found.log[at.log[k]] && !near?.held.production[at.log[k]]) delete r.anyway; });
    att.forEach((r, k) => { const f = found.att[at.att[k]]; if (!f?.again && !near?.held.attendance[at.att[k]]) delete r.anyway; if (!f?.replaces) delete r.replace;
      // half a yes: the card says what is still asked, and its press is the yes to all of it
      if (near && f?.replaces && !r.replace) delete r.anyway; });
    extra.forEach((r, k) => { if (!found.extra[at.extra[k]] && !near?.held.extra[at.extra[k]]) delete r.anyway; });
    const source = ctx.papersBeside ? "the assistant" : SOURCE;
    const cells = log.map((r, i) => logCells(r, paperSourceOf(files, r.file, source), ahead[i].length ? r.ahead : undefined));
    const review = cells.length ? await reviewInputsChange(`chat|${JSON.stringify(cells)}`, (inp) => ({ log: [...inp.log, ...cells] }), cells.length) : null;
    // what only needs a look (brief 03: flag, keep the row): the intake's warnings, what is recorded beside the row
    // (#1419), and the engine's own check of it
    const besides = (k: keyof ByKind<unknown>, i: number, anyway?: boolean) => (anyway ? [] : near?.looks[k][i] ?? []);
    const looks = (await paperRowWarnings(log)).map((w, k) => [...w, ...besides("production", at.log[k], log[k].anyway)]);
    // on the assistant's card those words stand beside the row, and the press on it is the yes to them
    const yes = <T extends { anyway?: boolean }>(k: keyof ByKind<unknown>, rows: T[], places: number[]): T[] => rows.map((x, i) => (near?.looks[k][places[i]].length ? { ...x, anyway: true } : x));
    const rows: AiActionChangeRow[] = [
      ...log.map((r, i) => ({
        label: `Production ${at.log[i] + 1}`,
        after: [`${logRowWords(cells[i])} · ${[r.machine, r.mo || r.bom || r.fg, r.partsNo && `Parts # ${r.partsNo}`].filter(Boolean).join(" · ")}${r.anyway ? " (recorded anyway)" : ""}`,
          ...engineVerdict(review?.checks[i]), ...ahead[i].map((w) => `ahead: ${w}, the later stage closes the earlier one`), ...looks[i].map((w) => `check: ${w}`)].join(" · "),
      })),
      ...att.map((r, i) => ({ label: `Attendance ${at.att[i] + 1}`, after: `${attWords(r)}${r.replace ? " (replaces the figure typed on Records)" : ""}${r.anyway ? " (recorded anyway: its people are added to the shift)" : ""}` })),
      ...extra.map((r, i) => ({ label: `Extra work ${at.extra[i] + 1}`, after: [`${r.qty} × ${r.item} · ${r.kind} · ${r.line} ${r.stage}${r.machine ? ` · ${r.machine}` : ""}${r.mo ? ` · for ${r.mo}` : ""}, ${r.date} ${r.shift}${r.anyway ? " (recorded anyway)" : ""}`,
        "on no plan: moves no figure"].join(" · ") })),
      ...(held ? heldLines(held) : []),
      ...movedLines(review?.moved ?? []),
      ...stageLines(review?.stages ?? []),
      ...(paper ? [{ label: "Paper", after: `The photo ${paper.name}, kept with the recording` }] : []),
      ...(input.into_recording ? [{ label: "Paper", after: `Joins recording ${input.into_recording}: rows missed on that paper` }] : []),
    ];
    const what = [log.length && `${log.length} production row${log.length === 1 ? "" : "s"}`, att.length && `${att.length} attendance row${att.length === 1 ? "" : "s"}`, extra.length && `${extra.length} extra work row${extra.length === 1 ? "" : "s"}`].filter(Boolean).join(" and ");
    return {
      title: what ? `Record ${what}` : "Recorded already, nothing new",
      summary: `Recorded as Record papers records a paper, ${paper ? "read off the photo sent" : "typed"}, by ${ctx.user.name ?? "you"} through ${source}. ${review?.moved.length ? `${review.moved.length} MO${review.moved.length === 1 ? "" : "s"} move.` : "No MO's figures move."} A wrong row is fixed or voided on Records after.`,
      changes: rows, risk: "low",
      snapshot: { at: review?.at ?? (await inputsStamp()), log: yes("production", log, at.log), att: yes("attendance", att, at.att).map((x, i) => (near && found.att[at.att[i]]?.replaces ? { ...x, replace: true } : x)), extra: yes("extra", extra, at.extra), files, text: input.source_text?.trim() || undefined, into: input.into_recording, cells, sets: setsOf(review?.stages ?? []), source,
        ...(near && held && { held, by: near.by, looks: near.looks, left: allExtra.filter((_, i) => held.extra[i]), leftTo: leftTo(all, held, near.by),
          taken: ctx.papersBeside!.flatMap((b) => b.held), ...(ctx.paperGave?.length && { gave: [...ctx.paperGave], lost: near.lost }) }),
        said: {
          production: spread(allLog, at.log, (i) => [...engineVerdict(review?.checks[i]).filter((w) => w.startsWith("not counted")), ...ahead[i].map((w) => `ahead: ${w}`), ...looks[i], ...(over.log[i] ? ["Recorded anyway"] : [])]),
          attendance: spread(allAtt, at.att, (i) => (att[i].replace ? ["Replaces the figure typed on Records", ...besides("attendance", at.att[i], att[i].anyway).filter((w) => !w.includes("replaces it"))] : att[i].anyway ? ["Added to the shift's people"] : besides("attendance", at.att[i]))),
          extra: spread(allExtra, at.extra, (i) => (over.extra[i] ? ["Recorded anyway"] : besides("extra", at.extra[i]))),
        },
        ...(paper ? { places: { log: at.log.map((i) => input.production![i].place ?? null), att: at.att.map((i) => input.attendance![i].place ?? null), extra: at.extra.map((i) => input.extra![i].place ?? null) } } : {}) } satisfies RecordSnap as unknown as Record<string, unknown>,
    };
  },
  // the rows are checked again under the tracking lock when they are recorded (duplicates, the line, the clock); before
  // that, when other records came in since the card, the balances it showed are taken again: a stage left on other sets
  // makes the card stale, so the new figures are shown before they are recorded (brief 03)
  async recheck(input, snapshot) {
    const s = snapshot as unknown as RecordSnap;
    if ((await inputsStamp()) === s.at) return null;
    // a row of it was recorded meanwhile, from another paper or by hand: it is held back on the card made anew (#1419)
    if (s.held) {
      // the whole paper again, the rows held back too, here and on the papers beside it
      const all = chatDrafts(input, new Date(), !!s.files?.length), found = await foundOf(all, s.files ?? [], [{ id: 0, name: "", log: [], att: [], extra: [], held: s.taken ?? [] }], s.gave), now = heldOf(all.log, all.att, all.extra, found), was = s.held;
      const kinds = ["production", "attendance", "extra"] as const, asked = { production: all.log, attendance: all.att, extra: all.extra };
      if (kinds.some((k) => now[k].some((why, i) => why && !was[k][i]))) return "Some of these rows were recorded since the card was made. Propose the rows again to leave them out.";
      // something stands beside a row now that nobody was shown
      if (kinds.some((k) => found.looks[k].some((w, i) => w.length && !was[k][i] && !s.looks?.[k][i].length && !asked[k][i].anyway)) || found.flags.att.some((f, i) => f?.replaces && !was.attendance[i] && !all.att[i].replace && !s.looks?.attendance[i].some((w) => w.includes("replaces")))) return "Other records stand beside these rows since the card was made. Propose the rows again to show them.";
    }
    if (!s.cells?.length || !s.sets) return null;
    const review = await reviewInputsChange(`chat|${JSON.stringify(s.cells)}`, (inp) => ({ log: [...inp.log, ...s.cells!] }));
    if (!review || JSON.stringify(setsOf(review.stages)) === JSON.stringify(s.sets)) return null;
    return "Other records came in since the card was made and the balances it showed changed. Propose the rows again to show the new figures.";
  },
  async execute(_input, by, snapshot) {
    const s = snapshot as unknown as RecordSnap;
    const out = await recordPaperRows({ log: s.log, att: s.att, extra: s.extra ?? [], files: s.files ?? [] }, by, { source: s.source ?? SOURCE, text: s.text, places: s.places, ...(s.into ? { into: s.into } : {}) });
    if (out instanceof Refusal) throw new UserError(out.error);
    return `Recorded by ${by.name} through the assistant: ${out.log} production, ${out.att} attendance and ${out.extra} extra work rows (recording ${out.recording}${out.replaced ? `, ${out.replaced} attendance rows replaced` : ""}).`;
  },
};

interface PaperLaterIn { recording_id: number; photo_file_id?: number; source_text?: string }
interface PaperLaterSnap { was: { files: RecordedFile[]; text: string | null }; paper: PaperFile | null; text: string | null }

const recordingPaper: ActionDef<PaperLaterIn> = {
  name: "propose_recording_paper", title: "Keep a recording's paper", access: "papers.record",
  description: "PROPOSE keeping the paper (a photo sent with POST /api/v1/files) and / or the words a recording's rows were read from, on a recording made before (#677: a photo or a message sent after the rows were recorded). The rows do not change and nothing is recorded again; a paper the recording keeps already is not added twice, new words follow the ones kept. Find the recording with get_day_papers. It shows the person an approval card; saved only when they tap Approve.",
  schema: {
    type: "object", additionalProperties: false, required: ["recording_id"],
    properties: {
      recording_id: { type: "integer", minimum: 1, description: "The recording (get_day_papers)." },
      photo_file_id: { type: "integer", minimum: 1, description: "The paper (a photo, Excel file or PDF): its fileId from POST /api/v1/files." },
      source_text: TEXT("The words the rows were read from, as sent.", 4000),
    },
  },
  parse: (raw) => {
    const r = raw as unknown as PaperLaterIn;
    return r.photo_file_id || r.source_text?.trim() ? r : "Send photo_file_id and / or source_text.";
  },
  async prepare(input, ctx) {
    const was = await recordingPapers(input.recording_id);
    if (!was) return `There is no recording ${input.recording_id}: read the day's recordings with get_day_papers.`;
    const paper = await paperOf({ photo_file_id: input.photo_file_id }, ctx);
    if (typeof paper === "string") return paper;
    if (paper) await storePaper(paper.sha256, paper.ext, paper.bytes);
    const file: PaperFile | null = paper ? { sha256: paper.sha256, name: paper.name, size: paper.size } : null;
    const text = input.source_text?.trim() || null;
    return {
      title: `Keep the paper of recording ${input.recording_id}`,
      summary: `Keeps ${[file && `the photo ${file.name}`, text && "the words it was read from"].filter(Boolean).join(" and ")} with recording ${input.recording_id}. Its rows do not change.`,
      changes: [
        ...(file ? [{ label: "Paper", before: was.files.map((f) => f.name).join(", ") || "none", after: [...was.files.map((f) => f.name), file.name].join(", ") }] : []),
        ...(text ? [{ label: "Words", before: was.text ?? "none", after: text }] : []),
      ],
      risk: "low",
      snapshot: { was, paper: file, text } satisfies PaperLaterSnap as unknown as Record<string, unknown>,
    };
  },
  async execute(input, by, snapshot) {
    const s = snapshot as unknown as PaperLaterSnap;
    return addRecordingPaper(input.recording_id, s.paper, s.text, s.was, by);
  },
};

interface TurnIn { recording_id: number; file_name: string; turn: number }

const paperTurn: ActionDef<TurnIn> = {
  name: "propose_paper_turn", title: "Turn a kept photo upright", access: "papers.record",
  description: "PROPOSE how far right (0, 90, 180, 270 degrees) a recording's kept photo is turned so it reads upright (#930: a paper photographed sideways); every viewer then opens it that way. Look at the photo first; send this right after recording a sideways photo. Find the recording and its file names with get_day_papers. The rows do not change. It shows the person an approval card; saved only when they tap Approve.",
  schema: {
    type: "object", additionalProperties: false, required: ["recording_id", "file_name", "turn"],
    properties: {
      recording_id: { type: "integer", minimum: 1, description: "The recording (get_day_papers)." },
      file_name: TEXT("The kept file's name, as get_day_papers lists it.", 300),
      turn: { type: "integer", minimum: 0, maximum: 270, description: "Degrees turned to the right so the paper reads upright: 0, 90, 180 or 270." },
    },
  },
  parse: (raw) => {
    const r = raw as unknown as TurnIn;
    return [0, 90, 180, 270].includes(r.turn) ? r : "turn is 0, 90, 180 or 270.";
  },
  async prepare(input) {
    const was = await recordingPapers(input.recording_id);
    if (!was) return `There is no recording ${input.recording_id}: read the day's recordings with get_day_papers.`;
    const index = was.files.findIndex((f) => f.name === input.file_name);
    if (index < 0) return `Recording ${input.recording_id} keeps no file ${input.file_name}: ${was.files.map((f) => f.name).join(", ") || "none"}.`;
    return {
      title: `Turn ${input.file_name} upright`,
      summary: `Recording ${input.recording_id}'s ${input.file_name} opens turned ${input.turn}° to the right. Its rows do not change.`,
      changes: [{ label: "Turn", before: `${was.files[index].turn ?? 0}°`, after: `${input.turn}°` }],
      risk: "low",
      snapshot: { index },
    };
  },
  async execute(input, by, snapshot) {
    return turnRecordingPaper(input.recording_id, (snapshot as { index: number }).index, input.file_name, input.turn, by);
  },
};

// ---------------------------------------------------------------- Records: fix, void, put back

const KINDS = ["fix", "extra_kind", "void", "restore"] as const;
interface LogIn { kind: (typeof KINDS)[number]; row_ids: number[]; to?: string; set?: Partial<Record<keyof LogFix, string | number | null>> & Partial<Record<keyof AttFix, string | number | null>>; reason?: string; record_anyway_ids?: number[] }

/** The fix the screen would send: the row as it is, with the fields the person named. */
async function changeOf(input: LogIn): Promise<LogChange | string> {
  const anyway = input.record_anyway_ids ?? [];
  if (input.kind === "void") return { kind: "void", ids: input.row_ids, reason: input.reason ?? "" };
  if (input.kind === "restore") return { kind: "restore", ids: input.row_ids, anyway };
  if (input.kind === "extra_kind") {
    const parsed = logChangeSchema.safeParse({ kind: "extra", ids: input.row_ids, to: input.to, anyway });
    return parsed.success ? parsed.data : parsed.error.issues.map((x) => x.message).join("; ");
  }
  if (input.row_ids.length !== 1) return "A fix is one row at a time: send its id alone.";
  const id = input.row_ids[0];
  const row = await logRowCells(id);
  if (!row) {
    // an attendance row: its own figures and note (ADR 0120)
    const att = await attRowCells(id);
    if (!att) return `Row ${id} is not a production or attendance row of Records — read the ids with get_log_rows.`;
    const set = input.set ?? {}, own = attFixOf(att);
    const fix = { ...own, ...Object.fromEntries(Object.entries(set).filter(([k]) => k in own)) };
    const parsed = logChangeSchema.safeParse({ kind: "att", id, fix, was: own, anyway });
    return parsed.success ? parsed.data : parsed.error.issues.map((x) => x.message).join("; ");
  }
  const was = logFixOf(row), fix = { ...was, ...(input.set ?? {}) };
  const parsed = logChangeSchema.safeParse({ kind: "fix", id, fix, was, anyway });
  return parsed.success ? parsed.data : parsed.error.issues.map((x) => x.message).join("; ");
}

const FIX_FIELDS = {
  day: DAY, shift: SHIFT, stage: TEXT("The stage."), machine: TEXT("The machine."), fg: TEXT("The FG."), part: TEXT("The part."),
  qty: NUM("The quantity."), mo: TEXT("The MO."), bom: TEXT("The BOM."),
  present: NUM("Attendance row: present."), absent: NUM("Attendance row: absent."), vacation: NUM("Attendance row: on vacation."),
  rental: NUM("Attendance row: rental people."), overtime: NUM("Attendance row: people on overtime."), leadman: NUM("Attendance row: leadmen."),
  note: TEXT("Attendance row: its note."),
} as const;

const logChange: ActionDef<LogIn> = {
  name: "propose_log_change", title: "Change recorded rows", access: "papers.fix", screens: TRACKING_SCREENS,
  description: "PROPOSE a change to rows already recorded, as the Records page makes it: fix ONE production row's fields (day, shift, stage, machine, FG, part, qty, MO, BOM — only the fields in `set` change; the Parts # and note stay) or ONE attendance row's figures (present, absent, vacation, rental, overtime, leadman, note: a paper's own attendance; the department's shift = the sum of its papers' rows), void rows (production, attendance, extra work or MTR rows — never deleted: kept struck through, left out of every figure; needs the person's reason), or put voided rows back. It changes nothing by itself: it shows an approval card with each row before → after and the MOs whose figures move; it is saved only when they tap Approve, as them, and only while nothing was recorded since. Read the rows' ids with get_log_rows first. A fixed or put-back row that meets one already recorded is flagged: ask the person, and send their yes in record_anyway_ids.",
  schema: {
    type: "object", additionalProperties: false, required: ["kind", "row_ids"],
    properties: {
      kind: { type: "string", enum: [...KINDS], description: "fix one production or attendance row, extra_kind = change what kind of work extra work rows were (to), void rows, or restore (put back) voided rows." },
      row_ids: { type: "array", minItems: 1, maxItems: MAX_LOG_ROWS, items: { type: "integer", minimum: 1 }, description: `The rows' ids (get_log_rows). At most ${MAX_LOG_ROWS} on a card.` },
      set: { type: "object", additionalProperties: false, properties: FIX_FIELDS, description: "fix only: the fields that change, as the recording lists write them." },
      to: { type: "string", enum: [...EXTRA_KINDS], description: "extra_kind only: the kind the rows take. Their item, quantity and day stay." },
      reason: TEXT("Why (void: required; kept in Change history).", 300),
      record_anyway_ids: { type: "array", maxItems: MAX_LOG_ROWS, items: { type: "integer", minimum: 1 }, description: "Rows the person said to count although flagged." },
    },
  },
  async prepare(input, ctx) {
    const change = await changeOf(input);
    if (typeof change === "string") return change;
    if (change.kind === "void" && !change.reason.trim()) return "A void needs the person's reason: ask why, and send it as reason.";
    const r = await reviewLogChange(change, fixLines(ctx.user));
    if (!r) return "The report has no inputs yet.";
    if ("error" in r) return r.error;
    if (!r.rows) return "Nothing changes: the rows are already as asked.";
    const ticked = new Set(change.kind === "void" ? [] : change.anyway);
    const ask = r.flags.filter((f) => !ticked.has(f.id)), why = change.kind !== "void" && r.reviewed && !input.reason?.trim() ? "Its paper was reviewed: ask why it changes, and send it as reason." : "";
    if (ask.length) return `Flagged: ${ask.map((f) => `row ${f.id} (${f.what}): ${f.why.join(", ")}`).join("; ")}. Ask the person whether to count them anyway; send their yes in record_anyway_ids.${why && ` ${why}`}`;
    if (why) return why;
    const kinds = change.kind === "extra" ? `Change ${r.rows} row${r.rows === 1 ? "" : "s"} of extra work to ${change.to}` : "";
    const verb = { fix: "Fix", fixes: "Fix", att: "Fix", extra: "Fix", void: "Void", restore: "Put back" }[change.kind];
    return {
      title: kinds || `${verb} ${r.rows} recorded row${r.rows === 1 ? "" : "s"}`,
      summary: `${change.kind === "extra" ? `The kind of work becomes ${change.to}; the item, quantity and day stay` : verb === "Fix" ? "The row is fixed" : verb === "Void" ? "The rows are voided (kept struck through, left out of every figure; they can be put back)" : "The rows count again"}, as Records does it, by the person through the assistant. ${r.moved.length ? `${r.moved.length} MO${r.moved.length === 1 ? "" : "s"} move.` : "No MO's figures move."}`,
      changes: [...(r.lines ?? []).map((l) => ({ label: `Row ${l.id}`, before: l.before, after: `${l.after}${r.flags.some((f) => f.id === l.id) ? " (counted anyway)" : ""}` })), ...movedLines(r.moved), ...(input.reason ? [{ label: "Reason", after: input.reason }] : [])],
      risk: (change.kind === "fix" || change.kind === "att") && r.rows === 1 ? "low" : "high",
      snapshot: { at: r.at, change } as unknown as Record<string, unknown>,
    };
  },
  async recheck(_input, snapshot) {
    return (await inputsStamp()) === snapshot.at ? null : "Something was recorded or changed since the card was made: ask again.";
  },
  async execute(input, by, snapshot) {
    const change = snapshot.change as LogChange;
    const r = await saveLogChange(change, snapshot.at as number, actorOf(by), input.reason ?? "", fixLines(by));
    if ("stale" in r) throw new UserError("Something was recorded since the card was made: ask again.");
    if ("error" in r) throw new UserError(r.error);
    return `${r.rows} row${r.rows === 1 ? "" : "s"} ${change.kind === "fix" || change.kind === "fixes" || change.kind === "att" || change.kind === "extra" ? "fixed" : change.kind === "void" ? "voided" : "put back"} by ${by.name} through the assistant.`;
  },
};

export const RECORD_TOOLS = [getRecordingLists, getLogRows, getDayPapers, proposeTool(recordPapers), proposeTool(recordingPaper), proposeTool(paperTurn), proposeTool(logChange)] as const;
