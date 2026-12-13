// What the Paper gaps tab used to show, moved where Beda works (09-12 15:25, D208): the papers a day expects, as a strip
// in Record papers; a production row whose stage would go past the stage before it, as a warning on that row; and the two
// lists of what the papers leave open (TX supplied with no painting record, recorded below a later stage) on Delayed MOs.
// All of it is read from the engine's own Paper gaps result by name (out.result.papers, a whole-day run): no rule of its own here.
import type { Cell, Grid, PaperSlot, StageBelow, TrackOutput } from "./engine";
import type { LogDraft } from "./intake";
import { cellText } from "./cells";
import { formatFigure } from "@/lib/domain/format";

const lc = (s: string) => s.trim().toLowerCase();

/** Paper gaps by name (empty lists on a one-shift run). */
const papersOf = (out: TrackOutput) => out.result.papers;

/** Delayed MOs' two extra lists (whole-day runs only: a one-shift run has no Paper gaps result); `lists` gives either
 *  in place of the engine's (the assistant's, cut to the reader's lines). */
export function delayedExtras(out: TrackOutput, lists: { supplied?: Grid; belowRows?: Grid } = {}): Grid {
  const p = papersOf(out);
  return [lists.supplied ?? p.supplied, lists.belowRows ?? p.belowRows].flatMap((s) => (s.length ? [["E"], ...s] : []));
}

/** The department shifts with production and no attendance paper, counted 0 people (#402; a carried old row is not one). */
export const noAttendanceOf = (out: TrackOutput) => papersOf(out).noAttendance.filter((g) => !g.from);

export type PaperState = "ok" | "missing" | "none";
/** A department + line the expected-papers list names, and its Day / Night paper on the day. */
export interface PaperChip { dept: string; line: string; day: PaperState; night: PaperState }

const stateOf = (s: PaperSlot): PaperState => (s.state === "missing" ? "missing" : s.state === "notExpected" ? "none" : "ok");

/** The papers the day expects (the engine's 'Papers and attendance' table): a received paper is ok, an expected one
 *  not received yet is missing; departments the list does not expect on the day are left out. */
export function expectedPapers(out: TrackOutput): PaperChip[] {
  return papersOf(out).expected
    .filter((p) => p.listed)
    .map((p) => ({ dept: p.dept, line: p.line, day: stateOf(p.day), night: stateOf(p.night) }))
    .filter((p) => p.day !== "none" || p.night !== "none");
}

/** The engine's 'recorded below a later stage' list: per MO + component, an earlier stage with fewer pieces than a later one. */
const belowList = (out: TrackOutput): StageBelow[] => papersOf(out).below;

/** An MO's number (48034-001), however the MO is typed (PF01/MO/48034-001, 48034-001); "" for none. */
export const moNo = (s: string) => /\d{4,}(-\d+)?/.exec(s)?.[0] ?? "";

/** Whether a production row is about this MO + component at the later stage that went past the short one. */
function rowFits(r: LogDraft, b: StageBelow): boolean {
  if (lc(r.part) !== lc(b.part) || lc(r.stage) !== lc(b.laterStage)) return false;
  if (r.mo.trim()) return moNo(r.mo) !== "" && moNo(b.mo) === moNo(r.mo);
  if (r.fg.trim()) return lc(b.fgBom).includes(lc(r.fg));
  return true;
}

/** Whether a row names its order (an MO or an FG): only then can a stage it pushes ahead be told from the other rows of
 *  its part, and need a reason (#401); a row with neither gets a warning. */
export const namesOrder = (r: LogDraft) => !!(r.mo.trim() || r.fg.trim());

/** Per production row of `date`: the MO components whose earlier stage the rows leave further behind a later stage
 *  (Beda 09-12 15:25; since #401 such a row is recorded only with a reason typed on it). `before` = the day without the rows,
 *  `after` = with them, both whole-day runs. */
export function stageWarnings(before: TrackOutput, after: TrackOutput, rows: LogDraft[], date: string): string[][] {
  const key = (b: StageBelow) => `${b.mo}|${lc(b.part)}|${lc(b.stage)}`;
  const was = new Map(belowList(before).map((b) => [key(b), b.open]));
  const grew = belowList(after).filter((b) => b.open > (was.get(key(b)) ?? 0));
  return rows.map((r) => (r.date !== date ? [] : grew.filter((b) => rowFits(r, b)).map((b) =>
    `${b.stage} not finished: ${b.stage} has ${formatFigure(b.recorded)} ${b.part} on ${b.mo}, ${b.laterStage} would have ${formatFigure(Number(b.laterRecorded) || 0)}`)));
}

/** Per production row under review: `ahead`, the stages its MO / FG would push past the stage before them (recorded only
 *  with a reason, #401), and `warn`, warnings only: the same for a row with no MO and no FG (it cannot be told from the
 *  other rows of its part), and what the plan cannot take. */
export interface IntakeStageChecks { ahead: string[][]; warn: string[][] }

const OVER = /not placed: .*(need less|were already finished)|went to another MO: this MO needed less/;
/** A production row's quantity the plan cannot take (its MO, or the open MOs of its BoM / FG, need less, or are
 *  finished): the engine's own words from the row's Check cell (logIJ), as a warning for the review; null when it all
 *  fits. A warning only: the row can still be recorded (the engine keeps the rest "not placed" for review). */
export function overPlanOf(check: Cell | undefined): string | null {
  const said = cellText(check).split(" · ").map((t) => t.trim()).filter((t) => OVER.test(t));
  return said.length ? `more than the plan still needs: ${said.join("; ")}` : null;
}
