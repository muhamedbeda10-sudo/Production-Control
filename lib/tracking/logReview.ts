// Reviewing the Log (#931, Beda 16-12): which recorded rows need a person's look, the day's figures above the Log and
// the order a person reviews the papers in. Reads what the app already judges (the engine's check of each Log row, its
// placements, the paper flags, the route check, the reader's "hard to read" mark): no rule of its own, no figure. Pure.
import type { How } from "@/lib/domain/how";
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
  /** fixed on the Log since: a person read it again, so the reader's "hard to read" is answered */
  fixed?: boolean;
}

/** The engine's words that make a row counted in pieces only, never in units: it waits for a parts map or a name. */
const PIECES_ONLY = /^(pieces only|no parts map|Part # .* not in the parts map)/;

/** The engine's words on a row whose model no order on the plans asks for yet (ADR 0139): counted, on no order. */
const NO_ORDER = /^no order for (.+) yet$/i;
/** The model a Check cell says has no order yet; null when it says none. */
export const noOrderModelOf = (check: string): string | null => check.split(" · ").map((t) => NO_ORDER.exec(t.trim())?.[1]).find(Boolean) ?? null;

/** Why a recorded row needs a look; empty when it does not (a voided row never does: it counts nowhere). Extra work is
 *  no reason by itself (Beda 16-12): its Extra mark and Counted? say so, a tint on every extra row drowned the rest. */
export function reviewReasons(r: ReviewInput): ReviewWhy[] {
  if (r.voided) return [];
  const out: ReviewWhy[] = [];
  const check = r.check.trim();
  if (check.startsWith("⚠")) out.push(check.slice(1).trim());
  for (const said of check.startsWith("✓ · ") ? check.slice(4).split(" · ") : []) if (PIECES_ONLY.test(said.trim()) || NO_ORDER.test(said.trim())) out.push(said.trim());
  const over = overPlanOf(check);
  if (over) out.push(`More than the plan needs: ${over.slice("more than the plan still needs: ".length)}`);
  if (r.note.includes(HARD_TO_READ) && !r.fixed) out.push("Hard to read on the paper");
  if (r.offRoute) out.push(`Off route: ${r.offRoute}`);
  out.push(...(r.flags ?? []));
  return [...new Set(out)];
}

/** The kinds a reason to look falls in, and how a count of them reads ("32 are not a plan part") (#1256). */
export const REVIEW_KINDS = {
  "Not a plan part": "are not a plan part", "Missing from a parts map": "miss a parts map", "More than the plan needs": "are over the plan",
  "Unusual quantity": "have an unusual quantity", "Hard to read": "are hard to read", "Off its route": "are off the route",
  "Order not in the plan": "name an order that is not in the plan", "Possible duplicate": "may be duplicates", "Parts # unreadable": "have an unreadable Parts #", "Other": "need a look",
} as const;
export type ReviewKind = keyof typeof REVIEW_KINDS;

/** The kind of one reason, by its own first words. */
export function reviewKindOf(why: ReviewWhy): ReviewKind {
  if (/^pieces only/i.test(why)) return "Not a plan part";
  if (/^(no parts map|Part # .* not in the parts map)/i.test(why)) return "Missing from a parts map";
  if (why.startsWith("More than the plan needs")) return "More than the plan needs";
  if (why.startsWith("Unusual quantity")) return "Unusual quantity";
  if (why.startsWith("Hard to read")) return "Hard to read";
  if (why.startsWith("Off route")) return "Off its route";
  if (why.startsWith("Possible duplicate")) return "Possible duplicate";
  if (/^(Unreadable Parts #|Parts # not readable)/i.test(why)) return "Parts # unreadable";
  if (/^(MO|FG|BOM) not in plan/i.test(why) || NO_ORDER.test(why)) return "Order not in the plan";
  return "Other";
}

/** One reason in a few words, as Records writes it beside its row (the machine and the part are on the row already). */
export function whyWords(why: ReviewWhy): string {
  const part = /^Part # (.*) not in the parts map/.exec(why);
  if (part) return `Part ${part[1]} is not in the parts map`;
  const usual = /^Unusual quantity: .*, (.*) usually writes about (.*?) of /.exec(why);
  if (usual) return `${usual[1].replace(/\s*\(.*\)$/, "") || "This machine"} usually writes about ${usual[2]}`;
  if (/^pieces only: /.test(why)) { const w = why.slice(13); return `${w.charAt(0).toUpperCase()}${w.slice(1)}: counted in pieces only`; }
  return why.charAt(0).toUpperCase() + why.slice(1);
}

/** The Parts # a reason says its map misses ("Part # 7 not in the parts map of ..."), null when it says none. */
export const missingPartOf = (why: ReviewWhy): number | null => {
  const m = /^Part # (\d+)\b.* not in the parts map/.exec(why);
  return m ? Number(m[1]) : null;
};

/** The kind a row is counted and answered under: its first reason's, so the kinds add up to the rows. */
export const lookKindOf = (r: { review?: readonly ReviewWhy[] }): ReviewKind | null => (r.review?.length ? reviewKindOf(r.review[0]) : null);

/** The rows that need a look by kind, the most first. */
export function reviewCounts(rows: readonly { review?: readonly ReviewWhy[] }[]): { rows: number; kinds: { kind: ReviewKind; count: number }[] } {
  const n = new Map<ReviewKind, number>();
  let looks = 0;
  for (const r of rows) {
    const k = lookKindOf(r);
    if (!k) continue;
    looks++;
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return { rows: looks, kinds: [...n].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count) };
}

/** The rows of one parts map that wait for it (#1257): the BoM whose map explains the most rows, when more than one. */
export function oneMapOf(rows: readonly { bom: string; review?: readonly ReviewWhy[] }[]): { bom: string; rows: number } | null {
  const n = new Map<string, number>();
  for (const r of rows) if (r.bom && r.review?.some((w) => reviewKindOf(w) === "Missing from a parts map")) n.set(r.bom, (n.get(r.bom) ?? 0) + 1);
  const [top] = [...n].sort((a, b) => b[1] - a[1]);
  return top && top[1] > 1 ? { bom: top[0], rows: top[1] } : null;
}

/** An unusual quantity a person said is right (#1257): kept with the other accepted findings by this mark; the row
 *  comes back to the list when its quantity changes. */
export const RIGHT_QTY = "right-qty|";
export const rightQtyMark = (id: number, qty: number) => `${RIGHT_QTY}${id}|${qty}`;
/** A row the reader was not sure of, read again by a person and right as recorded (#1270): kept the same way. */
export const RIGHT_READ = "right-read|";
export const rightReadMark = (id: number) => `${RIGHT_READ}${id}`;

/** Units beyond their orders a person said are extra and right (R012, #1287): counted as they are; another quantity asks
 *  again. */
export const RIGHT_EXTRA = "right-extra|";
/** The start of every answer's mark, as they are kept. */
export const RIGHT_MARKS = [RIGHT_QTY, RIGHT_READ, RIGHT_EXTRA] as const;

/** The answers "it is right" a row can take, the reason each answers and the words kept in Change history. */
export const RIGHT_SAID = {
  qty: { kind: "Unusual quantity", button: "Quantity is right", reason: "Quantity is right as written on the paper" },
  read: { kind: "Hard to read", button: "Reading is right", reason: "Read again on the paper: the row is right as recorded" },
  extra: { kind: "More than the plan needs", button: "Extra, right", reason: "Made beyond its orders, right as recorded: counted and marked extra" },
} as const satisfies Record<string, { kind: ReviewKind; button: string; reason: string }>;
export type RightSaid = keyof typeof RIGHT_SAID;
export const rightMark = (say: RightSaid, r: { id: number; qty: number | null }) => (say === "read" ? rightReadMark(r.id) : say === "qty" ? rightQtyMark(r.id, r.qty ?? 0) : `${RIGHT_EXTRA}${r.id}|${r.qty ?? 0}`);

/** The answer that settles a reason of this kind; null when it is fixed another way. */
export const rightFor = (kind: ReviewKind | null): RightSaid | null => ((Object.keys(RIGHT_SAID) as RightSaid[]).find((say) => RIGHT_SAID[say].kind === kind) ?? null);
/** A row's reasons without those a person already answered; its other reasons stay. */
export function openReasons(r: { id: number; qty: number | null; review?: readonly ReviewWhy[] }, said: { has: (mark: string) => boolean }): ReviewWhy[] {
  return (r.review ?? []).filter((w) => { const say = rightFor(reviewKindOf(w)); return !say || !said.has(rightMark(say, r)); });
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


/** Whether a row counts in the figures, in one word, and why (the Log's "Counted?" column, #1003). */
export type CountedWord = "Counted" | "Over plan" | "Extra" | "Not counted" | "Voided";
export function countedOf(e: { voided: { reason: string | null } | null; extra?: string; placed: string; placedOk: boolean; review?: readonly string[] }): { word: CountedWord; why: string } {
  if (e.voided) return { word: "Voided", why: e.voided.reason ? `Voided: ${e.voided.reason}` : "Voided: counted nowhere" };
  if (e.extra !== undefined) return { word: "Extra", why: "Extra work: kept with its paper, on no plan, in no figure" };
  const over = e.review?.find((r) => r.startsWith("More than the plan needs"));
  if (over) return { word: "Over plan", why: over };
  if (!e.placed) return { word: "Not counted", why: "The engine placed it on no order" };
  if (!e.placedOk) return { word: "Not counted", why: e.review?.length ? e.review.join(" · ") : "The engine flagged it" };
  return { word: "Counted", why: `Counted on ${e.placed}` };
}

/** How far above its usual a quantity must be to be called unusual, and how many rows make a usual. */
export const UNUSUAL = { times: 3, rows: 6 } as const;
/** The rows whose quantity is far above what their machine usually writes for that part (#1003, Beda 16-12: a 1,294 on a
 *  welding shift): `times` × the median of the live rows of the same machine and part, when at least `rows` make it.
 *  A review reason by row id. */
export function unusualQtyOf(rows: readonly { id: number; machine: string; part: string; qty: number | null; voided: unknown }[]): Map<number, ReviewWhy> {
  const key = (r: { machine: string; part: string }) => `${r.machine.trim().toLowerCase()}|${r.part.trim().toLowerCase()}`;
  const by = new Map<string, number[]>();
  for (const r of rows) if (!r.voided && typeof r.qty === "number" && r.qty > 0 && r.machine.trim()) (by.get(key(r)) ?? by.set(key(r), []).get(key(r))!).push(r.qty);
  const usual = new Map<string, number>();
  for (const [k, qs] of by) {
    if (qs.length < UNUSUAL.rows) continue;
    const s = [...qs].sort((a, b) => a - b), m = s.length >> 1;
    usual.set(k, s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
  }
  const out = new Map<number, ReviewWhy>();
  for (const r of rows) {
    const u = usual.get(key(r));
    if (r.voided || typeof r.qty !== "number" || u === undefined || r.qty <= u * UNUSUAL.times) continue;
    out.set(r.id, `Unusual quantity: ${r.qty}, ${r.machine} usually writes about ${Math.round(u)} of ${r.part}`);
  }
  return out;
}

/** The MOs of the TR weekly plan in force on a day: the plan with the latest first day on or before it, within its week. */
export function weekPlanMosOf(plans: readonly { start: string; mos: readonly string[] }[], day: string): Set<string> | null {
  let best: { start: string; mos: readonly string[] } | null = null;
  for (const p of plans) if (p.start <= day && (!best || p.start > best.start)) best = p;
  if (!best) return null;
  const end = new Date(`${best.start}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 7);
  return day < end.toISOString().slice(0, 10) ? new Set(best.mos.map((m) => m.trim().toUpperCase())) : null;
}

export const LOOK_HOW: How = {
  counts: "Recorded rows of the day with a reason to look at them, of all its rows, extra work included. Voided rows are left out.",
  rule: "A row on a paper marked reviewed, and one said to be right, waits for nobody.", source: "Recorded papers",
};
