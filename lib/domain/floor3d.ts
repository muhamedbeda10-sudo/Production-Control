// The 3D FLOOR (/floor): the plant drawn in 3D with the pieces each
// department has FINISHED standing in its bay — what is done, and where it is
// now. Nothing is typed for it: a piece stands at the last department that
// recorded it, until the next one records it (or it is delivered), so the
// figures are the Plan Tracker's own.
//
//   transformers  fabricated − welded       stand at Fabrication
//                 welded − shot blasted     stand at Welding
//                 shot blasted − painted    stand at Shot Blast (the core frame, never painted, until delivered)
//                 painted − delivered       stand at Painting
//   LV panels     punched − bent            stand at Fabrication (its punches punch the panels)
//                 bent − painted            stand at Bending, a corner of the fabrication hall
//                 painted − delivered       stand at Painting (the two paint lines paint both)
//
// Shot blast takes no panels. The layout is the plant's own, after the
// owner's sketch (FLOOR_PLAN). Pure — the rows come from the two trackers
// (lib/server/floor3d.ts), the scene from components/Floor3D.tsx.

import { DELIVERED_STAGE, ITEMS, ITEM_NAME, STAGE_COLOR, isItem, stageValue, trackerStagesFor, type Item } from "./constants";
import { FLOOR_WAIT_LATE, FLOOR_WAIT_MARKED, daysWords, floorWaitTone, floorWaiting } from "./floorList";
import { dateFromDayNumber, toISODate } from "./dates";
import { LV_CHAIN, LV_DELIVERED, LV_ITEM, LV_PRESS, lvStepOf, lvStepsOf, type LvState, type LvStep } from "./lv";
import type { ProductLine } from "./lines";
import { MB_KIND_LABEL, lvLedgerKeys, mbPartNameCounted, partPerBox, type MbKind, type MbPart } from "./meterBox";
import { ITEM_PRODUCT, productColor } from "./productColors";

/** The bays of the floor, in the order a piece passes them. */
export const FLOOR_ZONES = ["Cut", "Bending", "Welding", "ShotBlast", "Painting"] as const;
export type FloorZone = (typeof FLOOR_ZONES)[number];

export const FLOOR_ZONE_LABEL: Record<FloorZone, string> = {
  Cut: "Fabrication",
  Bending: "Bending",
  Welding: "Welding",
  ShotBlast: "Shot Blast",
  Painting: "Painting",
};

/** Where a bay's pieces go: another bay, or out of the delivery door on a trailer (`Dispatch`). */
export type FloorStop = FloorZone | "Dispatch";
export const FLOOR_STOP_LABEL: Record<FloorStop, string> = { ...FLOOR_ZONE_LABEL, Dispatch: "Delivery" };

/** What the pieces standing in a bay are: what it finished, and what they wait for. */
export const FLOOR_ZONE_HOLDS: Record<FloorZone, string> = {
  Cut: "Fabricated and punched, waiting for welding or bending",
  Bending: "Bent, waiting for painting",
  Welding: "Welded transformer parts, waiting for shot blast",
  ShotBlast: "Shot blasted, waiting for painting — the core frames for delivery",
  Painting: "Painted, waiting for delivery",
};

/** Each bay's colour: its stage's on every chart (STAGE_COLOR); bending, which no chart draws, its own. */
export const FLOOR_ZONE_COLOR: Record<FloorZone, string> = {
  Cut: STAGE_COLOR.Cut,
  Bending: "var(--viz-5)",
  Welding: STAGE_COLOR.Welding,
  ShotBlast: STAGE_COLOR.ShotBlast,
  Painting: STAGE_COLOR.Painting,
};

/** The bay a panel's step is worked in — the press is the punches' second step. */
const LV_STEP_ZONE: Partial<Record<LvStep, FloorZone>> = {
  Punching: "Cut",
  [LV_PRESS]: "Cut",
  Bending: "Bending",
  Painting: "Painting",
};

/** How a piece is drawn: a transformer's component as itself once welded (a
 *  kit of cut plates before), a panel as flat sheets, bent shells, then a
 *  cabinet; a meter box's or a USS panel's part as a small piece. */
export const FLOOR_SHAPES = [...ITEMS, "KIT", "SHEET", "BENT", "PNL", "PART"] as const;
export type FloorShape = (typeof FLOOR_SHAPES)[number];

/** A shape's room on the floor, in metres: its footprint, the height of one,
 *  and how many are stacked on one spot. */
interface PieceSize {
  w: number;
  d: number;
  h: number;
  stack: number;
  /** Whether it stands on a pallet: the flat and the small ones do. */
  pallet: boolean;
}

export const PIECE_SIZE: Record<FloorShape, PieceSize> = {
  TN: { w: 1.8, d: 1.1, h: 1.8, stack: 1, pallet: false },
  TC: { w: 1.45, d: 0.75, h: 0.07, stack: 8, pallet: true },
  CF: { w: 1.35, d: 0.5, h: 1.15, stack: 1, pallet: false },
  CB: { w: 0.5, d: 0.4, h: 0.95, stack: 1, pallet: true },
  AR: { w: 0.55, d: 0.16, h: 0.26, stack: 3, pallet: true },
  MB: { w: 0.95, d: 0.3, h: 0.42, stack: 2, pallet: true },
  KIT: { w: 1.25, d: 0.85, h: 0.09, stack: 6, pallet: true },
  SHEET: { w: 1.25, d: 0.85, h: 0.03, stack: 12, pallet: true },
  BENT: { w: 0.8, d: 0.6, h: 0.3, stack: 3, pallet: true },
  PNL: { w: 0.8, d: 0.6, h: 2, stack: 1, pallet: false },
  PART: { w: 0.5, d: 0.4, h: 0.08, stack: 10, pallet: true },
};

/** Pieces of one order's part standing in one bay. */
export interface FloorLot {
  zone: FloorZone;
  line: ProductLine;
  mo: string;
  bom: string;
  soi: string | null;
  /** The order's size or type: a transformer's KVA, a panel's product. */
  spec: string | null;
  /** The part's name: Tank, Panel, DM Box assy … */
  part: string;
  /** The item its records stand under in the ledger: a component's code, the panel's, a part's. */
  item: string;
  /** The product whose colour it takes (productColor). */
  product: string;
  shape: FloorShape;
  qty: number;
  /** Where its pieces go next: the bay of their next stage, or the dispatch door once finished. */
  next: FloorStop;
  /** The RAL paint the order's plan names ("7035"), where it names one the chart holds. */
  ral: string | null;
  urgent: boolean;
  onHold: boolean;
  /** Since when the oldest of its pieces stands here, and for how many days — null where the ledger does not say. */
  sinceISO: string | null;
  ageDays: number | null;
  /** How many of its pieces have stood here a week and more. */
  late: number;
  /** The standard hours ONE of its pieces is worth at the bay it goes to next — null where no standard time says
   *  (lib/domain/floorQueue.ts prices the work waiting for each bay with it). */
  nextHours: number | null;
}

/** A transformer order as the Plan Tracker reads it — what the floor needs of it. */
export interface FloorTrOrder {
  mo: string;
  bom: string;
  soi: string | null;
  kva: string | null;
  colorRal: string | null;
  status: string;
  urgent: boolean;
  onHold: boolean;
  /** The sets the order asks for: what each stage's total is capped at. */
  required: number;
  /** `osp`: the pieces of the component bought in, where some are — never made here. */
  items: Record<Item, { cut: number; weld: number; shp: number; paint: number; delivered: number; excluded: boolean; eligible: boolean; osp?: number }>;
}

/** A panel order as the panels' tracker reads it. */
export interface FloorLvOrder {
  mo: string;
  bom: string;
  soi: string | null;
  product: string | null;
  colorRal: string | null;
  status: string;
  urgent: boolean;
  onHold: boolean;
  mbKind: MbKind | null;
  state: LvState;
  parts: readonly { part: MbPart; item: string; state: LvState }[] | null;
}

const standing = (done: number, next: number) => Math.max(0, Math.round(done) - Math.max(0, Math.round(next)));

/** A panel's (or a part's) pieces by the bay they stand in. */
function lvStanding(s: LvState): Partial<Record<FloorZone, number>> {
  const steps = lvStepsOf(s);
  const out: Partial<Record<FloorZone, number>> = {};
  steps.forEach((step, i) => {
    const zone = LV_STEP_ZONE[step];
    if (!zone || step === LV_DELIVERED) return;
    const n = standing(lvStepOf(s, step), lvStepOf(s, steps[i + 1]));
    // punched and pressed both stand at the punches
    if (n > 0) out[zone] = (out[zone] ?? 0) + n;
  });
  return out;
}

/** A box's part with every figure in pieces: its stages are, its delivery is the box's — as many pieces as the
 *  boxes delivered took of it. */
export const partPieces = (p: { part: MbPart; state: LvState }): LvState => ({ ...p.state, delivered: p.state.delivered * partPerBox(p.part) });

/** The bays a panel passes, in order — the punch and its press are one bay. */
const LV_BAYS: readonly FloorZone[] = [...new Set(LV_CHAIN.flatMap((step) => LV_STEP_ZONE[step] ?? []))];

/** How a whole panel is drawn where it stands: flat sheets, bent shells, then a cabinet. */
const lvShape = (zone: FloorZone): FloorShape => (zone === "Cut" ? "SHEET" : zone === "Bending" ? "BENT" : "PNL");

/** What marks an order's own lots apart from every other's — an MO is one line's. */
export const lotOrderKey = (l: Pick<FloorLot, "line" | "mo">) => `${l.line}|${l.mo}`;

/**
 * Every lot standing on the floor: the open orders' pieces a department has
 * finished and the next has not taken. A closed order's pieces are gone; an
 * order on hold keeps its pieces where they stand (marked), since a hold
 * moves nothing. A component the order does not take stands nowhere.
 */
export function floorLots(tr: readonly FloorTrOrder[], lv: readonly FloorLvOrder[], wait: (lot: FloorLotAt) => FloorWaited | null = () => null): FloorLot[] {
  const lots: FloorLot[] = [];
  /** A lot, with how long it has stood where it is. */
  const add = (lot: Omit<FloorLot, "sinceISO" | "ageDays" | "late" | "nextHours">) => {
    const w = wait(lot);
    // the ledger is not capped as the tracker's figures are: never more late pieces than stand there
    lots.push({ ...lot, sinceISO: w?.sinceISO ?? null, ageDays: w?.ageDays ?? null, late: Math.min(lot.qty, w?.late ?? 0), nextHours: null });
  };
  for (const o of tr) {
    if (o.status !== "open") continue;
    const head = { line: "TR" as const, mo: o.mo, bom: o.bom, soi: o.soi, spec: o.kva ? `${o.kva} KVA` : null, ral: ralCode(o.colorRal), urgent: o.urgent, onHold: o.onHold };
    for (const item of ITEMS) {
      const c = o.items[item];
      if (!c || !c.eligible || c.excluded) continue;
      const stages = trackerStagesFor(item);
      stages.forEach((stage, i) => {
        if (stage === "Delivered") return;
        const qty = standing(stageValue(c, stage), stageValue(c, stages[i + 1]));
        const after = stages[i + 1];
        if (qty > 0) add({ ...head, zone: stage, part: ITEM_NAME[item], item, product: ITEM_PRODUCT[item], shape: stage === "Cut" ? "KIT" : item, qty, next: after === "Delivered" ? "Dispatch" : after });
      });
    }
  }
  for (const o of lv) {
    if (o.status !== "open") continue;
    const head = { line: "LV" as const, mo: o.mo, bom: o.bom, soi: o.soi, spec: o.product, product: o.product ?? "", ral: ralCode(o.colorRal), urgent: o.urgent, onHold: o.onHold };
    // made part by part, each part stands on its own; else the panel (or box) whole
    const units = o.parts?.length
      ? o.parts.map((p) => ({ state: partPieces(p), item: p.item, part: mbPartNameCounted(p.part, o.mbKind), shape: (): FloorShape => "PART" }))
      : [{ state: o.state, item: LV_ITEM, part: o.mbKind ? MB_KIND_LABEL[o.mbKind] : "Panel", shape: lvShape }];
    for (const u of units) {
      const at = lvStanding(u.state);
      for (const zone of FLOOR_ZONES) {
        const qty = at[zone] ?? 0;
        if (qty > 0) add({ ...head, zone, part: u.part, item: u.item, shape: u.shape(zone), qty, next: LV_BAYS[LV_BAYS.indexOf(zone) + 1] ?? "Dispatch" });
      }
    }
  }
  return lots.sort(lotOrder);
}

// ------------------------------------------------------- how long they stood

/** What places a lot in the ledger: whose it is, what it is recorded as, where it stands and where it goes. */
export type FloorLotAt = Pick<FloorLot, "line" | "mo" | "item" | "zone" | "next">;
/** Since when a lot's oldest piece stands where it is, for how many days, and how many of its pieces have stood a week and more. */
export interface FloorWaited { sinceISO: string; ageDays: number; late: number }
/** A ledger record as a wait reads it: its day (dayNumber) and its pieces. */
export interface FloorDated { d: number; qty: number }

/** The first step a panel is recorded at in a bay — the punch at Fabrication, whose press is its second. */
const LV_ZONE_STEP: Partial<Record<FloorStop, LvStep>> = { Cut: "Punching", Bending: "Bending", Painting: "Painting", Dispatch: LV_DELIVERED };

type LedgerKey = [item: string, dept: string, times: number];

/** The ledger records a lot's wait is read from, as [item, department, what one counts for]: the ones that
 *  stood its pieces in its bay (`came`), and the ones that took them on — the next stage's, or delivery's (`went`).
 *  A transformer's are its component's at the two stages; a panel's as the tracker counts them (lvLedgerKeys). */
export function lotWaitKeys(lot: FloorLotAt): { came: LedgerKey[]; went: LedgerKey[] } {
  if (lot.line === "TR") return { came: [[lot.item, lot.zone, 1]], went: [[lot.item, lot.next === "Dispatch" ? DELIVERED_STAGE : lot.next, 1]] };
  const came = LV_ZONE_STEP[lot.zone], went = LV_ZONE_STEP[lot.next];
  return { came: came ? lvLedgerKeys(lot.item, came) : [], went: went ? lvLedgerKeys(lot.item, went) : [] };
}

/** How long a lot has stood in its bay: since the day its bay recorded the oldest piece the next stage has not
 *  taken yet (floorWaiting — the Floor pages' own reckoning), and how many of its pieces have stood a week and
 *  more. `dated` gives an order's records at an item and department. */
export function lotWait(lot: FloorLotAt, dated: (mo: string, item: string, dept: string) => readonly FloorDated[], today: number): FloorWaited | null {
  const keys = lotWaitKeys(lot);
  const rows = (of: LedgerKey[]) => of.flatMap(([item, dept, times]) => dated(lot.mo, item, dept).map((e) => ({ d: e.d, qty: e.qty * times })));
  const left = floorWaiting(rows(keys.came), rows(keys.went).reduce((s, e) => s + e.qty, 0));
  if (left.length === 0) return null;
  return {
    sinceISO: toISODate(dateFromDayNumber(left[0].d)),
    ageDays: Math.max(0, today - left[0].d),
    late: left.reduce((n, e) => (today - e.d >= FLOOR_WAIT_LATE ? n + e.qty : n), 0),
  };
}

/** What the open orders delivered on one day, a line: the pieces and the orders they were of. */
export interface FloorDeliveredDay { pieces: number; orders: number }

/** A ledger record of an order, as the floor reads it: its item and department, its day (dayNumber) and its pieces. */
export interface FloorRecord extends FloorDated { mo: string; item: string; dept: string }

/** What the open orders delivered on one day, a line — the ledger's delivery records of that day, counted as
 *  floorDelivered counts: each component a transformer order takes, a panel (or a box made part by part) whole.
 *  Net of what was taken back that day, an order by an order; one that sent nothing net is not counted. */
export function floorDeliveredOn(records: readonly FloorRecord[], tr: readonly FloorTrOrder[], lv: readonly FloorLvOrder[], day: number): Record<ProductLine, FloorDeliveredDay> {
  const trOpen = new Map(tr.filter((o) => o.status === "open").map((o) => [o.mo, o.items]));
  const lvOpen = new Set(lv.filter((o) => o.status === "open").map((o) => o.mo));
  const sent: Record<ProductLine, Map<string, number>> = { TR: new Map(), LV: new Map() };
  for (const e of records) {
    if (e.dept !== DELIVERED_STAGE || e.d !== day) continue;
    const items = trOpen.get(e.mo);
    const line: ProductLine | null = isItem(e.item) ? (items && items[e.item].eligible && !items[e.item].excluded ? "TR" : null)
      : e.item === LV_ITEM && lvOpen.has(e.mo) ? "LV" : null;
    if (line) sent[line].set(e.mo, (sent[line].get(e.mo) ?? 0) + e.qty);
  }
  const dayOf = (byOrder: ReadonlyMap<string, number>): FloorDeliveredDay => {
    const net = [...byOrder.values()].filter((n) => n > 0);
    return { pieces: net.reduce((s, n) => s + n, 0), orders: net.length };
  };
  return { TR: dayOf(sent.TR), LV: dayOf(sent.LV) };
}

/** The pieces of the open orders already delivered, a line — what the trailers
 *  took: a transformer's components each, a panel (or a box made part by part) whole. */
export function floorDelivered(tr: readonly FloorTrOrder[], lv: readonly FloorLvOrder[]): Record<ProductLine, number> {
  const pieces = { TR: 0, LV: 0 };
  for (const o of tr) {
    if (o.status !== "open") continue;
    for (const item of ITEMS) {
      const c = o.items[item];
      if (c && c.eligible && !c.excluded) pieces.TR += Math.max(0, Math.round(c.delivered));
    }
  }
  for (const o of lv) if (o.status === "open") pieces.LV += Math.max(0, Math.round(o.state.delivered));
  return pieces;
}

/** A bay's lots in the order they are laid out and listed: the urgent first,
 *  then the largest, each order's parts together. */
function lotOrder(a: FloorLot, b: FloorLot): number {
  return FLOOR_ZONES.indexOf(a.zone) - FLOOR_ZONES.indexOf(b.zone)
    || Number(b.urgent) - Number(a.urgent)
    || Number(a.line === "LV") - Number(b.line === "LV")
    || a.mo.localeCompare(b.mo, undefined, { numeric: true })
    || a.part.localeCompare(b.part);
}

interface FloorZoneSummary {
  zone: FloorZone;
  pieces: number;
  orders: number;
  /** The longest a piece has stood there, in days — null where no dated record tells. */
  oldestDays: number | null;
  /** Pieces by part name, the most first. */
  parts: { part: string; pieces: number }[];
}

/** Each bay's totals, in the bays' order — an empty bay included. */
export function zoneSummaries(lots: readonly FloorLot[]): FloorZoneSummary[] {
  return FLOOR_ZONES.map((zone) => {
    const mine = lots.filter((l) => l.zone === zone);
    const parts = new Map<string, { part: string; pieces: number }>();
    for (const l of mine) {
      const key = `${l.line}|${l.part}`;
      const p = parts.get(key);
      if (p) p.pieces += l.qty;
      else parts.set(key, { part: l.part, pieces: l.qty });
    }
    return {
      zone,
      pieces: mine.reduce((s, l) => s + l.qty, 0),
      orders: new Set(mine.map(lotOrderKey)).size,
      oldestDays: mine.reduce<number | null>((max, l) => (l.ageDays === null ? max : Math.max(max ?? 0, l.ageDays)), null),
      parts: [...parts.values()].sort((a, b) => b.pieces - a.pieces || a.part.localeCompare(b.part)),
    };
  });
}

// ------------------------------------------------------------- how it looks

/** What a piece's surface is, by the bay it stands in: cut plate, raw welded
 *  steel, the matt grey shot blast leaves, then paint. */
export const FLOOR_FINISHES = ["plate", "raw", "blasted", "painted"] as const;
export type FloorFinish = (typeof FLOOR_FINISHES)[number];

export const FLOOR_ZONE_FINISH: Record<FloorZone, FloorFinish> = {
  Cut: "plate",
  Bending: "plate",
  Welding: "raw",
  ShotBlast: "blasted",
  Painting: "painted",
};

export const FLOOR_FINISH_LABEL: Record<FloorFinish, string> = {
  plate: "Cut sheet",
  raw: "Welded, raw steel",
  blasted: "Shot blasted",
  painted: "Painted",
};

/** Each finish's colour in the scene (theme tokens, app/globals.css) — the
 *  painted one's when the order names no paint the table knows. */
export const FLOOR_FINISH_COLOR: Record<FloorFinish, string> = {
  plate: "var(--floor-plate)",
  raw: "var(--floor-raw)",
  blasted: "var(--floor-blasted)",
  painted: "var(--floor-paint)",
};

/** RAL Classic paints, as the colour chart prints them — the greys a
 *  transformer and a panel are painted in, and the common others. */
const RAL_HEX: Readonly<Record<string, string>> = {
  "1015": "#e6d2b5", "1018": "#faca30", "1021": "#eec900", "2004": "#e25303", "3000": "#a72920", "3020": "#c1121c",
  "5010": "#004f7c", "5015": "#007cb0", "5017": "#005b8c", "6005": "#114232", "6011": "#6c7c59", "6018": "#48a43f", "6029": "#006f3d",
  "7001": "#8c969d", "7004": "#9b9b9b", "7011": "#555d61", "7012": "#575d5e", "7015": "#4f5358", "7016": "#383e42", "7021": "#2f3234",
  "7024": "#45494e", "7030": "#919089", "7031": "#5b686d", "7032": "#b5b0a1", "7033": "#7f8274", "7035": "#c5c7c4", "7036": "#979392",
  "7037": "#7a7b7a", "7038": "#b0b0a9", "7040": "#989ea1", "7042": "#8e9291", "7044": "#b7b3a8", "7045": "#8d9295", "7046": "#7f868a",
  "7047": "#c8c8c7", "9001": "#e9e0d2", "9002": "#d7d5cb", "9003": "#ecece7", "9005": "#0e0e10", "9006": "#a1a1a0", "9007": "#878581",
  "9010": "#f1ece1", "9011": "#27292b", "9016": "#f1f0ea", "9017": "#2a292a",
};

/** The RAL code a plan's paint names ("RAL-7035", "ral 7033", "7035") — the
 *  one after the word RAL, else the text's only four digits; null for any
 *  other text, or a code the table does not hold. */
export function ralCode(ral: string | null | undefined): string | null {
  const text = ral ?? "";
  const named = /RAL\D{0,3}(\d{4})(?!\d)/i.exec(text)?.[1];
  const all = text.match(/(?<!\d)\d{4}(?!\d)/g) ?? [];
  const code = named ?? (all.length === 1 ? all[0] : null);
  return code && RAL_HEX[code] ? code : null;
}

/** A plan's paint as a colour — null where ralCode finds none. */
export function ralHex(ral: string | null | undefined): string | null {
  const code = ralCode(ral);
  return code ? RAL_HEX[code] : null;
}

/** A lot's finish in words, and its paint as the plan names it ("RAL 7035") —
 *  what the Excel sheet and the assistant say of it. */
export function lotFinishWords(lot: Pick<FloorLot, "zone" | "ral">): { finish: string; paint: string | null } {
  return { finish: FLOOR_FINISH_LABEL[FLOOR_ZONE_FINISH[lot.zone]], paint: lot.ral ? `RAL ${lot.ral}` : null };
}

/** How the scene colours its pieces: as they really look (their finish, the
 *  painted ones in their order's paint), each in its product's colour, or each
 *  lot by how long its oldest piece has stood in its bay. */
export type FloorLook = "real" | "product" | "wait";

/** How a wait reads on the floor: fresh, three days and more, a week and more (floorWaitTone) — none where the ledger does not say. */
export const FLOOR_WAITS = ["fresh", "warn", "bad"] as const;
export type FloorWaitTone = (typeof FLOOR_WAITS)[number];
export const FLOOR_WAIT_LABEL: Record<FloorWaitTone, string> = { fresh: `Oldest piece under ${daysWords(FLOOR_WAIT_MARKED)}`, warn: `${daysWords(FLOOR_WAIT_MARKED)} and more`, bad: "A week and more" };
/** A lot no dated record tells the wait of: drawn as plain cut sheet, and named so in the key. */
export const FLOOR_WAIT_UNKNOWN = { color: "var(--floor-plate)", label: "No dated record" } as const;
export const FLOOR_WAIT_COLOR: Record<FloorWaitTone, string> = { fresh: "var(--floor-fresh)", warn: "var(--floor-waiting)", bad: "var(--floor-late)" };
export const lotWaitTone = (lot: Pick<FloorLot, "ageDays">): FloorWaitTone | null => (lot.ageDays === null ? null : floorWaitTone(lot.ageDays) ?? "fresh");

/** A lot's colour in the scene, as a CSS colour: a token of the theme, or a paint's own. */
export function lotColor(lot: Pick<FloorLot, "zone" | "product" | "ral" | "ageDays">, look: FloorLook): string {
  if (look === "product") return productColor(lot.product);
  if (look === "wait") {
    const tone = lotWaitTone(lot);
    return tone ? FLOOR_WAIT_COLOR[tone] : FLOOR_WAIT_UNKNOWN.color;
  }
  const finish = FLOOR_ZONE_FINISH[lot.zone];
  return (finish === "painted" ? ralHex(lot.ral) : null) ?? FLOOR_FINISH_COLOR[finish];
}

/** Said in the scene's place where the browser draws no WebGL. */
export const NO_3D_FLOOR = "This browser cannot draw 3D — the pieces are listed beside.";

/** Whether a lot answers a search: letters of its MO, its code (BOM) or its SOI. */
export function lotMatches(lot: Pick<FloorLot, "mo" | "bom" | "soi">, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [lot.mo, lot.bom, lot.soi ?? ""].some((v) => v.toLowerCase().includes(s));
}

// ---------------------------------------------------------------- the layout

/** A patch of floor on the plan: its middle and its size, in metres (x across, z deep). */
export interface FloorRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

/** What stands on the plan for the eye alone — the machines of a bay, the
 *  paint lines, the cranes over the halls, the fabrication hall's door. */
type FloorFixtureKind = "laser" | "punch" | "press" | "bench" | "blast" | "line" | "crane" | "door" | "truck";


export interface FloorFixture extends FloorRect {
  kind: FloorFixtureKind;
  /** Named over it in the scene, when it has a name of its own. */
  label?: string;
  /** Turned a quarter: its long side runs down the plan (z) — `w` and `d` are still its room on the plan. */
  turn?: boolean;
  /** Its front — where its operator stands and its name sits — is its far side, up the plan. */
  back?: boolean;
  /** The code of the machine it is on Machines & Lines — what lights its lamp (lib/domain/floorMachines.ts).
   *  The bending corner's presses are one machine there, and share its code. */
  machine?: string;
}

/** The front of a fixture, `out` metres off it: down the plan, or up it where its front is its far side. */
export const fixtureFront = (f: FloorFixture, out = 0) => f.z + (f.back ? -1 : 1) * (f.d / 2 + out);

/** Where someone stands at a machine: in front of it, clear of the pieces. */
export function stationOf(f: FloorFixture, i: number): [number, number] | null {
  const side = f.back ? -1 : 1;
  const front = fixtureFront(f, 0.45);
  if (f.kind === "laser") return [f.x - f.w * 0.42, front + side * 0.25];
  if (f.kind === "press") return [f.x, front + side * 0.2];
  if (f.kind === "punch") return [f.x + f.w / 2 + 0.5, f.z];
  // every other welding table is manned
  if (f.kind === "bench") return i % 2 === 0 ? [f.x - 0.2, front - side * 0.15] : null;
  if (f.kind === "blast") return [f.x + f.w / 2 + 0.5, f.z - 0.6];
  // at a paint line's loading end
  if (f.kind === "line") return [f.x - f.w * 0.37, front + side * 0.1];
  return null;
}

/** A point of the plan, in metres. */
export type FloorPoint = readonly [x: number, z: number];

/** A forklift's lane: from the edge of one bay to the edge of the next (or out
 *  of the dispatch door), through the aisles. */
export interface FloorRoute {
  from: FloorZone;
  to: FloorStop;
  path: readonly FloorPoint[];
}

export interface FloorPlan {
  /** The building's footprint, centred on the origin. */
  w: number;
  d: number;
  zones: Record<FloorZone, {
    /** The bay's floor — more than one where a department works two bays. */
    pads: readonly FloorRect[];
    /** Where its finished pieces stand, when not all over its pads: clear of its machines. */
    stand?: readonly FloorRect[];
  }>;
  fixtures: readonly FloorFixture[];
  /** The forklifts' lanes: one for every way a bay's pieces go next. */
  routes: readonly FloorRoute[];
  /** Where the plant's forklifts stand while they have nothing to carry, nose up the plan —
   *  a spot a forklift: the plant has as many forklifts as spots. */
  parking: readonly FloorPoint[];
}

/** `n` fixtures of one kind in a row along x, the first middle at `x0`, `step` apart — each the machine of its code, where given. */
const row = (kind: FloorFixtureKind, n: number, x0: number, step: number, z: number, w: number, d: number, machines: readonly string[] = []): FloorFixture[] =>
  Array.from({ length: n }, (_, i) => ({ kind, x: x0 + i * step, z, w, d, ...(machines[i] ? { machine: machines[i] } : {}) }));

/** The bay each kind of machine stands in — where its operator is counted. */
export const FIXTURE_ZONE: Partial<Record<FloorFixtureKind, FloorZone>> = { laser: "Cut", punch: "Cut", press: "Bending", bench: "Welding", blast: "ShotBlast", line: "Painting" };

// The lanes' own points: in front of the fabrication hall's pieces, through its
// door, across the open floor between the bays, and straight across the paint
// block, between the painted pieces, to the delivery door and the trailer outside it.
const HALL_DOOR_X = -2.3;
const DISPATCH_Z = 3.6;
const FAB: FloorPoint = [-12, -3.7];
const FAB_DOOR: FloorPoint = [HALL_DOOR_X, -3.7];
const HALL: FloorPoint = [HALL_DOOR_X, 0.6];
const BEND: FloorPoint = [5.8, -3.7];
const WELD: FloorPoint = [-8.5, 2];
const BLAST: FloorPoint = [3.7, 6.1];
const PAINT_GATE: FloorPoint = [9.4, DISPATCH_Z];
const PAINT_IN: FloorPoint = [13.4, DISPATCH_Z];
const PAINT_OUT: FloorPoint = [19.8, DISPATCH_Z];
const DISPATCH: FloorPoint = [31.2, DISPATCH_Z];

/** The plant's layout, after the owner's sketch — its proportions; the sketch
 *  carried no dimensions. One hall for all fabrication across the top (the
 *  lasers along its back wall, the punches down its side), the panels'
 *  bending in its corner; under it on the left the transformers' welding
 *  bays; shot blast beside them, past the door
 *  of the fabrication hall, its two machines against the plant's wall; and
 *  down the right the paint block: a paint line across each of its ends and
 *  the painted pieces waiting between them, the delivery door in its outer
 *  wall. A lane is kept clear in front of the fabrication hall's pieces and
 *  across the middle of the painted ones for the forklifts' lanes
 *  (`routes`; lib/domain/floorMotion.ts drives the plant's two forklifts
 *  along them, from their parking beside the hall's door). The machines are
 *  the ones Machines & Lines lists, a bay's finished pieces standing in
 *  front of them. */
export const FLOOR_PLAN: FloorPlan = {
  w: 58.6,
  d: 34.6,
  zones: {
    Cut: { pads: [{ x: -14, z: -9.6, w: 28.8, d: 13.6 }], stand: [{ x: -12.1, z: -8.2, w: 25, d: 7.2 }] },
    Bending: { pads: [{ x: 5.8, z: -9.6, w: 9.2, d: 13.6 }], stand: [{ x: 5.8, z: -8.6, w: 9.2, d: 8 }] },
    Welding: {
      pads: [{ x: -18.8, z: 1, w: 19.2, d: 6 }, { x: -18.8, z: 7.6, w: 19.2, d: 5.6 }, { x: -18.8, z: 13.8, w: 19.2, d: 5.2 }],
      stand: [{ x: -18.8, z: 2, w: 19.2, d: 4 }, { x: -18.8, z: 8.4, w: 19.2, d: 4 }, { x: -18.8, z: 14.5, w: 19.2, d: 3.8 }],
    },
    ShotBlast: { pads: [{ x: 1, z: 11.8, w: 18.8, d: 9.2 }], stand: [{ x: 1, z: 9.9, w: 18.8, d: 5.4 }] },
    Painting: { pads: [{ x: 19.8, z: -1.4, w: 17.2, d: 30 }], stand: [{ x: 19.8, z: -4.8, w: 15.6, d: 14 }, { x: 19.8, z: 7.1, w: 15.6, d: 4.2 }] },
  },
  fixtures: [
    // the five sheet lasers, the four turret punches, the bending presses — by their codes on Machines & Lines
    ...row("laser", 5, -24.6, 5.1, -14.6, 4.4, 2.4, ["B4-10", "B4-09", "B4-07", "B4-12", "B4-11"]),
    ...["B4-06", "B4-05", "B4-04", "B4-03"].map((machine, i): FloorFixture => ({ kind: "punch", x: -27, z: -10.9 + i * 2.3, w: 2.2, d: 2, machine })),
    ...row("press", 3, 2.9, 2.9, -14.9, 2.5, 1.6, ["BND-1", "BND-1", "BND-1"]),
    ...[-1.2, 5.6, 11.9].flatMap((z) => row("bench", 6, -26.4, 3.2, z, 2, 0.9)),
    // the two shot blast machines, against the plant's wall
    { kind: "blast", x: -4, z: 14.9, w: 4.2, d: 3, machine: "SB-1" },
    { kind: "blast", x: 5, z: 14.9, w: 4.2, d: 3, machine: "SB-2" },
    // a paint line across each end of the paint block
    { kind: "line", label: "Paint line 1", x: 19.8, z: -14.4, w: 14.4, d: 3, machine: "PL-1" },
    { kind: "line", label: "Paint line 2", x: 19.8, z: 11.6, w: 14.4, d: 3, back: true, machine: "PL-2" },
    { kind: "crane", x: -9.2, z: -8, w: 39.6, d: 1 },
    { kind: "crane", x: -18.8, z: 10, w: 19.6, d: 1 },
    { kind: "door", label: "Door", x: HALL_DOOR_X, z: -2.4, w: 11.8, d: 0.3 },
    // the way out: the delivery door in the paint block's outer wall, and where a trailer stands to be loaded
    { kind: "door", label: "Delivery", x: 29.3, z: DISPATCH_Z, w: 0.3, d: 4.4, turn: true },
    { kind: "truck", x: 33.6, z: DISPATCH_Z, w: 2.6, d: 12, turn: true },
  ],
  routes: [
    { from: "Cut", to: "Welding", path: [FAB, FAB_DOOR, HALL, WELD] },
    { from: "Cut", to: "Bending", path: [FAB, BEND] },
    { from: "Bending", to: "Painting", path: [BEND, FAB_DOOR, HALL, PAINT_GATE, PAINT_IN] },
    { from: "Welding", to: "ShotBlast", path: [WELD, [-4, 4.6], BLAST] },
    { from: "ShotBlast", to: "Painting", path: [BLAST, PAINT_GATE, PAINT_IN] },
    { from: "ShotBlast", to: "Dispatch", path: [BLAST, PAINT_GATE, DISPATCH] },
    { from: "Painting", to: "Dispatch", path: [PAINT_OUT, DISPATCH] },
  ],
  // the plant's two forklifts, on the open floor beside the hall's door
  parking: [[7.3, -0.3], [9.9, -0.3]],
};

/** One piece on its spot: which lot it belongs to and where its foot stands. */
interface FloorSpot {
  lot: number;
  shape: FloorShape;
  x: number;
  y: number;
  z: number;
}

/** One piece drawn: its spot, and the finish its bay gives it. */
export interface FloorPiece extends FloorSpot {
  finish: FloorFinish;
}

/** Room kept clear inside a bay's edge, between pieces, and between two lots. */
export const PACK = { margin: 0.7, gap: 0.3, lotGap: 0.7 };

/** Lays `counts[i]` pieces of each lot in rows across the patches, one patch
 *  after the other; null when they do not all fit. */
function lay(rects: readonly FloorRect[], lots: readonly { index: number; shape: FloorShape }[], counts: readonly number[]): FloorSpot[] | null {
  const out: FloorSpot[] = [];
  let r = 0;
  let minX = 0, maxX = 0, maxZ = 0, x = 0, z = 0, rowD = 0;
  const enter = (i: number) => {
    const rect = rects[i];
    minX = rect.x - rect.w / 2 + PACK.margin;
    maxX = rect.x + rect.w / 2 - PACK.margin;
    maxZ = rect.z + rect.d / 2 - PACK.margin;
    x = minX;
    z = rect.z - rect.d / 2 + PACK.margin;
    rowD = 0;
  };
  enter(0);
  for (let i = 0; i < lots.length; i++) {
    const size = PIECE_SIZE[lots[i].shape];
    let left = counts[i];
    while (left > 0) {
      if (x + size.w > maxX && x > minX) {
        x = minX;
        z += rowD + PACK.gap;
        rowD = 0;
      }
      if (x + size.w > maxX || z + size.d > maxZ) {
        // this patch is full (or too small for the piece): on to the next
        if (++r >= rects.length) return null;
        enter(r);
        continue;
      }
      const n = Math.min(left, size.stack);
      for (let k = 0; k < n; k++) out.push({ lot: lots[i].index, shape: lots[i].shape, x: x + size.w / 2, y: k * size.h, z: z + size.d / 2 });
      left -= n;
      rowD = Math.max(rowD, size.d);
      x += size.w + PACK.gap;
    }
    x += PACK.lotGap;
  }
  return out;
}

/**
 * Where a bay's pieces stand: its lots in rows, each lot's pieces together.
 * A bay holding more than its floor can show draws every lot thinner by the
 * same share (never fewer than one piece of a lot) — the counts beside the
 * scene stay the real ones. `drawn[i]` is how many of `lots[i]` are drawn:
 * 0 for a lot the bay has no room left for at all.
 */
export function packZone(rects: readonly FloorRect[], lots: readonly { index: number; shape: FloorShape; qty: number }[]): { pieces: FloorSpot[]; drawn: number[] } {
  if (lots.length === 0 || rects.length === 0) return { pieces: [], drawn: lots.map(() => 0) };
  for (let share = 1; share > 0.002; share *= 0.8) {
    const counts = lots.map((l) => Math.max(1, Math.floor(l.qty * share)));
    const pieces = lay(rects, lots, counts);
    if (pieces) return { pieces, drawn: counts };
  }
  // more lots than spots: one piece each, as many lots as fit
  for (let n = lots.length - 1; n > 0; n--) {
    const pieces = lay(rects, lots.slice(0, n), lots.slice(0, n).map(() => 1));
    if (pieces) return { pieces, drawn: lots.map((_, i) => (i < n ? 1 : 0)) };
  }
  return { pieces: [], drawn: lots.map(() => 0) };
}

/** Every piece drawn on the plan, and how many of each lot (by its index in `lots`). */
export function layFloor(plan: FloorPlan, lots: readonly FloorLot[]): { pieces: FloorPiece[]; drawn: number[] } {
  const pieces: FloorPiece[] = [];
  const drawn = lots.map(() => 0);
  for (const zone of FLOOR_ZONES) {
    const mine = lots.flatMap((l, index) => (l.zone === zone ? [{ index, shape: l.shape, qty: l.qty }] : []));
    const packed = packZone(plan.zones[zone].stand ?? plan.zones[zone].pads, mine);
    pieces.push(...packed.pieces.map((p) => ({ ...p, finish: FLOOR_ZONE_FINISH[zone] })));
    mine.forEach((l, i) => { drawn[l.index] = packed.drawn[i]; });
  }
  return { pieces, drawn };
}
