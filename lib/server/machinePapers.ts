import "server-only";
import { prisma, withAuditReason } from "@/lib/db";
import type { PageShift } from "@/lib/domain/pageDay";
import { factoryNow, type ShiftName } from "@/lib/tracking/intake";
import { ANSWER_SAID, PAPER_ANSWERS, type PaperAnswer } from "@/lib/domain/paperAnswers";
import { answerMark, machineAsks, shiftEnded, type MachineAsk, type Quiet } from "@/lib/tracking/machinePapers";
import type { PaperChip } from "@/lib/tracking/paperChecks";
import { papersOfDayOf, type MissingPaper, type PapersOfDay } from "@/lib/tracking/papersNudge";
import { UserError } from "./errors";
import { papersOfDay, recordedRows, trackingInputs } from "./tracking";

// The papers a day still owes (R025, #1326): the departments the engine's list names, and the machines that work the shift
// most days and wrote nothing on it. What a person answers is kept with the accepted findings, audited as they are.

/** A department's paper that has not come in; `half` = the department's other line did hand one in for the shift. */
export interface OwedDept extends MissingPaper { half: boolean }
/** The day's papers, the machines still asked about, and what was said to be coming. */
export interface OwedPapers extends PapersOfDay {
  /** Of shifts that are over. */ missing: OwedDept[]; /** Expected, their shift not over yet: not asked about. */ later: OwedDept[]; /** Said to have not worked: a machine, or half a department. */ quiet: Quiet[];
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
  const all = papers.missing.map((m): OwedDept => ({ ...m, half: chips.some((c) => c.dept === m.dept && c.line !== m.line && state(c, m.shift) === "ok") }));
  const said = all.filter((m) => m.half && marks.has(answerMark("nowork", day, m.shift, m.dept))), open = all.filter((m) => !said.includes(m)), missing = open.filter((m) => shiftEnded(day, m.shift, at));
  // a half said to have not worked speaks for the machines that write its paper too
  const asked = machineAsks({ day, rows, offDays: String(inputs?.settings.offDays ?? ""), missing: all, marks, now: at });
  const shown = <T extends { shift: ShiftName }>(xs: T[]) => xs.filter((x) => shift === "full" || x.shift.toLowerCase() === shift);
  return { ...papers, expected: papers.expected - said.length, missing, later: open.filter((m) => !missing.includes(m)), machines: shown(asked.asks), under: shown(asked.under).filter((u) => open.some((m) => m.dept === u.dept && m.shift === u.shift)), quiet: [...said.map((m) => ({ who: m.dept, shift: m.shift })), ...shown(asked.quiet)], coming: missing.filter((m) => marks.has(answerMark("coming", day, m.shift, m.dept))) };
}

/** Every paper of the day that is not in, its shift over or not: what a report that goes out early still lacks. */
export const notIn = (p: OwedPapers): MissingPaper[] => [...p.missing, ...p.later].map(({ dept, line, shift }) => ({ dept, line, shift }));

/** What a day owes, in one count: a department's paper of a shift once, whatever lines it is for. */
export const owedCount = (p: Pick<OwedPapers, "missing" | "machines">) => new Set(p.missing.map((m) => `${m.dept}|${m.shift}`)).size + p.machines.length;

/** Keeps an answer about a machine's or a department's paper; one answer takes the place of the other. */
export async function answerPaper(x: { day: string; shift: ShiftName; who: string; say: PaperAnswer }, by: string | null): Promise<string> {
  const owed = await owedPapers(x.day), dept = owed?.missing.find((m) => m.dept === x.who && m.shift === x.shift), asked = [...(owed?.machines ?? []), ...(owed?.under ?? [])].some((m) => m.machine === x.who && m.shift === x.shift);
  if (!dept && !asked) throw new UserError("This paper is asked about no more: refresh the page.", "stale");
  if (dept && !dept.half && x.say === "nowork") throw new UserError("A department that made nothing is said on its own paper.");
  const mark = answerMark(x.say, x.day, x.shift, x.who), other = PAPER_ANSWERS.filter((a) => a !== x.say).map((a) => answerMark(a, x.day, x.shift, x.who)), { reason } = ANSWER_SAID[x.say], kept = { count: 1, reason, acceptedBy: by };
  await withAuditReason(reason, () => prisma.$transaction([prisma.qualityAccepted.deleteMany({ where: { mark: { in: other } } }), prisma.qualityAccepted.upsert({ where: { mark }, create: { mark, ...kept }, update: kept })]));
  return mark;
}

/** An answer taken back: the paper is asked about again. */
export async function askAgain(x: { day: string; shift: ShiftName; who: string }): Promise<void> {
  await prisma.qualityAccepted.deleteMany({ where: { mark: { in: PAPER_ANSWERS.map((a) => answerMark(a, x.day, x.shift, x.who)) } } });
}
