import "server-only";
import { OWED_SHIFTS, type OwedCell, type OwedShown } from "@/lib/domain/assistant/owed";
import { Refused } from "@/lib/domain/assistant/ask";
import { owedPapers } from "@/lib/server/machinePapers";
import { papersOfDay, recordedDays, trackingInputs } from "@/lib/server/tracking";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { machineName } from "@/lib/tracking/machineDays";
import { rowDept } from "@/lib/tracking/paperGrid";
import { moLines, paperRowLine } from "@/lib/tracking/paperLine";
import { waitingPapers } from "./cards";
import type { Desk } from "./tools";

// The papers a day still owes, as the chat shows them (#1419): what the pages say (R025), and beside it the papers whose
// rows wait for this person's press. Read anew each time it is looked at, so a press moves it.

export async function owedShown(userId: number, day: string, also: readonly number[] = []): Promise<OwedShown | null> {
  const [owed, chips, inputs, papers] = await Promise.all([owedPapers(day), papersOfDay(day), trackingInputs(), waitingPapers(userId, also)]);
  if (!owed || !chips) return null;
  const mos = inputs ? moLines(inputs) : new Map(), waits = new Set<string>(), machines = new Set<string>();
  for (const p of papers) for (const r of [...p.log.map((x) => ({ ...x, line: paperRowLine(x, mos) })), ...p.extra.map((x) => ({ ...x, part: x.item }))]) {
    if (r.date !== day || !r.line) continue;
    waits.add(`${rowDept({ ...r, line: r.line })}|${r.shift}`); machines.add(`${machineName(r.machine).toLowerCase()}|${r.shift}`);
  }
  const has = (list: readonly { dept: string; shift: string }[], dept: string, shift: string) => list.some((m) => m.dept === dept && m.shift === shift);
  const cell = (dept: string, shift: "Day" | "Night"): OwedCell => {
    const lacks = has(owed.missing, dept, shift) || has(owed.later, dept, shift);
    if (lacks && waits.has(`${dept}|${shift}`)) return "waiting";
    if (has(owed.coming, dept, shift)) return "coming";
    if (has(owed.missing, dept, shift)) return "missing";
    if (has(owed.later, dept, shift)) return "later";
    return chips.some((c) => c.dept === dept && (shift === "Day" ? c.day : c.night) === "ok") ? "in" : waits.has(`${dept}|${shift}`) ? "waiting" : "none";
  };
  const depts = [...new Set([...chips.map((c) => c.dept), ...[...waits].map((w) => w.split("|")[0]).filter(Boolean)])];
  return {
    day, rows: depts.map((dept) => ({ dept, Day: cell(dept, "Day"), Night: cell(dept, "Night") })),
    machines: owed.machines.filter((m) => !machines.has(`${machineName(m.machine).toLowerCase()}|${m.shift}`)).map(({ machine, shift, coming }) => ({ machine, shift, coming })),
  };
}

/** The model's own look at it: said in words, and drawn by the app under the answer. */
export async function missingPapers(d: Desk, i: { day?: string }): Promise<string> {
  const f = i.day ? d.ledger.figureOf(i.day) : null, newest = i.day ? undefined : (await recordedDays())?.[0];
  const day = i.day ? (f?.f === "day" ? String(f.v) : i.day) : newest === undefined ? "" : isoOf(newest);
  if (!day) return "No production is recorded in the app yet.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || serialOf(day) === null) throw new Refused("day is written year-month-day, or as the symbol of a day.");
  const owed = await owedShown(d.userId, day, d.cards.map((c) => c.id));
  if (!owed) return "The papers of that day could not be read just now. Say so.";
  showOwed(d, day);
  const of = (state: OwedCell) => owed.rows.flatMap((r) => OWED_SHIFTS.flatMap((s) => (r[s] === state ? [`${r.dept} ${s}`] : [])));
  const said = (state: OwedCell, what: string) => { const list = of(state); return list.length ? `${what} (${d.ledger.figure(list.length, "int", what)}): ${list.join("; ")}.` : ""; };
  const machines = owed.machines.filter((m) => !m.coming);
  return [
    `Papers of ${d.ledger.figure(day, "day", "the day of the papers")}. A department that is not named has handed in its paper, or has no work.`,
    said("missing", "Missing, their shift is over") || "No department's paper is missing.", said("coming", "Said to be coming"), said("waiting", "Read here and waiting for the person's press"), said("later", "Not asked about yet, their shift is not over"),
    machines.length ? `Machines that usually work and wrote nothing (${d.ledger.figure(machines.length, "int", "machines with no paper")}): ${machines.map((m) => `${m.machine} ${m.shift}`).join("; ")}.` : "",
    "The app draws all of it under your answer: say the most important in one or two sentences, with no table.",
  ].filter(Boolean).join("\n");
}

export function showOwed(d: Pick<Desk, "given">, day: string): void {
  if (!d.given.some((g) => g.kind === "owed" && g.day === day)) d.given.push({ kind: "owed", day });
}
