// Domain constants shared across the port of the VBA modules.

/** All tracked components. CF/TC/TN/CB sit on every transformer; AR (Arrester
 *  Bracket) and MB (Mono Box) are CONDITIONAL — present only on orders whose
 *  KVA / rating match the rules below (see itemApplies). Order matters for
 *  display column order. */
export const ITEMS = ["CF", "TC", "TN", "CB", "AR", "MB"] as const;
export type Item = (typeof ITEMS)[number];

/** Each component's product name and the part code its product code starts
 *  with (FB-022-14003E11M11 is a tank); the mono box's part is FB-052, which
 *  its product code does not carry. */
export const ITEM_PART: Record<Item, { product: string; partCode: string | null }> = {
  CF: { product: "Core Frame", partCode: "FB-058" },
  TC: { product: "Top Cover", partCode: "FB-051" },
  TN: { product: "Tank", partCode: "FB-022" },
  CB: { product: "Cable Box", partCode: "FB-024" },
  AR: { product: "Arrester Bracket", partCode: "FB-027" },
  MB: { product: "Mono Box", partCode: null },
};

/** The mono box's part (the "LV Link Box (… Monoblock)"). */
export const MONO_BOX_PART = "FB-052";

/** The part each component is made as: its part code, and the mono box's
 *  FB-052. Null for none. */
export const itemPartCode = (item: Item): string | null => ITEM_PART[item].partCode ?? (item === "MB" ? MONO_BOX_PART : null);

/** Each component's name in full, for the places that have room to say it. */
export const ITEM_NAME: Record<Item, string> = {
  CF: "Core Frame",
  TC: "Top Cover",
  TN: "Tank",
  CB: "Cable Box",
  AR: "Arrester Bracket",
  MB: "Mono Box",
};

/** The components that appear as physical columns in the monthly & weekly plan
 *  sheets and in the balance file — every transformer has exactly one of each.
 *  AR/MB are DERIVED per order from KVA/rating and are never read from a sheet
 *  column, so all spreadsheet-structural and plan-diff code (imports, balance
 *  parsing, reconciliation, "complete sets" metrics) stays on this four-item
 *  set. Grid column order F..AC, and MinOf4 semantics. Mirrors modShared.ItemsArr. */
export const SHEET_ITEMS = ["CF", "TC", "TN", "CB"] as const;
export type SheetItem = (typeof SHEET_ITEMS)[number];

/** The transformer production departments, in pipeline order — each has its
 *  worklist, its Daily log rows and its Plan Tracker column. */
export const DEPTS = ["Cut", "Welding", "ShotBlast", "Painting"] as const;
export type Dept = (typeof DEPTS)[number];

/** Extra ledger stage (not a production dept): pieces handed on, typed on the
 *  tracker (a transformer's behind tracker.delivered, an LV panel's behind
 *  lv.tracker.delivered) or on the Daily log. Stored in the
 *  same daily-log ledger, capped at the finished quantity. Never enters
 *  worklists/queues. */
export const DELIVERED_STAGE = "Delivered" as const;

/** Extra ledger stage: SHOT BLAST (SHB), its own department between Welding
 *  and Painting for every transformer component. The core (CF) is never
 *  painted, so SHB is its real final stage; every other component is shot
 *  blasted, then painted. Recorded on the Plan Tracker's SHB cells, the Shot
 *  Blast worklist and the Daily log, stored in the same ledger; chain:
 *  delivered ≤ painted ≤ SHB ≤ welded (the core: delivered ≤ SHB ≤ welded).
 *  Painting recorded before the split (migration 20261102120000) was given
 *  its shot-blast row then, so the ledger reads one way throughout. */
export const SHOTBLAST_STAGE = "ShotBlast" as const;

/** DISPLAY names only — the stored dept value stays "Cut" so every existing
 *  handover row, permission key and plan keeps working untouched. */
export const DEPT_LABELS: Record<Dept, string> = {
  Cut: "Fabrication",
  Welding: "Welding",
  ShotBlast: "Shot Blast",
  Painting: "Painting",
};
export function deptLabel(dept: string): string {
  return DEPT_LABELS[dept as Dept] ?? dept;
}

/** Display name for the finishing stage where one column stands for a
 *  component's LAST stage: painting, or shot blast for the core. */
export const FINISHING_LABEL = "Painting & Shot Blast";

/** The Plan Tracker's stage columns, in pipeline order. */
export const TRACKER_STAGE_ORDER = [...DEPTS, DELIVERED_STAGE] as const;
export type TrackerStage = (typeof TRACKER_STAGE_ORDER)[number];
const CORE_STAGES: readonly TrackerStage[] = TRACKER_STAGE_ORDER.filter((s) => s !== "Painting");

/** The tracker's stages a component goes through, in pipeline order: the
 *  core is shot blasted and never painted; everything else is shot blasted,
 *  then painted. */
export function trackerStagesFor(item: string): readonly TrackerStage[] {
  return isPaintExempt(item) ? CORE_STAGES : TRACKER_STAGE_ORDER;
}

/** A stage's short column label (Fab / Weld / SHB / Paint / Dlvd). */
export const STAGE_SHORT: Record<TrackerStage, string> = { Cut: "Fab", Welding: "Weld", ShotBlast: "SHB", Painting: "Paint", Delivered: "Dlvd" };
/** What a stage did to a piece, for sentences ("6 of 10 shot blasted"). */
export const STAGE_DONE_WORD: Record<TrackerStage, string> = { Cut: "fabricated", Welding: "welded", ShotBlast: "shot blasted", Painting: "painted", Delivered: "delivered" };
/** The department a stage takes its pieces from — where a return goes back to. */
export const UPSTREAM_OF: Partial<Record<Dept, Dept>> = { Welding: "Cut", ShotBlast: "Welding", Painting: "ShotBlast" };

/** The department the Plan Tracker records: the line's first. Every
 *  department after it records on its own Floor page, on what the department
 *  before it handed over — a line Fabrication finished goes down to Welding,
 *  what Welding finished to Shot Blast, and on. */
export const TRACKER_RECORD_DEPT: Dept = "Cut";
/** The departments recorded on the Floor, in pipeline order. */
export const FLOOR_RECORD_DEPTS = DEPTS.filter((d) => d !== TRACKER_RECORD_DEPT) as readonly FloorDept[];
export type FloorDept = Exclude<Dept, "Cut">;
export function isFloorRecordDept(dept: string): dept is FloorDept {
  return (FLOOR_RECORD_DEPTS as readonly string[]).includes(dept);
}
/** Why a department's total is not typed on the Plan Tracker. */
export function floorOnlyRefusal(dept: FloorDept): string {
  return `${deptLabel(dept)} is recorded on the Floor (Floor → ${deptLabel(dept)}), on what ${deptLabel(UPSTREAM_OF[dept] ?? TRACKER_RECORD_DEPT)} handed over — the Plan Tracker takes the Fab column only.`;
}
/** A stage cell's words on the Plan Tracker where it only reads. */
export const floorRecordedWords = (dept: string) => `recorded on Floor → ${deptLabel(dept)}`;

/** One component's recorded total at a tracker stage. */
export function stageValue(c: { cut: number; weld: number; shp: number; paint: number; delivered: number }, stage: string): number {
  switch (stage) {
    case "Cut": return c.cut;
    case "Welding": return c.weld;
    case "ShotBlast": return c.shp;
    case "Painting": return c.paint;
    default: return c.delivered;
  }
}

/** ONE canonical colour per stage — identical on EVERY chart and page so a
 *  department always reads as the same colour. Fabrication green · Welding
 *  blue · Painting orange · Shot Blast grey · Delivered purple. Each is a
 *  chart token of the theme (app/globals.css), so it follows light and dark. */
export const STAGE_COLOR: Record<string, string> = {
  Cut: "var(--viz-1)", // Fabrication — green (brand)
  Welding: "var(--viz-2)", // Welding — blue
  Painting: "var(--viz-3)", // Painting — orange
  ShotBlast: "var(--viz-other)", // Shot Blast — grey, a department of its own
  Delivered: "var(--viz-4)", // Delivered — purple
};

export function isItem(x: string): x is Item {
  return (ITEMS as readonly string[]).includes(x);
}

/** Components that SKIP the Painting stage — the core (CF) is welded, then it's
 *  finished. For a paint-exempt component the FINAL stage is Welding, so:
 *   • completion counts its WELDED qty (not painted),
 *   • it never enters the Painting worklist,
 *   • Painting targets / sets / balance ignore it.
 *  Everything upstream (Cut, Welding) is unaffected. */
export const PAINT_EXEMPT = ["CF"] as const;
/** The department a component's FINISH is recorded at: shot blast for the
 *  core frame, painting for everything else (stageItemError's rule). */
export function finishDeptOf(item: string): "ShotBlast" | "Painting" {
  return isPaintExempt(item) ? "ShotBlast" : "Painting";
}
export function isPaintExempt(x: string): boolean {
  return (PAINT_EXEMPT as readonly string[]).includes(x);
}

/** A record that closes a component — its painting, or the core's shot
 *  blast. Taking such pieces back lowers the order's own records rather than
 *  writing a negative row (lib/server/takeBack.ts). */
export function isClosingStage(dept: string, item: string): boolean {
  return dept === finishDeptOf(item);
}

/** Why a stage cannot take a component at all — the core frame is shot
 *  blasted, never painted (every component goes through shot blast). One
 *  rule for every path that records output (the tracker cells, the
 *  worklists, the Daily log, the assistant); null when the pair is fine. */
export function stageItemError(dept: string, item: string): string | null {
  if (dept === "Painting" && isPaintExempt(item)) return `${item} is shot blasted, not painted — record it on the SHB cell.`;
  return null;
}

// ---- AR / MB: conditional components derived from the order's KVA / rating ----

/** AR (Arrester Bracket) applies to transformers rated 100–300 KVA (inclusive).
 *  Reads the first number out of the (free-text) KVA field. */
export function qualifiesAR(kva: string | null | undefined): boolean {
  const m = String(kva ?? "").match(/[0-9]+(?:\.[0-9]+)?/);
  if (!m) return false;
  const n = parseFloat(m[0]);
  return n >= 100 && n <= 300;
}

/** MB (Mono Box) applies when the KV/rating string lists two or more voltages on
 *  its secondary side — i.e. after the first "/". "13.8/0.4|0.23" → MB (two: 0.4
 *  and 0.23); "13.8/0.4" → none (one). */
export function qualifiesMB(rating: string | null | undefined): boolean {
  const s = String(rating ?? "");
  const slash = s.indexOf("/");
  if (slash < 0) return false;
  const nums = s.slice(slash + 1).match(/[0-9]+(?:\.[0-9]+)?/g);
  return !!nums && nums.length >= 2;
}

/** The order fields the AR/MB rules read — and the planner's two overrides:
 *  `includedItems` forces a component ON against the rule, `excludedItems`
 *  marks one N/A. Between them, all six components are his to switch. */
export interface ItemRuleFields {
  kva?: string | null;
  rating?: string | null;
  includedItems?: string | null;
  excludedItems?: string | null;
}

/** Whether a component is ELIGIBLE for an order by rule, before any manual N/A.
 *  The four base components always apply; AR/MB apply only when their rule matches. */
export function itemApplies(item: Item, o: ItemRuleFields): boolean {
  if (item === "AR") return qualifiesAR(o.kva);
  if (item === "MB") return qualifiesMB(o.rating);
  return true;
}

/** Parse an item-list CSV (includedItems / excludedItems) into an upper-cased Set. */
export function parseItemList(csv: string | null | undefined): Set<string> {
  return new Set((csv ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean));
}
/** Parse the excludedItems CSV (manual N/A list) into an upper-cased Set. */
export const parseExcludedItems = parseItemList;

/** Whether a component is ELIGIBLE for an order: by rule, or forced on by the
 *  planner (includedItems). Manual N/A is not looked at here. */
export function itemEligible(item: Item, o: ItemRuleFields): boolean {
  return itemApplies(item, o) || parseItemList(o.includedItems).has(item);
}

/** Components eligible for an order (rule or forced on, ignoring manual N/A)
 *  — drives the tracker's per-order columns. */
export function eligibleItems(o: ItemRuleFields): Item[] {
  return ITEMS.filter((it) => itemEligible(it, o));
}

/** The components an order actually needs: eligible minus manual N/A. The
 *  single source of truth for "which items does this order have". */
export function applicableItems(o: ItemRuleFields): Item[] {
  const excluded = parseItemList(o.excludedItems);
  return ITEMS.filter((it) => itemEligible(it, o) && !excluded.has(it));
}

/** The planner ticked these components as needed; the rest are not. Turns the
 *  six ticks into the two override lists the order stores: forced on where the
 *  rule says no, N/A where the rule says yes. Nothing is stored for a tick
 *  that agrees with the rule, so a rule change later still shows through. */
export function itemOverrides(o: ItemRuleFields, needed: readonly string[]): { includedItems: string | null; excludedItems: string | null } {
  const want = new Set(needed.map((s) => s.trim().toUpperCase()));
  const included = ITEMS.filter((it) => want.has(it) && !itemApplies(it, o));
  const excluded = ITEMS.filter((it) => !want.has(it) && itemApplies(it, o));
  return { includedItems: included.length ? included.join(",") : null, excludedItems: excluded.length ? excluded.join(",") : null };
}

/** Outsourced (OSP) quantity for a component. Only the four base components have
 *  OSP columns on MasterOrder; AR/MB are always made in-house → 0. */
export function ospOf(
  o: { ospCF?: number | null; ospTC?: number | null; ospTN?: number | null; ospCB?: number | null },
  item: Item,
): number {
  // a count below zero is a typo in the sheet, never pieces made here
  switch (item) {
    case "CF": return Math.max(0, o.ospCF ?? 0);
    case "TC": return Math.max(0, o.ospTC ?? 0);
    case "TN": return Math.max(0, o.ospTN ?? 0);
    case "CB": return Math.max(0, o.ospCB ?? 0);
    default: return 0; // AR, MB — no OSP
  }
}

export function isDept(x: string): x is Dept {
  return (DEPTS as readonly string[]).includes(x);
}

/** Defaults matching Lists!J2:J5. */
export const DEFAULTS = {
  leadCut: 4, // fabrication gets the plan 4 days ahead of delivery
  leadWeld: 1,
  capacityPerItem: 27,
  dailyTarget: 27,
  /** Planning onto machines starts OFF — see Settings.machinePlanning. */
  machinePlanning: false,
} as const;
