import "server-only";
import { formatFigure } from "@/lib/domain/format";
import { normMo } from "@/lib/domain/mo";
import type { PaperFile } from "@/lib/server/paperIntake";
import { paperRowFlags } from "@/lib/server/paperIntake";
import { engineTracker, extraRowFlags, paperMachines, recordedRows } from "@/lib/server/tracking";
import type { Cell } from "@/lib/tracking/engine";
import { EXTRA_AGAIN, extraCells, extraFlags, type ExtraDraft } from "@/lib/tracking/extraWork";
import { attCells, logCells, logDraftOf, PAPER_AGAIN, paperFlags, type AttDraft, type LogDraft, type RowFlag } from "@/lib/tracking/intake";
import { maybeSaid, repeatSaid, workPool, type Met, type WorkRow } from "@/lib/tracking/paperRepeats";

// What of a paper is recorded already (#1419): the recording's own flags (the same line, the same file), and the same
// production written another way on another paper, recorded or waiting beside this one under the same answer. The same
// work with the same figures is held back; whatever else the recording would ask about stays a row of the paper, with
// what is recorded beside it said, and the person's press is the yes.

/** Ends the name of a paper that waits beside this one, in the reason a row is held back. */
const BESIDE = " beside it";

/** The rows under review, by their kinds. */
export interface Rows { log: readonly LogDraft[]; att: readonly AttDraft[]; extra: readonly ExtraDraft[] }
/** A paper of the same answer: its card, its name, the rows it will record (none once they are recorded), and its
 *  production rows held back: what they repeat answers for no row of this one. */
export interface Beside extends Rows { id: number; name: string; held: readonly LogDraft[] }
/** By the kinds of the input. */
export interface ByKind<T> { production: T[]; attendance: T[]; extra: T[] }
/** Beside each row, what the recording asks about it (its flag). */
export interface Flags { log: (RowFlag | null)[]; att: (RowFlag | null)[]; extra: (RowFlag | null)[] }
/** With it, why a row is held back and the waiting card that has it, and what is to be looked at. */
export interface Found { flags: Flags; held: ByKind<string | null>; by: ByKind<number | null>; looks: ByKind<string[]> }

const paperOf = (source: string): string => source.trim() || "a row typed on Records";
const workOf = (r: LogDraft, bomOf: (mo: string) => string, where = "", card?: number): WorkRow => ({
  day: r.date, shift: r.shift, stage: r.stage, machine: r.machine, part: r.part, partsNo: r.partsNo, qty: r.qty ?? 0, mo: r.mo, bom: r.bom || bomOf(r.mo), fg: r.fg,
  where: `${where}, ${r.stage}${r.machine ? ` ${r.machine}` : ""}, ${formatFigure(r.qty ?? 0)}`, card,
});
const said = (why: string) => why.charAt(0).toUpperCase() + why.slice(1);

/** What the recording asks about the rows: the same check it makes at the save. */
export async function flagsOf({ log, att, extra }: Rows, files: readonly PaperFile[]): Promise<Flags> {
  const [flags, more] = await Promise.all([paperRowFlags(log, att, files), extraRowFlags(extra)]);
  return {
    log: log.map((_, i) => flags?.log[i] ?? null), att: att.map((_, i) => flags?.att[i] ?? null),
    extra: extra.map((_, i) => (more[i] ? { why: more[i]!, again: true, replaces: false, ...(more[i]!.includes(EXTRA_AGAIN) && { same: true as const }) } : null)),
  };
}

export async function foundOf(rows: Rows, files: readonly PaperFile[], beside: readonly Beside[]): Promise<Found> {
  const { log, att, extra } = rows, [flags, met, machines] = await Promise.all([flagsOf(rows, files), metOf(log, beside), beside.length && att.length ? paperMachines() : []]);
  const cells = { log: log.map((r) => logCells(r, "")), att: att.map((r) => attCells(r, "")), extra: extra.map((r) => extraCells(r, "")) };
  // the papers beside, one by one, with the name of the one that has the row
  const near = beside.map((b) => {
    const f = paperFlags({ log: b.log.map((r) => logCells(r, "")), att: b.att.map((r) => attCells(r, "")), machines }, cells.log, cells.att), more = extraFlags(b.extra.map((r): Cell[] => extraCells(r, "")), cells.extra);
    return { b, log: f.log, att: f.att, extra: more.map((why): RowFlag | null => (why ? { why, again: true, replaces: false, ...(why.includes(EXTRA_AGAIN) && { same: true }) } : null)) };
  });
  const one = (kind: "log" | "att" | "extra", i: number): { held: string | null; by: number | null; looks: string[] } => {
    const own = flags[kind][i], m = kind === "log" ? met[i] : null;
    if (m?.same) return { held: repeatSaid(m.same), by: m.same.find((r) => r.card !== undefined)?.card ?? null, looks: [] };
    // a line of production is met row by row: the same one twice, recorded once, is held back once
    if (own?.same && (kind !== "log" || own.why.includes(PAPER_AGAIN))) return { held: `Recorded already: ${own.why.join(", ")}`, by: null, looks: [] };
    const twin = kind === "log" ? undefined : near.find((n) => n[kind][i]?.same);
    if (twin) return { held: `Recorded already: the same row, on ${twin.b.name}${BESIDE}`, by: twin.b.id, looks: [] };
    const twice = (w: string) => w.includes("twice in this review");
    return { held: null, by: null, looks: [...(own?.why ?? []).map(said), ...(m?.maybe ? [maybeSaid(m.maybe)] : []), ...near.flatMap((n) => (n[kind][i]?.why ?? []).filter((w) => !twice(w)).map((w) => `${said(w)}, on ${n.b.name}${BESIDE}`))] };
  };
  const all = { production: log.map((_, i) => one("log", i)), attendance: att.map((_, i) => one("att", i)), extra: extra.map((_, i) => one("extra", i)) };
  const by = <T>(of: (x: ReturnType<typeof one>) => T): ByKind<T> => ({ production: all.production.map(of), attendance: all.attendance.map(of), extra: all.extra.map(of) });
  return { flags, held: by((x) => x.held), by: by((x) => x.by), looks: by((x) => x.looks) };
}

async function metOf(log: readonly LogDraft[], beside: readonly Beside[]): Promise<Met[]> {
  if (!log.length) return [];
  const days = new Set(log.map((r) => r.date)), [recorded, run] = await Promise.all([recordedRows(), engineTracker()]);
  const boms = new Map([...(run?.tr ?? []), ...(run?.lv ?? [])].map((r) => [normMo(r.mo), r.bom])), bomOf = (mo: string) => (mo ? boms.get(normMo(mo)) ?? "" : "");
  const pool = workPool(recorded.filter((e) => !e.voided && !e.extra && e.qty !== null && days.has(e.day)).map((e) => workOf(logDraftOf({ ...e, date: e.day }), bomOf, paperOf(e.source))));
  // in the papers' order: what one of them repeats is taken, and what it records can be repeated by the next
  for (const b of beside) { pool.take(b.held.map((r) => workOf(r, bomOf))); pool.add(b.log.map((r) => workOf(r, bomOf, `${b.name}${BESIDE}`, b.id))); }
  // a row the person said is another work takes nothing from the others
  const asked = pool.take(log.filter((r) => !r.anyway).map((r) => workOf(r, bomOf))), sure = pool.take(log.filter((r) => r.anyway).map((r) => workOf(r, bomOf)));
  return log.map((r) => (r.anyway ? sure : asked).shift()!);
}
