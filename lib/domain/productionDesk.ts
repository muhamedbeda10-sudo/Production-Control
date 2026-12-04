// The production desk (Daily log → Record), for go-live on 5 Dec 2026: the
// owner types what each machine made on a shift — a BOM, a part (or whole
// units) and a quantity, never an MO — and the app spreads it over the BOM's
// open orders the way he would by hand (Beda, 04-12): the weekly plan's
// orders first, then the oldest due; what no open order has room for is
// "ahead". The opening balance (Daily log → Opening) says where each open
// order stood the day recording started; the desk counts on top of it.
//
// Pure rules only: the reads and writes are lib/server/productionDesk.ts.

import { DELIVERED_STAGE, ITEMS, applicableItems, itemPartCode, stageItemError, type ItemRuleFields } from "./constants";
import { LV_ITEM } from "./lv";
import { parseISODate } from "./dates";
import { spreadOverGroup } from "./groupSpread";
import { SHIFT_REQUIRED, recordShift } from "./recordingSlot";
import type { ShiftCode } from "./shifts";

/** The stages the desk records, in the order the work goes. */
export const DESK_STAGES = ["Cut", "Bend", "Weld", "ShotBlast", "Paint"] as const;
export type DeskStage = (typeof DESK_STAGES)[number];

/** The stages of the opening balance: the desk's, and what was delivered. */
export const OPENING_STAGES = [...DESK_STAGES, "Delivered"] as const;
export type OpeningStage = (typeof OPENING_STAGES)[number];

export const STAGE_LABEL: Record<OpeningStage, string> = {
  Cut: "Cutting",
  Bend: "Bending",
  Weld: "Welding",
  ShotBlast: "Shot blast",
  Paint: "Painting",
  Delivered: "Delivered",
};

/** The products as the floor names them. TX is a transformer (the app's
 *  line TR); the rest are the LV line's. */
export const DESK_PRODUCTS = ["TX", "SMB", "DMB", "USS", "LSS"] as const;
export type DeskProduct = (typeof DESK_PRODUCTS)[number];

/** The app's line of a product. */
export const lineOfProduct = (p: DeskProduct): "TR" | "LV" => (p === "TX" ? "TR" : "LV");

/** The product of an order, from its line and its LV product name. */
export function productOfOrder(o: { line: string; product?: string | null; family?: string | null; mbKind?: string | null }): DeskProduct {
  if (o.line !== "LV") return "TX";
  const p = String(o.product ?? "").toUpperCase();
  if (p.includes("DMB") || o.mbKind === "D") return "DMB";
  if (p.includes("SMB") || o.mbKind === "S") return "SMB";
  if (p.includes("LSS")) return "LSS";
  if (p.includes("USS")) return "USS";
  return o.family === "MB" ? "SMB" : "USS";
}

/** Shot blast is the transformers' stage only. */
export const stageApplies = (stage: OpeningStage, product: DeskProduct) => stage !== "ShotBlast" || product === "TX";

export const DESK_UNITS = ["unit", "pcs", "sheet"] as const;
export type DeskUnit = (typeof DESK_UNITS)[number];
export const UNIT_LABEL: Record<DeskUnit, string> = { unit: "Units", pcs: "Pieces", sheet: "Sheets" };

/** A transformer part's code → the component it belongs to (022 is a tank),
 *  from the components' own part codes (FB-022 → "022"). */
const PART_ITEM: Record<string, string> = Object.fromEntries(ITEMS.map((it) => [itemPartCode(it)?.replace(/^FB-/, ""), it]).filter(([code]) => code));

/** The component a part belongs to — a transformer's from its part code
 *  (022…, FB-022…), an LV part's is its product. "PART" when not known;
 *  "UNIT" for a record of whole units. */
export function itemOfPart(part: string | null, product: DeskProduct): string {
  if (!part) return "UNIT";
  if (product !== "TX") return product;
  const m = part.match(/(?:^|[^0-9])(0\d\d)(?![0-9])/);
  return (m && PART_ITEM[m[1]]) || "PART";
}

/** One open order a line may land on, with what it still needs at the stage. */
export interface DeskMember {
  mo: string;
  /** Units it can still take at the stage: plan qty − done. */
  room: number;
  /** The first oven day of the weekly plans (ms), or null when no weekly plan has it. */
  planDue: number | null;
  /** The due date typed on its opening balance (ms), or null. */
  due: number | null;
  /** Its place in the plant's fill order (the monthly sheet's). */
  fillIdx: number;
}

/** The weekly plan's orders first (earliest oven day first), then the oldest
 *  due, then the fill order — Beda's "على حسب المفتوح قدامه". */
export function deskOrder<T extends Pick<DeskMember, "planDue" | "due" | "fillIdx">>(members: readonly T[]): T[] {
  const inf = Number.POSITIVE_INFINITY;
  return [...members].sort((a, b) =>
    (a.planDue === null ? 1 : 0) - (b.planDue === null ? 1 : 0)
    || (a.planDue ?? inf) - (b.planDue ?? inf)
    || (a.due ?? inf) - (b.due ?? inf)
    || a.fillIdx - b.fillIdx);
}

export interface DeskSpread {
  alloc: { mo: string; qty: number }[];
  /** What found no room: work ahead of the open orders. */
  ahead: number;
}

/** Spread a quantity over the members, in order.
 *  - Units fill each order to its room before the next is touched.
 *  - Pieces and sheets are a part's, not whole units: they go, all of them,
 *    on the first order that still needs the stage (the app does not know
 *    yet how many of a part a unit takes — part-level what's-left comes later).
 *  - A named MO takes everything, whatever its room: the person chose it.
 *  What lands nowhere is ahead. */
export function spreadDesk(members: readonly DeskMember[], qty: number, unit: DeskUnit, namedMo: string | null): DeskSpread {
  if (qty <= 0) return { alloc: [], ahead: 0 };
  if (namedMo) return { alloc: [{ mo: namedMo, qty }], ahead: 0 };
  const order = deskOrder(members);
  if (unit !== "unit") {
    const first = order.find((m) => m.room > 0);
    return first ? { alloc: [{ mo: first.mo, qty }], ahead: 0 } : { alloc: [], ahead: qty };
  }
  // the tracker's merged-row rule: each order to its room before the next
  const { alloc, left } = spreadOverGroup(order.map((m) => ({ mo: m.mo, capAdd: Math.floor(m.room), capSub: 0 })), qty);
  return { alloc, ahead: left };
}

/** "MO-1 +5 · MO-2 +3 · ahead 2" — where a line went, for the screen. */
export function spreadText(s: { alloc: readonly { mo: string; qty: number }[]; ahead: number }): string {
  const parts = s.alloc.map((a) => `${a.mo} +${a.qty}`);
  if (s.ahead > 0) parts.push(`ahead ${s.ahead}`);
  return parts.join(" · ") || "—";
}

/** A desk line as typed, checked. */
export interface DeskInput {
  dateISO: string;
  shift: ShiftCode;
  stage: DeskStage;
  product: DeskProduct;
  machine: string;
  bom: string;
  part: string | null;
  qty: number;
  unit: DeskUnit;
  mo: string | null;
  runH: number | null;
  downH: number | null;
  downReason: string | null;
  note: string | null;
}

const clean = (v: unknown, max = 200): string => String(v ?? "").trim().slice(0, max);
const hoursOf = (v: unknown): number | null | "bad" => {
  const s = clean(v);
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 24 ? n : "bad";
};

/** Read and check one desk line. A string is the reason it is refused. */
export function readDeskInput(raw: Record<string, unknown>): DeskInput | string {
  const dateISO = clean(raw.date, 10);
  if (!parseISODate(dateISO)) return "Pick the day.";
  const shift = recordShift(raw.shift);
  if (!shift) return SHIFT_REQUIRED;
  const stage = clean(raw.stage) as DeskStage;
  if (!DESK_STAGES.includes(stage)) return "Pick the department.";
  const product = clean(raw.product).toUpperCase() as DeskProduct;
  if (!DESK_PRODUCTS.includes(product)) return "Pick the product (TX, SMB, DMB, USS or LSS).";
  if (!stageApplies(stage, product)) return "Shot blast is for transformers (TX) only.";
  const bom = clean(raw.bom, 80).toUpperCase();
  if (!bom) return "Type the BOM.";
  const unit = clean(raw.unit).toLowerCase() as DeskUnit;
  if (!DESK_UNITS.includes(unit)) return "Pick the unit.";
  const part = clean(raw.part, 120) || null;
  if (unit !== "unit" && !part) return "Pieces and sheets are a part's — type the part, or pick Units.";
  const qty = Number(clean(raw.qty));
  if (!Number.isInteger(qty) || qty <= 0 || qty > 100000) return "Type the quantity — a whole number above 0.";
  const runH = hoursOf(raw.runH);
  const downH = hoursOf(raw.downH);
  if (runH === "bad" || downH === "bad") return "Hours are 0 to 24.";
  const downReason = clean(raw.downReason) || null;
  if (downH && !downReason) return "Say why the machine stopped.";
  return {
    dateISO, shift, stage, product, bom, part, qty, unit, runH, downH, downReason,
    machine: clean(raw.machine, 80),
    mo: clean(raw.mo, 80) || null,
    note: clean(raw.note, 500) || null,
  };
}

// ---- the Daily log ledger the tracker reads ----

/** The ledger's stage (HandoverEntry.dept) a desk stage's whole units land
 *  on. A transformer's Fabrication is done once it is bent — its cutting
 *  stays with the parts; an LV panel's cutting is its punching, and it is
 *  never welded or shot blasted. Null: the stage has no ledger column. */
function ledgerDeptOf(stage: OpeningStage, line: "TR" | "LV"): string | null {
  if (line === "TR") return ({ Cut: null, Bend: "Cut", Weld: "Welding", ShotBlast: "ShotBlast", Paint: "Painting", Delivered: DELIVERED_STAGE } as const)[stage];
  return ({ Cut: "Punching", Bend: "Bending", Weld: null, ShotBlast: null, Paint: "Painting", Delivered: DELIVERED_STAGE } as const)[stage];
}

/** The ledger rows N whole units of an order at a desk stage make: one per
 *  component of a transformer (those it has; the core is never painted), the
 *  panel (PNL) of an LV order. Empty when the stage has no ledger column. */
export function deskLedgerRows(stage: OpeningStage, order: ItemRuleFields & { line: string }): { dept: string; item: string }[] {
  const line = order.line === "LV" ? "LV" : "TR";
  const dept = ledgerDeptOf(stage, line);
  if (!dept) return [];
  if (line === "LV") return [{ dept, item: LV_ITEM }];
  return applicableItems(order).filter((item) => !stageItemError(dept, item)).map((item) => ({ dept, item }));
}

/** A Daily log row the desk or the opening balance wrote: it is corrected
 *  there, with its part records, never on the Daily log or from the history. */
export const DESK_SOURCES = ["desk", "opening"] as const;
export const isDeskRow = (r: { source?: string | null }) => (DESK_SOURCES as readonly (string | null | undefined)[]).includes(r.source);
export const DESK_ROW_REFUSAL = "This row came from Daily log → Record or Opening — take the line back or retype the balance there.";
