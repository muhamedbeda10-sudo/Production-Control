import "server-only";
import { prisma, withAuditReason } from "@/lib/db";
import type { PageShift } from "@/lib/domain/pageDay";
import { factoryNow, type ShiftName } from "@/lib/tracking/intake";
import { ANSWER_SAID, PAPER_ANSWERS, type PaperAnswer } from "@/lib/domain/paperAnswers";
import { answerMark, machineAsks, shiftEnded, type MachineAsk, type Quiet } from "@/lib/tracking/machinePapers";
import type { PaperChip } from "@/lib/tracking/paperChecks";
import { zeroMarks } from "@/lib/tracking/zeroPapers";
import { papersOfDayOf, type MissingPaper, type PapersOfDay } from "@/lib/tracking/papersNudge";
import { logError } from "./errorLog";
import { UserError } from "./errors";
import { noProductionOf } from "./zeroPapers";
import { papersOfDay, recordedRows, trackingInputs } from "./tracking";

// The papers a day still owes (R025, #1326): the departments the engine's list names, and the machines that work the shift
// most days and wrote nothing on it. What a person answers is kept with the accepted findings, audited as they are.

/** A department's paper that has not come in; `half` = the department's other line did hand one in for the shift. */
export interface OwedDept extends MissingPaper { half: boolean; /** The department's rows of the shift that name no line, where a half is owed. */ noLine: number }
/** The day's papers, the machines still asked about, and what was said to be coming. */
export interface OwedPapers extends PapersOfDay {
  /** Of shifts that are over. */ missing: OwedDept[]; /** Expected, their shift not over yet: not asked about. */ later: OwedDept[]; /** Machines said to have not worked. */ quiet: Quiet[];
  /** Machines that wrote nothing on a shift they usually work. */ machines: MachineAsk[]; /** Those of a department whose own paper is missing. */ under: MachineAsk[]; coming: MissingPaper[] }

/** Null when the day's papers could not be read. */
export async function owedPapers(day: string, shift: PageShift = "full", now = new Date()): Promise<OwedPapers | null> {
  const [chips, rows, inputs, answers] = await Promise.all([
    papersOfDay(day).catch(() => null), recordedRows(), trackingInputs(),
    prisma.qualityAccepted.findMany({ where: { OR: PAPER_ANSWERS.map((a) => ({ mark: { startsWith: `${a}|${day}|` } })) }, select: { mark: true } }),
  ]);
  if (!chips) return null;
  // the other shift's chip = expected none
  const papers = papersOfDayOf(day, shift === "full" ? chips : chips.map((c) => ({ ...c, [shift === "day" ? "night" : "day"]: "none" as const }))), marks = new Set(answers.map((a) => a.mark));
  const state = (c: PaperChip, s: ShiftName) => (s === "Day" ? c.day : c.night), at = factoryNow(now);
  const halves = papers.missing.map((m) => ({ ...m, half: chips.some((c) => c.dept === m.dept && c.line !== m.line && state(c, m.shift) === "ok") }));
  const shifts = new Map(await Promise.all([...new Set(halves.filter((m) => m.half).map((m) => m.shift))].map(async (s) => [s, (await noProductionOf(day, s).catch((e: unknown) => { logError("[papers] the rows that name no line were not read", e); return null; }))?.rows ?? []] as const)));
  const all = halves.map((m): OwedDept => ({ ...m, noLine: m.half ? shifts.get(m.shift)?.find((r) => r.dept === m.dept)?.noLine ?? 0 : 0 }));
  const missing = all.filter((m) => shiftEnded(day, m.shift, at));
  // a department, or a line of it, said to have made nothing speaks for the machines that write its paper
  const asked = machineAsks({ day, rows, offDays: String(inputs?.settings.offDays ?? ""), missing: all, none: zeroMarks(inputs?.zero ?? [], day), marks, now: at });
  const shown = <T extends { shift: ShiftName }>(xs: T[]) => xs.filter((x) => shift === "full" || x.shift.toLowerCase() === shift);
  return { ...papers, missing, later: all.filter((m) => !missing.includes(m)), machines: shown(asked.asks), under: shown(asked.under), quiet: shown(asked.quiet), coming: missing.filter((m) => marks.has(answerMark("coming", day, m.shift, m.dept))) };
}

/** Every paper of the day that is not in, its shift over or not: what a report that goes out early still lacks. */
export const notIn = (p: OwedPapers): MissingPaper[] => [...p.missing, ...p.later].map(({ dept, line, shift }) => ({ dept, line, shift }));

/** What a day owes, in one count: a department's paper of a shift once, whatever lines it is for. */
export const owedCount = (p: Pick<OwedPapers, "missing" | "machines">) => new Set(p.missing.map((m) => `${m.dept}|${m.shift}`)).size + p.machines.length;

/** Keeps an answer about a machine's or a department's paper; one answer takes the place of the other. */
export async function answerPaper(x: { day: string; shift: ShiftName; who: string; say: PaperAnswer }, by: string | null): Promise<string> {
  const owed = await owedPapers(x.day), dept = owed?.missing.find((m) => m.dept === x.who && m.shift === x.shift), asked = [...(owed?.machines ?? []), ...(owed?.under ?? [])].some((m) => m.machine === x.who && m.shift === x.shift);
  if (!dept && !asked) throw new UserError("This paper is asked about no more: refresh the page.", "stale");
  if (dept && x.say === "nowork") throw new UserError("A department that made nothing is said on its own paper.");
  const mark = answerMark(x.say, x.day, x.shift, x.who), other = PAPER_ANSWERS.filter((a) => a !== x.say).map((a) => answerMark(a, x.day, x.shift, x.who)), { reason } = ANSWER_SAID[x.say], kept = { count: 1, reason, acceptedBy: by };
  await withAuditReason(reason, () => prisma.$transaction([prisma.qualityAccepted.deleteMany({ where: { mark: { in: other } } }), prisma.qualityAccepted.upsert({ where: { mark }, create: { mark, ...kept }, update: kept })]));
  return mark;
}

/** An answer taken back: the paper is asked about again. */
export async function askAgain(x: { day: string; shift: ShiftName; who: string }): Promise<void> {
  await prisma.qualityAccepted.deleteMany({ where: { mark: { in: PAPER_ANSWERS.map((a) => answerMark(a, x.day, x.shift, x.who)) } } });
}
