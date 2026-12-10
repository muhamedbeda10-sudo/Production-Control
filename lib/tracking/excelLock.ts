// The Excel lock (H5 S4): a fingerprint of the report file (the Dashboard's Excel download) for every recorded day of an
// inputs set, made as the server makes it (lib/server/tracking.ts makeBook: every recorded day of the day's month x every
// shift, the day's whole-day run as the newest). Each part of the file (every sheet's XML, the shared strings, ...) is
// hashed, so a change to any cell, formula or style shows by its day and part. Two locks of the same inputs must be equal.
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { ENG, type TrackInputs, type TrackOutput } from "./engine";
import { bookRun, monthLabel, reportBook, type BookRun } from "./excelReport";
import { SHIFTS } from "./views";

/** `parts["<day serial>|<part of the file>"]` = sha256 (hex) of its bytes. */
export interface ExcelLock { days: number[]; parts: Record<string, string> }

const sha = (b: string | Uint8Array): string => createHash("sha256").update(b).digest("hex");

/** Take the Excel lock of an inputs set with the report template's bytes. */
export async function takeExcelLock(inp: TrackInputs, template: Uint8Array): Promise<ExcelLock> {
  const days = ENG.logDays(inp), parts: Record<string, string> = {};
  const outs = new Map<string, TrackOutput>();
  const runOf = (day: number, shift: string) => {
    const k = `${day}|${shift}`;
    let o = outs.get(k);
    if (!o) { o = ENG.computeAll({ ...inp, rd: day, shift }); outs.set(k, o); }
    return o;
  };
  for (const rd of days) {
    const month = days.filter((d) => monthLabel(d) === monthLabel(rd));
    const runs: BookRun[] = month.flatMap((day) => SHIFTS.map((s) => bookRun(day, s.engine, runOf(day, s.engine))));
    const bytes = await reportBook({ template, inp, runs, newest: runOf(rd, SHIFTS[0].engine), allDays: days });
    const zip = await JSZip.loadAsync(bytes);
    for (const name of Object.keys(zip.files).sort()) {
      const f = zip.files[name];
      if (!f.dir) parts[`${rd}|${name}`] = sha(await f.async("uint8array"));
    }
  }
  return { days, parts };
}

/** The parts that differ between two locks of the same inputs ('<day>|<part>', with ': missing' / ': new'). */
export function diffExcelLocks(before: ExcelLock, after: ExcelLock): string[] {
  const out: string[] = [];
  if (JSON.stringify(before.days) !== JSON.stringify(after.days)) out.push("days: the recorded days differ");
  for (const k of [...new Set([...Object.keys(before.parts), ...Object.keys(after.parts)])].sort())
    if (before.parts[k] !== after.parts[k]) out.push(!(k in after.parts) ? `${k}: missing` : !(k in before.parts) ? `${k}: new` : k);
  return out;
}
