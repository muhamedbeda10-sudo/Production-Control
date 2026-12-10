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

/** The ledger's item code for a whole panel — the panel is its own component. */
export const LV_ITEM = "PNL";

/** The panel types the plan sheet names — the Product column on this line, where the transformers' Tank / Top Cover / Core Frame mean
 *  nothing. Free text is still accepted, so a new type needs no code change. */
export const LV_PRODUCTS = ["USS", "LSS"] as const;

/** The plans the LV line imports, each from its own sheet: the panels' plan
 *  (the line's main one, "") and the meter boxes' plan ("MB"). They share the
 *  tracker, the stages and the ledger; a plan's import only revises — and
 *  takes off the month — the orders of its own plan. */
export const LV_FAMILIES = ["", "MB"] as const;
export type LvFamily = (typeof LV_FAMILIES)[number];
export const LV_FAMILY_LABEL: Record<LvFamily, string> = { "": "LV panels", MB: "Meter boxes" };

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
/** A stage's done-word, for the sentences the guards write. */
export const LV_STAGE_DONE: Record<LvStep, string> = {
  Punching: "punched",
  Pressing: "pressed",
  Bending: "bent",
  Painting: "painted",
  Delivered: "delivered",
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

/** The steps a state passes, in order: the chain — with the press after the
 *  punch on a part that is pressed. */
export function lvStepsOf(s: LvState): readonly LvStep[] {
  return s.punched === undefined ? LV_CHAIN : LV_STEPS;
}

/** A step's own figure: the punch's is the punched (pressed or not), the
 *  press's the pressed — the same figure where punching is one step. */
export function lvStepOf(s: LvState, step: LvStep): number {
  if (step === "Punching") return s.punched ?? s.punch;
  return step === LV_PRESS ? s.punch : s[FIELD[step]];
}

/** The step before this one — the order quantity for the first. */
function upstream(s: LvState, step: LvStep): number {
  const steps = lvStepsOf(s);
  const i = steps.indexOf(step);
  return i === 0 ? (s.required > 0 ? s.required : Number.POSITIVE_INFINITY) : lvStepOf(s, steps[i - 1]);
}
/** The step after this one — nothing after delivery. */
function downstream(s: LvState, step: LvStep): number {
  const steps = lvStepsOf(s);
  const i = steps.indexOf(step);
  return i === steps.length - 1 ? 0 : lvStepOf(s, steps[i + 1]);
}

/**
 * The chain guard as a pair of numbers: how many more panels this order can
 * take at `step`, and how many can be taken back off it. A step can only
 * reach what the step before it reached, and can only drop to what the
 * step after it already consumed. Punching is bounded by the order quantity
 * — unbounded while the order has none. A step the state does not pass (the
 * press, where punching is one step) takes nothing.
 */
export function lvCaps(s: LvState, step: LvStep): { add: number; sub: number } {
  if (!lvStepsOf(s).includes(step)) return { add: 0, sub: 0 };
  const here = lvStepOf(s, step);
  const up = upstream(s, step);
  return {
    add: Number.isFinite(up) ? Math.max(0, up - here) : Number.POSITIVE_INFINITY,
    sub: Math.max(0, here - downstream(s, step)),
  };
}

/** Why a change of `delta` at `step` cannot be made, or null when it can —
 *  the sentence the cell shows. */
export function lvChainError(s: LvState, step: LvStep, delta: number, label: string): string | null {
  if (delta === 0) return null;
  const steps = lvStepsOf(s);
  const i = steps.indexOf(step);
  if (i < 0) return `Chain check: ${label} is not ${LV_STAGE_DONE[step]} — it has no ${LV_STAGE_LABEL[step].toLowerCase()} to record.`;
  const caps = lvCaps(s, step);
  const done = LV_STAGE_DONE[step];
  if (delta > 0 && delta > caps.add) {
    const before = i === 0 ? `the order is for ${s.required}` : `only ${upstream(s, step)} ${LV_STAGE_DONE[steps[i - 1]]}`;
    return `Chain check: ${label} would have ${lvStepOf(s, step) + delta} ${done} but ${before} — max extra now: ${caps.add}.`;
  }
  if (delta < 0 && -delta > caps.sub) {
    const after = i === steps.length - 1 ? 0 : downstream(s, step);
    return `Chain check: ${label} cannot drop below ${after} ${done} — ${after} already went on to ${steps[Math.min(i + 1, steps.length - 1)].toLowerCase()}. Undo the later stage first.`;
  }
  return null;
}

/** The room of a record of the WHOLE stage — a whole box's, which moves
 *  every step of it at once: on a part pressed after its punch a punching
 *  record punches and presses, so it can add what the punch can and take
 *  back what the press can. */
export function lvStageCaps(s: LvState, stage: LvChainStage): { add: number; sub: number } {
  if (stage !== "Punching" || s.punched === undefined) return lvCaps(s, stage);
  return { add: lvCaps(s, "Punching").add, sub: lvCaps(s, LV_PRESS).sub };
}

/** Why a record of the WHOLE stage cannot be made (lvStageCaps), or null. */
export function lvStageChainError(s: LvState, stage: LvChainStage, delta: number, label: string): string | null {
  if (stage !== "Punching" || s.punched === undefined) return lvChainError(s, stage, delta, label);
  return lvChainError(s, delta > 0 ? "Punching" : LV_PRESS, delta, label);
}

/** A panel order is finished when every panel has been delivered. */
export function lvComplete(s: LvState): number {
  return s.required > 0 ? Math.min(s.paint, s.required) : s.paint;
}

/**
 * The first link of the chain a state breaks, or null when it holds:
 *
 *   delivered ≤ painted ≤ bent ≤ punched ≤ order qty
 *
 * (and, on a part pressed after its punch, bent ≤ pressed ≤ punched).
 *
 * `lvChainError` judges one change at one stage; this judges the state as
 * a whole, which is what an EDIT or a DELETE of a log row needs — lowering
 * a punching row can leave the bending after it hanging, and only the whole
 * chain says so. `delivery: false` leaves the last link out: Delivered read
 * in before may stand ahead of the painting recorded —
 * the caller refuses it only for a change that widens it.
 */
export function lvChainViolation(s: LvState, label: string, opts: { delivery?: boolean } = {}): string | null {
  const word = (st: LvStep) => LV_STAGE_DONE[st];
  const steps = lvStepsOf(s);
  for (let i = steps.length - 1; i > 0; i--) {
    if (opts.delivery === false && steps[i] === LV_DELIVERED) continue;
    const here = lvStepOf(s, steps[i]);
    const up = lvStepOf(s, steps[i - 1]);
    if (here > up) return `Chain check: ${label} would have ${here} ${word(steps[i])} but only ${up} ${word(steps[i - 1])} — ${word(steps[i])} must stay ≤ ${word(steps[i - 1])}.`;
  }
  const punched = lvStepOf(s, "Punching");
  if (s.required > 0 && punched > s.required) return `Chain check: order ${label} is for ${s.required} — punched would reach ${punched}.`;
  return null;
}
