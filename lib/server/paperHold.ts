import "server-only";
import { formatFigure } from "@/lib/domain/format";
import { programWord, projectsOf } from "@/lib/domain/rules/cuttingPrograms";
import { normMo } from "@/lib/domain/mo";
import type { PaperFile } from "@/lib/server/paperIntake";
import { paperRowFlags } from "@/lib/server/paperIntake";
import { engineTracker, extraRecorded, extraRowFlags, paperMachines, paperRecorded, recordedRows, trackingInputs } from "@/lib/server/tracking";
import type { Cell } from "@/lib/tracking/engine";
import { EXTRA_AGAIN, extraCells, extraFlags, extraLineKey, type ExtraDraft } from "@/lib/tracking/extraWork";
import { attCells, logCells, logDraftOf, PAPER_AGAIN, paperFlags, samePeople, type AttDraft, type LogDraft, type RowFlag } from "@/lib/tracking/intake";
import { maybeSaid, meetRows, repeatSaid, totalSaid, type WorkRow } from "@/lib/tracking/paperRepeats";

// What of a paper is recorded already (#1419): the recording's own flags (the same line, the same file), and the same
// production written another way on another paper, recorded or waiting beside this one under the same answer. The same
// work with the same figures is held back; whatever else the recording would ask about stays a row of the paper, with
// what is recorded beside it said, and the person's press is the yes.

/** Ends the name of a paper that waits beside this one, in the reason a row is held back. */
const BESIDE = " beside it";

/** The rows under review, by their kinds. */
export interface Rows { log: readonly LogDraft[]; att: readonly AttDraft[]; extra: readonly ExtraDraft[] }
/** A paper that waits beside this one under the same answer: its card, its name, and the rows it will record. */
export interface Beside extends Rows { id: number; name: string }
/** The waiting cards that have a row; `total`: it is one figure of rows that stand on more than one paper. */
export interface By { cards: number[]; total?: true }
/** By the kinds of the input. */
export interface ByKind<T> { production: T[]; attendance: T[]; extra: T[] }
/** Beside each row, what the recording asks about it (its flag). */
export interface Flags { log: (RowFlag | null)[]; att: (RowFlag | null)[]; extra: (RowFlag | null)[] }
/** With it, why a row is held back and the waiting cards that have it, and what is to be looked at. */
export interface Found { flags: Flags; held: ByKind<string | null>; by: ByKind<By | null>; looks: ByKind<string[]> }

export const NO_ROWS: Rows = { log: [], att: [], extra: [] };
const paperOf = (source: string): string => source.trim() || "a row typed on Records";
const workOf = (r: LogDraft, bomOf: (mo: string) => string, where = "", card?: number): WorkRow => ({
  day: r.date, shift: r.shift, stage: r.stage, machine: r.machine, part: r.part, partsNo: r.partsNo, qty: r.qty ?? 0, mo: r.mo, bom: r.bom || bomOf(r.mo), fg: r.fg,
  where: `${where}, ${r.stage}${r.machine ? ` ${r.machine}` : ""}, ${formatFigure(r.qty ?? 0)}`, card,
});
const said = (why: string) => why.charAt(0).toUpperCase() + why.slice(1);
const extraFlag = (why: string[] | null): RowFlag | null => (why ? { why, again: true, replaces: false, ...(why.includes(EXTRA_AGAIN) && { same: true as const }) } : null);

/** What the recording asks about the rows: the same check it makes at the save. */
export async function flagsOf({ log, att, extra }: Rows, files: readonly PaperFile[]): Promise<Flags> {
  const [flags, more] = await Promise.all([paperRowFlags(log, att, files), extraRowFlags(extra)]);
  return { log: log.map((_, i) => flags?.log[i] ?? null), att: att.map((_, i) => flags?.att[i] ?? null), extra: extra.map((_, i) => extraFlag(more[i] ?? null)) };
}

/** What a row was met with: why it is held back and the waiting cards that have it; or only what it may be. */
interface Stand { held?: { why: string; by: By | null }; maybe?: string }
const byOf = (cards: readonly (number | undefined)[]): By | null => {
  const wait = [...new Set(cards.filter((c) => c !== undefined))];
  return wait.length ? { cards: wait, ...(new Set(cards).size > 1 && { total: true as const }) } : null;
};

/** `apart`: rows recorded from papers after this one, of which the person said that they are another work than its own. */
export async function foundOf(rows: Rows, files: readonly PaperFile[], beside: readonly Beside[], apart: Rows = NO_ROWS): Promise<Found> {
  const { log, att, extra } = rows;
  const [flags, production, works, machines, again] = await Promise.all([flagsOf(rows, files), logStands(log, beside, apart.log), extraStands(extra, beside, apart.extra), beside.length && att.length ? paperMachines() : [], extra.length ? paperRecorded(files.map((f) => f.sha256)) : false]);
  const cells = { log: log.map((r) => logCells(r, "")), att: att.map((r) => attCells(r, "")), extra: extra.map((r) => extraCells(r, "")) };
  // the papers beside, one by one, with the name of the one that has the row
  const near = beside.map((b) => {
    const f = paperFlags({ log: b.log.map((r) => logCells(r, "")), att: b.att.map((r) => attCells(r, "")), machines }, cells.log, cells.att);
    return { b, log: f.log, att: f.att, extra: extraFlags(b.extra.map((r): Cell[] => extraCells(r, "")), cells.extra).map(extraFlag) };
  });
  const people = attStands(cells.att, flags.att, near, apart.att.length ? (await trackingInputs())?.att ?? [] : [], apart.att.map((r) => attCells(r, "")));
  const one = (kind: "log" | "att" | "extra", i: number, s: Stand): { held: string | null; by: By | null; looks: string[] } => {
    if (s.held) return { held: s.held.why, by: s.held.by, looks: [] };
    const own = flags[kind][i]?.why ?? [], also = kind === "extra" && again && !own.length ? [PAPER_AGAIN] : [];
    return { held: null, by: null, looks: [...[...own, ...also].map(said), ...(s.maybe ? [s.maybe] : []), ...near.flatMap((n) => (n[kind][i]?.why ?? []).filter((w) => !w.includes("twice in this review")).map((w) => `${said(w)}, on ${n.b.name}${BESIDE}`))] };
  };
  const all = { production: production.map((s, i) => one("log", i, s)), attendance: people.map((s, i) => one("att", i, s)), extra: works.map((s, i) => one("extra", i, s)) };
  const by = <T>(of: (x: ReturnType<typeof one>) => T): ByKind<T> => ({ production: all.production.map(of), attendance: all.attendance.map(of), extra: all.extra.map(of) });
  return { flags, held: by((x) => x.held), by: by((x) => x.by), looks: by((x) => x.looks) };
}

async function logStands(log: readonly LogDraft[], beside: readonly Beside[], apart: readonly LogDraft[]): Promise<Stand[]> {
  if (!log.length) return [];
  const days = new Set(log.map((r) => r.date)), [recorded, run, inputs] = await Promise.all([recordedRows(), engineTracker(), trackingInputs()]);
  const boms = new Map([...(run?.tr ?? []), ...(run?.lv ?? [])].map((r) => [normMo(r.mo), r.bom])), bomOf = (mo: string) => (mo ? boms.get(normMo(mo)) ?? "" : "");
  // a cutting program is written by its number, its name or another word: compared, it is one (ADR 0150)
  const projects = projectsOf(inputs?.settings.programs ?? []), fgs = new Map((run?.lv ?? []).map((r) => [normMo(r.mo), r.fgCode]));
  const work = (r: LogDraft, where?: string, card?: number) => workOf({ ...r, part: programWord(projects, r.stage, r.fg || (r.mo ? fgs.get(normMo(r.mo)) : ""), r.part) ?? r.part }, bomOf, where, card);
  const mine = log.map((r) => work(r));
  const known = recorded.filter((e) => !e.voided && !e.extra && e.qty !== null && days.has(e.day)).map((e) => work(logDraftOf({ ...e, date: e.day }), paperOf(e.source)));
  const others = new Set(apart.length ? meetRows(known)(apart.map((r) => work(r))).flatMap((m) => m.same ?? []) : []);
  // what a paper before this one repeats stands for this one too: three papers may write one piece of work
  const meet = meetRows([...known.filter((r) => !others.has(r)), ...beside.flatMap((b) => b.log.map((r) => work(r, `${b.name}${BESIDE}`, b.id)))]);
  // a row the person said is another work takes nothing from the others
  const out: Stand[] = log.map(() => ({}));
  for (const sure of [false, true]) {
    const at = log.flatMap((r, i) => (!!r.anyway === sure ? [i] : []));
    meet(at.map((i) => mine[i])).forEach((m, k) => { out[at[k]] = m.same ? { held: { why: repeatSaid(m.same), by: byOf(m.same.map((r) => r.card)) } } : m.maybe ? { maybe: maybeSaid(m.maybe) } : m.total ? { maybe: totalSaid(mine[at[k]], m.total) } : {}; });
  }
  return out;
}

/** Extra work, line for line: one recorded line answers for one row of a paper, and again for the next paper. */
async function extraStands(extra: readonly (ExtraDraft & { anyway?: boolean })[], beside: readonly Beside[], apart: readonly ExtraDraft[]): Promise<Stand[]> {
  if (!extra.length) return [];
  const key = (r: ExtraDraft) => extraLineKey(extraCells(r, ""));
  const free = [...(await extraRecorded(extra)).map((c): { key: string; on?: Beside } => ({ key: extraLineKey(c) })), ...beside.flatMap((b) => b.extra.map((r) => ({ key: key(r), on: b })))];
  const take = (k: string) => { const i = free.findIndex((f) => f.key === k); return i < 0 ? null : free.splice(i, 1)[0]; };
  apart.forEach((r) => take(key(r)));
  const out: Stand[] = extra.map(() => ({}));
  for (const sure of [false, true]) extra.forEach((r, i) => {
    const f = !!r.anyway === sure ? take(key(r)) : null;
    if (f) out[i] = { held: { why: `Recorded already: the same row${f.on ? `, on ${f.on.name}${BESIDE}` : ""}`, by: byOf([f.on?.id]) } };
  });
  return out;
}

/** Attendance: the same people, as the recording's own flag tells them. */
function attStands(att: readonly (readonly Cell[])[], own: Flags["att"], near: readonly { b: Beside; att: (RowFlag | null)[] }[], recorded: readonly (readonly Cell[])[], apart: readonly (readonly Cell[])[]): Stand[] {
  return att.map((c, i) => {
    const twin = near.find((n) => n.att[i]?.same), same = (of: readonly (readonly Cell[])[]) => of.filter((r) => samePeople(c, r)).length;
    // each crew the person said is another one is one recorded row the less
    const other = same(apart) > 0 && same(recorded) <= same(apart);
    return own[i]?.same && !other ? { held: { why: `Recorded already: ${own[i]!.why.join(", ")}`, by: null } } : twin ? { held: { why: `Recorded already: the same row, on ${twin.b.name}${BESIDE}`, by: byOf([twin.b.id]) } } : {};
  });
}
