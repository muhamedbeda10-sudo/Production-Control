import { ITEM_PART, SHOTBLAST_STAGE, isPaintExempt, type Item } from "@/lib/domain/constants";
import { productSeries } from "@/lib/domain/closeoutStats";
import { isCancelledStatus, isDoneStatus } from "@/lib/domain/closeout";
import { boxRowsToLower } from "@/lib/domain/meterBox";

// A closing in the ledger → a row on the Close-out log. Painting is the last stage
// of every painted component and shot blast the last of the core, so the
// moment one of them is recorded, the office has a close-out manufacturing order
// to close for exactly that many pieces. The row is born here with what the
// ledger knows — day, SOI, product, qty — and an EMPTY MO: the ERP's number is
// the ERP's, the clerk types it. The FG-CODE is copied from the last row of the
// same SOI and product when there is one (a top cover's code carries its own
// drawing number, which only an earlier row knows); otherwise it is composed
// from the part code and the transformer's BOM and flagged as a guess.

export type CloseoutSource = "manual" | "import" | "painting" | "shotblast";

/** The default status a born row starts in — the clerk's "still to close". */
export const MIRROR_STATUS = "MO to be close";

/** Which closing a ledger row is, or null when it is not one: painting of
 *  any component, or the core's shot blast. */
export function mirrorSource(dept: string, item: string): Extract<CloseoutSource, "painting" | "shotblast"> | null {
  // the core is never painted: a Painting row on it is no closing (and is refused where it is typed)
  if (dept === "Painting") return isPaintExempt(item) ? null : "painting";
  if (dept === SHOTBLAST_STAGE && isPaintExempt(item)) return "shotblast";
  return null;
}

/** The FG-CODE for a born row: the prior row's when one exists and is of
 *  the closing's BOM (a SOI can hold several BOMs of a part, and the ERP
 *  row is linked by its own BOM first), else `<part>-<BOM>` marked as a
 *  guess, else nothing (a part without a code). */
export function mirrorFgCode(prior: string | null | undefined, item: Item, bom: string): { fgCode: string; guessed: boolean } {
  const p = (prior ?? "").trim().toUpperCase();
  const b = bom.trim().toUpperCase();
  const priorBom = /^[A-Z]+-\d+-(.+)$/.exec(p)?.[1] ?? "";
  if (p && (!b || !priorBom || priorBom === b)) return { fgCode: p, guessed: false };
  const part = ITEM_PART[item].partCode;
  if (!part || !b) return { fgCode: p || "", guessed: !p };
  return { fgCode: `${part}-${b}`, guessed: true };
}

/** Two product names are the same product when they fold to the same series
 *  ("TC", "top cover" and "Top Cover" are all the top cover). */
export function sameProduct(a: string, b: string): boolean {
  return productSeries(a) === productSeries(b);
}

/** Nobody has worked a born row yet: no MO typed, status untouched, no notes.
 *  Such a row still belongs to its ledger entry and follows it. */
export function isUntouched(e: { closeoutMo: string; status: string; notes?: { length: number } | number }): boolean {
  const notes = typeof e.notes === "number" ? e.notes : (e.notes?.length ?? 0);
  return e.closeoutMo.trim() === "" && e.status.trim() === MIRROR_STATUS && notes === 0;
}

/** A row born of a closing that still gives way when the Daily log takes
 *  pieces off that closing: anything not closed on the ERP (Done) and not
 *  already cancelled — worked by the office or not. What the ERP closed is the
 *  only part of a closing nobody's correction takes back. */
export function followsLedgerDown(status: string): boolean {
  return !isDoneStatus(status) && !isCancelledStatus(status);
}

// thousandths, as the log's quantities are kept (material's round3, not imported: it imports this file)
const thousandths = (n: number) => Math.round(n * 1000) / 1000;

/** `takeOff` pieces taken off a closing on the Daily log: which of its Close-out
 *  log rows — the row born of it and the rest split off it — give
 *  them up, newest first (the rest waiting for an MO before the row on one),
 *  each to its new quantity (0: it is cancelled). Cancelled rows hold
 *  nothing; a row closed on the ERP keeps its quantity, and `stuck` is what of
 *  `takeOff` only such rows hold. */
export function familyToLower(rows: readonly { id: number; qty: number; status: string }[], takeOff: number): { lower: { id: number; qty: number }[]; stuck: number } {
  const excess = thousandths(takeOff);
  if (!(excess > 0)) return { lower: [], stuck: 0 };
  const newest = rows
    .filter((r) => !isCancelledStatus(r.status))
    .sort((a, b) => b.id - a.id)
    .map((r) => ({ id: r.id, qty: r.qty, open: followsLedgerDown(r.status) }));
  const plan = boxRowsToLower(newest, excess);
  return { lower: plan.lower.map((l) => ({ id: l.id, qty: thousandths(l.qty) })), stuck: thousandths(plan.stuck) };
}

/** How the source reads on the row. */
export function sourceLabel(source: string): string | null {
  if (source === "painting") return "from Painting";
  if (source === "shotblast") return "from Shot Blast";
  if (source === "import") return "imported";
  return null;
}

/** Below this two quantities are the same (thousandths, as the log keeps them). */
export const QTY_EPS = 0.0005;

/** A note that gives part of a row to another MO, the way the planner writes
 *  it: "SF01/MO/20442-002 QTY 9". */
export const ALLOCATION_NOTE = /^\s*(SF01\/MO\/[A-Z0-9-]+)\s+QTY\s+(\d+(?:[.,]\d+)?)\s*$/i;

export function allocationOfNote(text: string): { mo: string; qty: number } | null {
  const m = ALLOCATION_NOTE.exec(text);
  if (!m) return null;
  const qty = Number(m[2].replace(",", "."));
  return Number.isFinite(qty) && qty > 0 ? { mo: m[1].toUpperCase(), qty } : null;
}
