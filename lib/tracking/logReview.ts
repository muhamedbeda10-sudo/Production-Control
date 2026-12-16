// Reviewing the Log (#931, Beda 16-12): which recorded rows need a person's look, the day's figures above the Log and
// the order a person reviews the papers in. Reads what the app already judges (the engine's check of each Log row, its
// placements, the paper flags, the route check, the reader's "hard to read" mark): no rule of its own, no figure. Pure.
import { overPlanOf } from "./paperChecks";

/** A row's reason to be looked at, short (the row's hover and the "Needs review" filter say it). */
export type ReviewWhy = string;

/** The reader's mark on a row it could not read for sure (lib/tracking/intake.ts writes it into the note). */
export const HARD_TO_READ = "conf Low";

/** What the reasons read from one production row: the engine's check, the reader's note, the route and the paper flags. */
export interface ReviewInput {
  /** the engine's Check cell of the row ('✓', '✓ · …', '⚠ …'); "" when it has none (voided, or no run) */
  check: string;
  note: string;
  voided: boolean;
  /** why it is off its part's route (lib/tracking/routingCheck.ts), else null */
  offRoute?: string | null;
  /** the paper flags on it (Possible duplicate, Unreadable Parts #: paperFlags) */
  flags?: readonly string[];
  /** extra work (ADR 0090): a line on no plan */
  extra?: boolean;
  /** fixed on the Log since: a person read it again, so the reader's "hard to read" is answered */
  fixed?: boolean;
}

/** The engine's words that make a row counted in pieces only, never in units: it waits for a parts map or a name. */
const PIECES_ONLY = /^(pieces only|no parts map|Part # .* not in the parts map)/;

/** Why a recorded row needs a look; empty when it does not (a voided row never does: it counts nowhere). */
export function reviewReasons(r: ReviewInput): ReviewWhy[] {
  if (r.voided) return [];
  const out: ReviewWhy[] = [];
  if (r.extra) out.push("On no plan (extra work)");
  const check = r.check.trim();
  if (check.startsWith("⚠")) out.push(check.slice(1).trim());
  for (const said of check.startsWith("✓ · ") ? check.slice(4).split(" · ") : []) if (PIECES_ONLY.test(said.trim())) out.push(said.trim());
  const over = overPlanOf(check);
  if (over) out.push(`More than the plan needs: ${over.slice("more than the plan still needs: ".length)}`);
  if (r.note.includes(HARD_TO_READ) && !r.fixed) out.push("Hard to read on the paper");
  if (r.offRoute) out.push(`Off route: ${r.offRoute}`);
  out.push(...(r.flags ?? []));
  return [...new Set(out)];
}

/** Where a row was written on its paper's photo, as the reader saw it: the file and the row's band (0 = the top, 1 = the
 *  bottom of the photo as taken). */
export interface RowPlace { file: number; top: number; bottom: number }

/** A place as sent, kept only when it is a band inside the photo. */
export function placeOf(p: { file?: number; top?: number; bottom?: number } | null | undefined): RowPlace | null {
  if (!p || typeof p.top !== "number" || typeof p.bottom !== "number") return null;
  const top = Math.max(0, Math.min(1, p.top)), bottom = Math.max(0, Math.min(1, p.bottom));
  return bottom > top ? { file: Math.max(0, Math.trunc(p.file ?? 0)), top, bottom } : null;
}

/** A paper's review mark: who looked at all its rows and when. */
export interface Reviewed { at: string; by: string | null }

/** The next paper to review after `current` (the list's order), the first not reviewed yet; wraps to the start, and is
 *  null when every paper is reviewed. */
export function nextToReview<T extends { id: number }>(papers: readonly T[], reviewed: Readonly<Record<number, Reviewed | undefined>>, current: number | null): T | null {
  const at = current === null ? -1 : papers.findIndex((p) => p.id === current);
  for (let k = 1; k <= papers.length; k++) {
    const p = papers[(at + k + papers.length) % papers.length];
    if (p && !reviewed[p.id] && p.id !== current) return p;
  }
  return null;
}

/** The figures above the Log (one strip): the papers the day expected and received, the department shifts with
 *  production and no attendance, the papers reviewed, and the rows that need a look, were fixed or were voided. */
export interface LogStrip {
  papers: { expected: number; received: number; missing: string[] } | null;
  noAttendance: string[] | null;
  reviewed: number;
  recordings: number;
  needsReview: number;
  changed: number;
  voided: number;
}

export function logStripOf(x: {
  papers: { expected: number; received: number; missing: readonly { dept: string; shift: string }[] } | null;
  noAttendance: readonly { dept: string; shift: string }[] | null;
  recordings: readonly number[];
  reviewed: Readonly<Record<number, Reviewed | undefined>>;
  rows: readonly { review?: readonly string[]; changed: boolean; voided: unknown }[];
}): LogStrip {
  return {
    papers: x.papers && { expected: x.papers.expected, received: x.papers.received, missing: x.papers.missing.map((m) => `${m.dept} (${m.shift})`) },
    noAttendance: x.noAttendance && x.noAttendance.map((m) => `${m.dept} (${m.shift})`),
    recordings: x.recordings.length,
    reviewed: x.recordings.filter((id) => x.reviewed[id]).length,
    needsReview: x.rows.filter((r) => (r.review?.length ?? 0) > 0).length,
    changed: x.rows.filter((r) => r.changed && !r.voided).length,
    voided: x.rows.filter((r) => r.voided).length,
  };
}
