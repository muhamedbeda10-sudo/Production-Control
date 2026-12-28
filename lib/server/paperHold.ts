import "server-only";
import { formatFigure } from "@/lib/domain/format";
import { normMo } from "@/lib/domain/mo";
import type { PaperFile } from "@/lib/server/paperIntake";
import { paperRowFlags } from "@/lib/server/paperIntake";
import { engineTracker, extraRecorded, extraRowFlags, paperMachines, paperRecorded, recordedRows } from "@/lib/server/tracking";
import type { Cell } from "@/lib/tracking/engine";
import { EXTRA_AGAIN, extraCells, extraFlags, extraLineKey, type ExtraDraft } from "@/lib/tracking/extraWork";
import { attCells, logCells, logDraftOf, PAPER_AGAIN, paperFlags, samePeople, type AttDraft, type LogDraft, type RowFlag } from "@/lib/tracking/intake";
import { maybeSaid, repeatSaid, workPool, type WorkRow } from "@/lib/tracking/paperRepeats";

// What of a paper is recorded already (#1419): the recording's own flags (the same line, the same file), and the same
// production written another way on another paper, recorded or waiting beside this one under the same answer. The same
// work with the same figures is held back; whatever else the recording would ask about stays a row of the paper, with
// what is recorded beside it said, and the person's press is the yes.

/** Ends the name of a paper that waits beside this one, in the reason a row is held back. */
const BESIDE = " beside it";

/** The rows under review, by their kinds. */
export interface Rows { log: readonly LogDraft[]; att: readonly AttDraft[]; extra: readonly ExtraDraft[] }
/** A paper of the same answer: its card, its name, the rows it will record (none once they are recorded), and its rows
 *  held back: what they repeat answers for no row of this one. */
export interface Beside extends Rows { id: number; name: string; held: Pick<Rows, "log" | "extra"> }
/** A paper that was saved without these rows, because the one under review has them: here they are recorded or nowhere. */
export interface Gave extends Rows { name: string }
/** By the kinds of the input. */
export interface ByKind<T> { production: T[]; attendance: T[]; extra: T[] }
/** Beside each row, what the recording asks about it (its flag). */
export interface Flags { log: (RowFlag | null)[]; att: (RowFlag | null)[]; extra: (RowFlag | null)[] }
/** With it, why a row is held back and the waiting card that has it, and what is to be looked at. `lost`: the papers saved
 *  without a row that is not on this one any more. */
export interface Found { flags: Flags; held: ByKind<string | null>; by: ByKind<number | null>; looks: ByKind<string[]>; lost: string[] }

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

/** What a row was met with: why it is held back and the waiting card that has it; or only what it may be. `mine`: a paper
 *  was saved without it, so it is not held back whatever is recorded. */
interface Stand { held?: { why: string; by: number | null }; maybe?: string; mine?: true }

export async function foundOf(rows: Rows, files: readonly PaperFile[], beside: readonly Beside[], gave: readonly Gave[] = []): Promise<Found> {
  const { log, att, extra } = rows, lost = new Set<string>();
  const [flags, production, works, machines, again] = await Promise.all([flagsOf(rows, files), logStands(log, beside, gave, lost), extraStands(extra, beside, gave, lost), beside.length && att.length ? paperMachines() : [], extra.length ? paperRecorded(files.map((f) => f.sha256)) : false]);
  const cells = { log: log.map((r) => logCells(r, "")), att: att.map((r) => attCells(r, "")), extra: extra.map((r) => extraCells(r, "")) };
  // the papers beside, one by one, with the name of the one that has the row
  const near = beside.map((b) => {
    const f = paperFlags({ log: b.log.map((r) => logCells(r, "")), att: b.att.map((r) => attCells(r, "")), machines }, cells.log, cells.att);
    return { b, log: f.log, att: f.att, extra: extraFlags(b.extra.map((r): Cell[] => extraCells(r, "")), cells.extra).map(extraFlag) };
  });
  const people = attStands(cells.att, flags.att, near, gave, lost);
  const one = (kind: "log" | "att" | "extra", i: number, s: Stand): { held: string | null; by: number | null; looks: string[] } => {
    if (s.held && !s.mine) return { held: s.held.why, by: s.held.by, looks: [] };
    const own = flags[kind][i]?.why ?? [], also = kind === "extra" && again && !own.length ? [PAPER_AGAIN] : [];
    return { held: null, by: null, looks: [...[...own, ...also].map(said), ...(s.maybe ? [s.maybe] : []), ...near.flatMap((n) => (n[kind][i]?.why ?? []).filter((w) => !w.includes("twice in this review")).map((w) => `${said(w)}, on ${n.b.name}${BESIDE}`))] };
  };
  const all = { production: production.map((s, i) => one("log", i, s)), attendance: people.map((s, i) => one("att", i, s)), extra: works.map((s, i) => one("extra", i, s)) };
  const by = <T>(of: (x: ReturnType<typeof one>) => T): ByKind<T> => ({ production: all.production.map(of), attendance: all.attendance.map(of), extra: all.extra.map(of) });
  return { flags, held: by((x) => x.held), by: by((x) => x.by), looks: by((x) => x.looks), lost: [...lost] };
}

async function logStands(log: readonly LogDraft[], beside: readonly Beside[], gave: readonly Gave[], lost: Set<string>): Promise<Stand[]> {
  if (!log.length && !gave.some((g) => g.log.length)) return [];
  const days = new Set(log.map((r) => r.date)), [recorded, run] = await Promise.all([recordedRows(), engineTracker()]);
  const boms = new Map([...(run?.tr ?? []), ...(run?.lv ?? [])].map((r) => [normMo(r.mo), r.bom])), bomOf = (mo: string) => (mo ? boms.get(normMo(mo)) ?? "" : "");
  const mine = log.map((r) => workOf(r, bomOf)), given = new Set<WorkRow>(), own = workPool(mine);
  for (const g of gave) for (const m of own.take(g.log.map((r) => workOf(r, bomOf)))) { m.same?.forEach((r) => given.add(r)); if (!m.same) lost.add(g.name); }
  const pool = workPool(recorded.filter((e) => !e.voided && !e.extra && e.qty !== null && days.has(e.day)).map((e) => workOf(logDraftOf({ ...e, date: e.day }), bomOf, paperOf(e.source))));
  // in the papers' order: what one of them repeats is taken, and what it records can be repeated by the next
  for (const b of beside) { pool.take(b.held.log.map((r) => workOf(r, bomOf))); pool.add(b.log.map((r) => workOf(r, bomOf, `${b.name}${BESIDE}`, b.id))); }
  // a row the person said is another work takes nothing from the others
  const out: Stand[] = log.map((_, i) => (given.has(mine[i]) ? { mine: true } : {}));
  for (const sure of [false, true]) {
    const at = log.flatMap((r, i) => (!given.has(mine[i]) && !!r.anyway === sure ? [i] : []));
    pool.take(at.map((i) => mine[i])).forEach((m, k) => { out[at[k]] = m.same ? { held: { why: repeatSaid(m.same), by: m.same.find((r) => r.card !== undefined)?.card ?? null } } : m.maybe ? { maybe: maybeSaid(m.maybe) } : {}; });
  }
  return out;
}

/** Extra work, line for line: one recorded line answers for one row over the whole message. */
async function extraStands(extra: readonly (ExtraDraft & { anyway?: boolean })[], beside: readonly Beside[], gave: readonly Gave[], lost: Set<string>): Promise<Stand[]> {
  const key = (r: ExtraDraft) => extraLineKey(extraCells(r, "")), keys = extra.map(key), given = new Set<number>();
  for (const g of gave) for (const r of g.extra) { const i = keys.findIndex((k, j) => k === key(r) && !given.has(j)); if (i < 0) lost.add(g.name); else given.add(i); }
  const free = (extra.length ? await extraRecorded(extra) : []).map((c): { key: string; on: Beside | null } => ({ key: extraLineKey(c), on: null }));
  const take = (k: string) => { const i = free.findIndex((f) => f.key === k); return i < 0 ? null : free.splice(i, 1)[0]; };
  for (const b of beside) { b.held.extra.forEach((r) => take(key(r))); free.push(...b.extra.map((r) => ({ key: key(r), on: b }))); }
  const out: Stand[] = extra.map((_, i) => (given.has(i) ? { mine: true } : {}));
  for (const sure of [false, true]) extra.forEach((r, i) => {
    const f = given.has(i) || !!r.anyway !== sure ? null : take(keys[i]);
    if (f) out[i] = { held: { why: `Recorded already: the same row${f.on ? `, on ${f.on.name}${BESIDE}` : ""}`, by: f.on?.id ?? null } };
  });
  return out;
}

/** Attendance: the same people, as the recording's own flag tells them. */
function attStands(att: readonly (readonly Cell[])[], own: Flags["att"], near: readonly { b: Beside; att: (RowFlag | null)[] }[], gave: readonly Gave[], lost: Set<string>): Stand[] {
  const given = new Set<number>();
  for (const g of gave) for (const r of g.att) { const i = att.findIndex((c, j) => !given.has(j) && samePeople(c, attCells(r, ""))); if (i < 0) lost.add(g.name); else given.add(i); }
  return att.map((_, i) => {
    const twin = near.find((n) => n.att[i]?.same);
    return given.has(i) ? { mine: true } : own[i]?.same ? { held: { why: `Recorded already: ${own[i]!.why.join(", ")}`, by: null } } : twin ? { held: { why: `Recorded already: the same row, on ${twin.b.name}${BESIDE}`, by: twin.b.id } } : {};
  });
}
