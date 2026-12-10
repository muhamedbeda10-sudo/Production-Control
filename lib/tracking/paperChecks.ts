// What the Paper gaps tab used to show, moved where Beda works (09-12 15:25, D208): the papers a day expects, as a strip
// in Read papers; a production row whose stage would go past the stage before it, as a warning on that row; and the two
// lists of what the papers leave open (TX supplied with no painting record, recorded below a later stage) on Delayed MOs.
// All of it is read from the engine's own Paper gaps result (out.gaps, a whole-day run): no rule of its own here.
import type { Cell, Grid, TrackOutput } from "./engine";
import type { LogDraft } from "./intake";

const str = (c: Cell | undefined) => (c === undefined || c === null ? "" : String(c));
const lc = (c: Cell | undefined) => str(c).trim().toLowerCase();
const num = (c: Cell | undefined) => (typeof c === "number" ? c : Number(str(c).replace(/,/g, "")) || 0);

/** One section of the Paper gaps result: its title row (S) down to the next title, without the gap row closing it. */
function gapsSection(out: TrackOutput, title: RegExp): Grid {
  const rows = (out.gaps?.rows ?? []) as Grid;
  const i = rows.findIndex((r) => r[0] === "S" && title.test(str(r[1])));
  if (i < 0) return [];
  let j = i + 1;
  while (j < rows.length && rows[j][0] !== "S") j++;
  while (j > i + 1 && rows[j - 1][0] === "E") j--;
  return rows.slice(i, j);
}

const PAPERS = /^PAPERS AND ATTENDANCE/;
const SUPPLIED = /SUPPLIED TO AREA 2 WITH NO PAINTING RECORD/;
const BELOW = /^RECORDED BELOW A LATER STAGE/;

/** Delayed MOs' two extra lists (whole-day runs only: a one-shift run has no Paper gaps result). */
export function delayedExtras(out: TrackOutput): Grid {
  return [gapsSection(out, SUPPLIED), gapsSection(out, BELOW)].flatMap((s) => (s.length ? [["E"], ...s] : []));
}

export type PaperState = "ok" | "missing" | "none";
/** A department + line the expected-papers list names, and its Day / Night paper on the day. */
export interface PaperChip { dept: string; line: string; day: PaperState; night: PaperState }

const stateOf = (c: Cell | undefined): PaperState => {
  const t = str(c).trim();
  return !t || t === "—" ? "none" : /NOT RECEIVED/i.test(t) ? "missing" : "ok";
};

/** The papers the day expects (the engine's 'Papers and attendance' table): a received paper is ok, an expected one
 *  not received yet is missing; departments the list does not expect on the day are left out. */
export function expectedPapers(out: TrackOutput): PaperChip[] {
  return gapsSection(out, PAPERS)
    .filter((r) => r[0] === "D" || r[0] === "W")
    .map((r) => ({ dept: str(r[1]), line: str(r[2]), day: stateOf(r[3]), night: stateOf(r[4]), note: str(r[11]) }))
    .filter((p) => !/not on the expected list|line is not known/.test(p.note) && (p.day !== "none" || p.night !== "none"))
    .map(({ dept, line, day, night }) => ({ dept, line, day, night }));
}

interface Below { mo: string; comp: string; stage: string; done: number; later: string; laterDone: number; open: number; fg: string }

/** The engine's 'recorded below a later stage' rows: per MO + component, an earlier stage with fewer pieces than a later one. */
function belowList(out: TrackOutput): Below[] {
  return gapsSection(out, BELOW).filter((r) => r[0] === "B").map((r) => ({
    mo: str(r[2]), comp: str(r[4]), stage: str(r[5]), done: num(r[6]), later: str(r[7]), laterDone: num(r[8]), open: num(r[10]), fg: str(r[11]),
  }));
}

const moNo = (s: string) => /\d{4,}(-\d+)?/.exec(s)?.[0] ?? "";

/** Whether a production row is about this MO + component at the later stage that went past the short one. */
function rowFits(r: LogDraft, b: Below): boolean {
  if (lc(r.part) !== lc(b.comp) || lc(r.stage) !== lc(b.later)) return false;
  if (r.mo.trim()) return moNo(r.mo) !== "" && moNo(b.mo) === moNo(r.mo);
  if (r.fg.trim()) return lc(b.fg).includes(lc(r.fg));
  return true;
}

/** Per production row of `date`: the MO components whose earlier stage the rows leave further behind a later stage
 *  (Beda 09-12 15:25: a warning on the row, the row can still be recorded). `before` = the day without the rows,
 *  `after` = with them, both whole-day runs. */
export function stageWarnings(before: TrackOutput, after: TrackOutput, rows: LogDraft[], date: string): string[][] {
  const key = (b: Below) => `${b.mo}|${lc(b.comp)}|${lc(b.stage)}`;
  const was = new Map(belowList(before).map((b) => [key(b), b.open]));
  const grew = belowList(after).filter((b) => b.open > (was.get(key(b)) ?? 0));
  const n = (v: number) => v.toLocaleString("en-US");
  return rows.map((r) => (r.date !== date ? [] : grew.filter((b) => rowFits(r, b)).map((b) =>
    `${b.stage} not finished: ${b.stage} has ${n(b.done)} ${b.comp} on ${b.mo}, ${b.later} would have ${n(b.laterDone)}`)));
}

const OVER = /not placed: .*(need less|were already finished)|went to another MO: this MO needed less/;
/** A production row's quantity the plan cannot take (its MO, or the open MOs of its BoM / FG, need less, or are
 *  finished): the engine's own words from the row's Check cell (logIJ), as a warning for the review; null when it all
 *  fits. A warning only: the row can still be recorded (the engine keeps the rest "not placed" for review). */
export function overPlanOf(check: Cell | undefined): string | null {
  const said = str(check).split(" · ").map((t) => t.trim()).filter((t) => OVER.test(t));
  return said.length ? `more than the plan still needs: ${said.join("; ")}` : null;
}
