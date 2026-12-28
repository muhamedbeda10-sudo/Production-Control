import "server-only";
import { formatFigure } from "@/lib/domain/format";
import { normMo } from "@/lib/domain/mo";
import type { PaperFile } from "@/lib/server/paperIntake";
import { paperRowFlags } from "@/lib/server/paperIntake";
import { engineTracker, extraRowFlags, paperMachines, recordedRows } from "@/lib/server/tracking";
import type { Cell } from "@/lib/tracking/engine";
import { extraCells, extraFlags, type ExtraDraft } from "@/lib/tracking/extraWork";
import { attCells, logCells, logDraftOf, paperFlags, type AttDraft, type LogDraft, type RowFlag } from "@/lib/tracking/intake";
import { repeatSaid, repeatsOf, type WorkRow } from "@/lib/tracking/paperRepeats";

// What of a paper is recorded already (#1419): the recording's own flags (the same line, the same file), and the same
// production written another way on another paper, recorded or waiting beside this one under the same answer.

/** Ends the name of a paper that waits beside this one, in the reason a row is held back. */
export const BESIDE = " beside it";

/** The rows under review, by their kinds. */
export interface Rows { log: readonly LogDraft[]; att: readonly AttDraft[]; extra: readonly ExtraDraft[] }
/** A paper that waits to be recorded beside this one: its name, and the rows it will record. */
export interface Beside extends Rows { name: string }
/** Beside each row, what the recording asks about it (its flag), and whether it repeats work of another paper. */
export interface Found { log: (RowFlag | null)[]; att: (RowFlag | null)[]; extra: (RowFlag | null)[]; repeats: (string | null)[]; }

const paperOf = (source: string): string => source.trim() || "a row typed on Records";
const workOf = (r: LogDraft, bomOf: (mo: string) => string, where: string): WorkRow => ({
  day: r.date, shift: r.shift, stage: r.stage, machine: r.machine, part: r.part, partsNo: r.partsNo, qty: r.qty ?? 0, mo: r.mo, bom: r.bom || bomOf(r.mo), fg: r.fg,
  where: `${where}, ${r.stage}${r.machine ? ` ${r.machine}` : ""}, ${formatFigure(r.qty ?? 0)}`,
});
const askOf = (why: string): RowFlag => ({ why: [why], again: true, replaces: false });

export async function foundOf({ log, att, extra }: Rows, files: readonly PaperFile[], beside: readonly Beside[] = []): Promise<Found> {
  const [flags, more, repeats, machines] = await Promise.all([paperRowFlags(log, att, files), extraRowFlags(extra), log.length ? repeatsFor(log, beside) : [], beside.length && att.length ? paperMachines() : []]);
  const cells = { log: log.map((r) => logCells(r, "")), att: att.map((r) => attCells(r, "")), extra: extra.map((r) => extraCells(r, "")) };
  const out: Found = { log: log.map((_, i) => flags?.log[i] ?? null), att: att.map((_, i) => flags?.att[i] ?? null), extra: extra.map((_, i) => (more[i] ? { why: more[i]!, again: true, replaces: false } : null)), repeats };
  // the papers beside, one by one: the row is held with the name of the one that has it
  for (const b of beside) {
    const his = paperFlags({ log: b.log.map((r) => logCells(r, "")), att: b.att.map((r) => attCells(r, "")), machines }, cells.log, cells.att), theirs = extraFlags(b.extra.map((r): Cell[] => extraCells(r, "")), cells.extra);
    const put = (at: (RowFlag | null)[], found: readonly (readonly string[] | null | undefined)[]) => found.forEach((why, i) => {
      const said = why?.filter((w) => !w.includes("twice in this review"));
      if (!at[i] && said?.length) at[i] = askOf(`${said[0].startsWith("already") ? "The same row" : said[0].replace(/ already recorded.*$/, "")}, on ${b.name}${BESIDE}`);
    });
    put(out.log, his.log.map((f) => f?.why)); put(out.att, his.att.map((f) => f?.why)); put(out.extra, theirs);
  }
  return out;
}

async function repeatsFor(log: readonly LogDraft[], beside: readonly Beside[]): Promise<(string | null)[]> {
  const days = new Set(log.map((r) => r.date)), [recorded, run] = await Promise.all([recordedRows(), engineTracker()]);
  const boms = new Map([...(run?.tr ?? []), ...(run?.lv ?? [])].map((r) => [normMo(r.mo), r.bom])), bomOf = (mo: string) => (mo ? boms.get(normMo(mo)) ?? "" : "");
  const was = recorded.filter((e) => !e.voided && !e.extra && e.qty !== null && days.has(e.day)).map((e) => workOf(logDraftOf({ ...e, date: e.day }), bomOf, paperOf(e.source)));
  const waiting = beside.flatMap((b) => b.log.filter((r) => days.has(r.date)).map((r) => workOf(r, bomOf, `${b.name}${BESIDE}`)));
  return repeatsOf(log.map((r) => workOf(r, bomOf, "")), [...was, ...waiting]).map((of) => (of ? repeatSaid(of) : null));
}
