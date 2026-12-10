// An LV panel on the floor.
//
// A transformer is six components, each cut, welded and painted on its own,
// so its tracker is a grid. A panel is ONE thing that passes three stages in
// order — punched, bent, painted — and is then delivered, so its tracker is
// a row of four cells and one chain rule:
//
//   delivered ≤ painted ≤ bent ≤ punched ≤ order qty
//
// (The panels were welded between bending and painting once; that stage is
// gone from the app — migration 20261118120000_drop_lv_welding.)
//
// The stages are recorded in the same ledger as the transformers', under
// their own department names and one item code for "the panel", so the
// daily log, its corrections and its audit trail need nothing new.
//
// Punching is two steps on the parts that are pressed after their punch (a
// meter box's box and bottom cover — lib/domain/meterBox.ts): the punch,
// then the press. Such a part's state carries both figures, and its chain
// has one more link:
//
//   … ≤ bent ≤ pressed ≤ punched ≤ order qty
//
// The press is no stage of its own: a part is through punching once it is
// pressed, so `punch` — what bending can take — is then the pressed.

import type { BoxLine } from "./lines";

/** The ledger's item code for a whole panel — the panel is its own component. */
export const LV_ITEM = "PNL";

/** The panel types the plan sheet names — the Product column on this line, where the transformers' Tank / Top Cover / Core Frame mean
 *  nothing. Free text is still accepted, so a new type needs no code change. */
export const LV_PRODUCTS = ["USS", "LSS"] as const;

/** The engine's two box plans, each a line of its own since ADR 0026: a tracker row's `family` ("" the panels' plan,
 *  "MB" the meter boxes') is its line. They share the tracker table, the stages and the trace. */
export const boxLineOf = (family: string): BoxLine => (family === "MB" ? "MB" : "LV");
/** A box line's rows. */
export const rowsOfLine = <T extends { family: string }>(rows: readonly T[], line: BoxLine): T[] => rows.filter((r) => boxLineOf(r.family) === line);

/** The three production stages, in the order a panel passes them. */
export const LV_STAGES = ["Punching", "Bending", "Painting"] as const;
export type LvStage = (typeof LV_STAGES)[number];

export const LV_DELIVERED = "Delivered";
/** The whole chain a cell can sit on: the stages, then delivery. */
export const LV_CHAIN = [...LV_STAGES, LV_DELIVERED] as const;
export type LvChainStage = (typeof LV_CHAIN)[number];

/** The press: the second step of punching, on the parts that take it. Its
 *  own name in the ledger, under punching's key. */
export const LV_PRESS = "Pressing";
/** Every step a record can sit on, in order: the chain, with the press after
 *  the punch. */
export const LV_STEPS = ["Punching", LV_PRESS, "Bending", "Painting", LV_DELIVERED] as const;
export type LvStep = (typeof LV_STEPS)[number];

export const LV_STAGE_LABEL: Record<LvStep, string> = {
  Punching: "Punching",
  Pressing: "Pressing",
  Bending: "Bending",
  Painting: "Painting",
  Delivered: "Delivered",
};
/** Column heads — short, the way the transformer tracker writes its own. */
export const LV_STAGE_SHORT: Record<LvStep, string> = {
  Punching: "Punch",
  Pressing: "Press",
  Bending: "Bend",
  Painting: "Paint",
  Delivered: "Dlvd",
};

/** One panel order's position on the chain, all-time totals per stage. */
export interface LvState {
  required: number;
  /** Through punching — what bending can take: the punched, or on a part
   *  pressed after its punch, the pressed. */
  punch: number;
  /** Only on a part pressed after its punch: how many are punched, pressed
   *  or not (`punch` ≤ `punched`). Absent where punching is one step. */
  punched?: number;
  bend: number;
  /** Welded — read from the sheet's MB / LV plans (their Weld cells), shown on the Plan Tracker only; no
   *  stage of the app's chain (it records no welding). Absent where the plan has no Weld cell. */
  weld?: number;
  paint: number;
  delivered: number;
}

/** A state's figures that every state carries — one per stage, and the order's. */
export type LvStateField = Exclude<keyof LvState, "punched" | "weld">;

const FIELD: Record<LvChainStage, LvStateField> = {
  Punching: "punch",
  Bending: "bend",
  Painting: "paint",
  Delivered: "delivered",
};

export function lvStageOf(s: LvState, stage: LvChainStage): number {
  return s[FIELD[stage]];
}

/** A step's own figure: the punch's is the punched (pressed or not), the
 *  press's the pressed — the same figure where punching is one step. */
export function lvStepOf(s: LvState, step: LvStep): number {
  if (step === "Punching") return s.punched ?? s.punch;
  return step === LV_PRESS ? s.punch : s[FIELD[step]];
}

/** A panel order is finished when every panel has been delivered. */
export function lvComplete(s: LvState): number {
  return s.required > 0 ? Math.min(s.paint, s.required) : s.paint;
}
