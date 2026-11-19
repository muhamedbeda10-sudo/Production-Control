// A meter box on the floor, part by part.
//
// A panel is one thing through three stages. A Single or Double meter box is
// eight parts — the box assembly, its doors, covers and holders — and each
// part is punched, bent and painted on its own. A box takes one of each —
// but three hinge covers and two door glass holders (MB_PART_PER_BOX), so a
// part is counted in ITS OWN pieces and its order is the boxes times what
// one box takes. The box is as far along a stage as its slowest part — the
// boxes that part's pieces make — and it is delivered whole:
//
//   per part:  painted ≤ bent ≤ punched ≤ order qty × per box
//   the box:   delivered ≤ the fewest boxes painted of any part
//
// A USS panel is made the same way, of two parts: its skid and its case.
//
// The box assembly and the bottom cover assembly are pressed after their
// punch: punching is two steps on them — the punch, then the press — and
// bending takes only what is pressed:
//
//   bent ≤ pressed ≤ punched ≤ order qty
//
// The press is recorded on the part, under its own name in the ledger
// (LV_PRESS); a whole-box punching record punches and presses.
//
// The parts are recorded in the same ledger as the panels, each under its
// own item code, in the part's own pieces. A row under the panel's code
// (PNL) on a split order is the WHOLE box (or panel) at that stage — every
// part at once, each by what one box takes of it: the records made before it
// was split count for each of its parts, and the tracker's order row and a
// merged BOM row still record that way.

import { HELD_ROOM, type GroupMember } from "./groupSpread";
import { LV_ITEM, LV_PRESS, LV_STAGE_DONE, isLvChainStage, lvCaps, lvChainError, lvChainViolation, lvStageCaps, lvStageChainError, lvStepOf, type LvChainStage, type LvState, type LvStateField, type LvStep } from "./lv";

/** The parts of a meter box, in the plant's own order. */
export const MB_PARTS = ["BOX", "DOOR", "BTM", "ITD", "IBD", "HNG", "GLS", "INS"] as const;
/** The parts of a USS panel. */
export const USS_PARTS = ["SKID", "CASE"] as const;
/** Every part an LV order can be made of. */
export const LV_PARTS = [...MB_PARTS, ...USS_PARTS] as const;
export type MbPart = (typeof LV_PARTS)[number];

/** What an order made part by part is: a Double or Single meter box, or a
 *  USS panel. */
export type MbKind = "D" | "S" | "U";
export const MB_KIND_LABEL: Record<MbKind, string> = { D: "Double meter box", S: "Single meter box", U: "USS panel" };
/** The tag the tracker's order row wears. */
export const MB_KIND_TAG: Record<MbKind, string> = { D: "DM", S: "SM", U: "USS" };

/** How many of a part ONE box takes, where it is more than one: a meter box
 *  — Double and Single alike — has three hinge covers and two door glass
 *  holders. Every other part, and a USS panel's, is one a box. */
export const MB_PART_PER_BOX: Partial<Record<MbPart, number>> = { HNG: 3, GLS: 2 };
/** The pieces of a part one box (or panel) takes. */
export function partPerBox(part: MbPart): number {
  return MB_PART_PER_BOX[part] ?? 1;
}
/** The same, read off a ledger item code — 1 for a panel or a whole box. */
export function itemPerBox(item: string): number {
  const part = mbPartOfItem(item);
  return part ? partPerBox(part) : 1;
}
/** The whole boxes a part's pieces make. */
function boxesOf(part: MbPart, pieces: number): number {
  return Math.floor(pieces / partPerBox(part));
}
/** What a part's row wears beside its name where a box takes several: "×3". */
export function partPerBoxTag(part: MbPart): string | null {
  const n = partPerBox(part);
  return n > 1 ? `×${n}` : null;
}
/** A part's name with what one box takes of it, where several: "Hinge cover ×3". */
export function mbPartNameCounted(part: MbPart, kind: MbKind | null): string {
  const tag = partPerBoxTag(part);
  return tag ? `${mbPartName(part, kind)} ${tag}` : mbPartName(part, kind);
}
/** The same, in words — the tag's tooltip. */
export function partPerBoxWords(part: MbPart, kind: MbKind | null = null): string | null {
  const n = partPerBox(part);
  return n > 1 ? `${n} per ${wholeWord(kind)} — counted in pieces` : null;
}

/** The parts an order of this kind is made of. */
export function partsOf(kind: MbKind): readonly MbPart[] {
  return kind === "U" ? USS_PARTS : MB_PARTS;
}

/** The planner's say over an order's split, kept on the order: a kind, or
 *  "N" (one piece, as a panel). Null leaves it to the product. */
export const MB_KIND_OVERRIDES = ["D", "S", "U", "N"] as const;
export type MbKindOverride = (typeof MB_KIND_OVERRIDES)[number];
export function isMbKindOverride(x: string): x is MbKindOverride {
  return (MB_KIND_OVERRIDES as readonly string[]).includes(x);
}

/** The ledger's item code of a part — apart from the transformers' codes
 *  (their monobloc box is "MB") and the panel's "PNL". */
export const MB_PART_ITEM: Record<MbPart, string> = {
  BOX: "MB-BOX", DOOR: "MB-DOOR", BTM: "MB-BTM", ITD: "MB-ITD", IBD: "MB-IBD", HNG: "MB-HNG", GLS: "MB-GLS", INS: "MB-INS",
  SKID: "USS-SKID", CASE: "USS-CASE",
};
/** The parts pressed after their punch — punching is two steps on them. */
export const MB_PRESS_PARTS: readonly MbPart[] = ["BOX", "BTM"];
export function isPressPart(part: MbPart): boolean {
  return MB_PRESS_PARTS.includes(part);
}
/** Whether a ledger item code is a part that is pressed after its punch. */
export function isPressItem(item: string): boolean {
  return MB_PRESS_PARTS.some((p) => MB_PART_ITEM[p] === item);
}
/** The parts that are pressed, as a sentence names them. */
export const PRESS_PARTS_WORDS = "the Box assy and the Bottom cover assy of a meter box";

/** The stage a ledger row counts at on the figures of what was made: its
 *  own — but a part pressed after its punch is through punching once it is
 *  PRESSED, so its press counts as its punching and its punch alone as
 *  nothing yet. Null for a row that counts at no stage. */
export function lvCountedStage(item: string, dept: string): LvChainStage | null {
  if (isPressItem(item)) {
    if (dept === LV_PRESS) return "Punching";
    if (dept === "Punching") return null;
  }
  return isLvChainStage(dept) ? dept : null;
}

/** Every part's item code, meter boxes' and USS panels' alike. */
export const LV_PART_ITEMS: readonly string[] = LV_PARTS.map((p) => MB_PART_ITEM[p]);
/** Every item code the LV line writes to the ledger: the panel's and the parts'. */
export const LV_ITEMS: readonly string[] = [LV_ITEM, ...LV_PART_ITEMS];

/** A row of one part — of a meter box or of a USS panel. */
export function isLvPartItem(item: string): boolean {
  return LV_PART_ITEMS.includes(item);
}
/** A row of the LV line — a panel, a whole box or one of its parts. */
export function isLvItem(item: string): boolean {
  return item === LV_ITEM || isLvPartItem(item);
}
export function mbPartOfItem(item: string): MbPart | null {
  return LV_PARTS.find((p) => MB_PART_ITEM[p] === item) ?? null;
}

/** The parts' names, short — the same for both meter boxes. */
export const MB_PART_LABEL: Record<MbPart, string> = {
  BOX: "Box assy", DOOR: "Main doors", BTM: "Bottom cover assy", ITD: "Inner top door assy",
  IBD: "Inner bottom door assy", HNG: "Hinge cover", GLS: "Door glass holder", INS: "Insulation cover",
  SKID: "Skid", CASE: "Case",
};
/** A part as the drawing names it: "DM Box assy", "SM Insulation cover", "Skid". */
export function mbPartName(part: MbPart, kind: MbKind | null): string {
  if (!kind || kind === "U") return MB_PART_LABEL[part];
  if (part === "DOOR" || part === "HNG" || part === "SKID" || part === "CASE") return MB_PART_LABEL[part];
  if (part === "INS" && kind === "D") return "DM Insulation cover 2.1";
  return `${kind}M ${MB_PART_LABEL[part]}`;
}

/** lvItemLabel with what one box takes of a part, where several — a line's
 *  name where its figures are that part's pieces: "Hinge cover ×3". */
export function lvItemLabelCounted(item: string, kind: MbKind | null = null): string {
  const part = mbPartOfItem(item);
  return part ? mbPartNameCounted(part, kind) : lvItemLabel(item, kind);
}

/** What one order made part by part is called whole: a box or a panel. */
export function wholeWord(kind: MbKind | null): string {
  return kind === "D" || kind === "S" ? "box" : "panel";
}

/** What a ledger item code reads as on any screen — a panel, a whole box,
 *  a part. */
export function lvItemLabel(item: string, kind: MbKind | null = null): string {
  const part = mbPartOfItem(item);
  if (part) return mbPartName(part, kind);
  return item === LV_ITEM ? (kind ? `Whole ${wholeWord(kind)}` : "Panel") : item;
}

/** The kind an order's product names: "DMB GI V2.3" a double, "SMB …" a
 *  single meter box, "USS" a USS panel. Anything else (a CT meter box, an
 *  LSS panel) stays one piece. */
export function mbKindOfProduct(product: string | null | undefined): MbKind | null {
  const p = (product ?? "").toUpperCase();
  if (/(^|[^A-Z])DMB/.test(p)) return "D";
  if (/(^|[^A-Z])SMB/.test(p)) return "S";
  if (/(^|[^A-Z])USS([^A-Z]|$)/.test(p)) return "U";
  return null;
}

/** Whether an order is made part by part, and what it is: the planner's
 *  choice when made, else the product's — a meter box on the meter boxes'
 *  plan, a USS panel on the panels'. */
export function mbKindOf(o: { family: string; product: string | null; mbKind?: string | null }): MbKind | null {
  const o2 = o.mbKind ?? null;
  if (o2 === "N") return null;
  if (o2 === "D" || o2 === "S" || o2 === "U") return o2;
  const k = mbKindOfProduct(o.product);
  if (k === "U") return o.family === "" ? k : null;
  return o.family === "MB" ? k : null;
}

/** One part's position, all-time totals in the part's own pieces — its
 *  `required` the order's boxes times what one box takes; `delivered` is the
 *  box's. */
export interface MbPartState {
  part: MbPart;
  item: string;
  state: LvState;
}

/** An LV order's position: the box (or panel) and, on a split box, each part. */
export interface LvUnit {
  state: LvState;
  parts?: readonly MbPartState[] | null;
}

/** The order's state read off its ledger sums (all-time, per item code and
 *  stage). On a split box each part counts the whole-box rows too — a box
 *  for as many pieces as one box takes of it — and the box stands where its
 *  slowest part does. A part pressed after its punch carries both figures: a
 *  whole-box punching row counts for its punch and its press alike. `cap`
 *  holds a total to what is ordered of it: the boxes, or a part's pieces. */
export function lvUnitFromSums(
  required: number,
  sum: (item: string, dept: string) => number,
  kind: MbKind | null,
  cap: (total: number, ordered: number) => number = (v) => v,
): { state: LvState; parts: MbPartState[] | null } {
  const whole = (d: string) => sum(LV_ITEM, d);
  const delivered = cap(whole("Delivered"), required);
  if (!kind) {
    const g = (d: string) => cap(whole(d), required);
    return { state: { required, punch: g("Punching"), bend: g("Bending"), paint: g("Painting"), delivered }, parts: null };
  }
  const parts = partsOf(kind).map((part) => {
    const item = MB_PART_ITEM[part];
    const n = partPerBox(part);
    const need = required * n;
    const g = (d: string, own: string = d) => cap(whole(d) * n + sum(item, own), need);
    const rest = { bend: g("Bending"), paint: g("Painting"), delivered };
    const state: LvState = isPressPart(part)
      ? { required: need, punched: g("Punching"), punch: g("Punching", LV_PRESS), ...rest }
      : { required: need, punch: g("Punching"), ...rest };
    return { part, item, state };
  });
  return { state: mbBoxState(required, parts, delivered), parts };
}

/** The ledger records — item and department — that make up one unit's figure
 *  at a step, as lvUnitFromSums reads them: a whole-box record counts for
 *  each of its parts, and a pressed part's press stands on the box's punch.
 *  `times` is what a record's quantity counts for on the unit: a whole-box
 *  record on a part is as many pieces as one box takes of it. */
export function lvLedgerKeys(item: string, step: LvStep): [item: string, dept: string, times: number][] {
  if (item === LV_ITEM) return [[LV_ITEM, step, 1]];
  const n = itemPerBox(item);
  return step === LV_PRESS ? [[LV_ITEM, "Punching", n], [item, LV_PRESS, 1]] : [[LV_ITEM, step, n], [item, step, 1]];
}

/** The box where its slowest part stands, at every stage: the fewest whole
 *  boxes any part's pieces make. */
export function mbBoxState(required: number, parts: readonly MbPartState[], delivered: number): LvState {
  const min = (f: LvStateField) => (parts.length ? Math.min(...parts.map((p) => boxesOf(p.part, p.state[f]))) : 0);
  return { required, punch: min("punch"), bend: min("bend"), paint: min("paint"), delivered };
}

/** How many more a WHOLE-BOX record can take at a stage, and how many it can
 *  take back: every part moves together — each by what one box takes of it —
 *  so the tightest part rules, a pressed part by its punch going up and its
 *  press coming down. A panel's are its own; delivery is the box's. */
export function lvUnitCaps(u: LvUnit, stage: LvChainStage): { add: number; sub: number } {
  if (!u.parts?.length || stage === "Delivered") return lvCaps(u.state, stage);
  let add = Number.POSITIVE_INFINITY;
  let sub = Number.POSITIVE_INFINITY;
  for (const p of u.parts) {
    const c = lvStageCaps(p.state, stage);
    add = Math.min(add, boxesOf(p.part, c.add));
    sub = Math.min(sub, boxesOf(p.part, c.sub));
  }
  return { add, sub };
}

/** The part a record goes on, or the whole box / panel (null). */
function partState(u: LvUnit, item: string): LvState | null {
  if (item === LV_ITEM) return null;
  return u.parts?.find((p) => p.item === item)?.state ?? null;
}

/** Why a change of `delta` at `step` on `item` cannot be made, or null
 *  when it can. A part answers for itself, in its own pieces; a whole-box
 *  record for the part it would break first — which it moves by what one
 *  box takes of it. The press is a part's own step: recorded on a part
 *  that is pressed, never on the whole box. */
export function lvUnitChainError(u: LvUnit, item: string, step: LvStep, delta: number, label: string, kind: MbKind | null = null): string | null {
  if (delta === 0) return null;
  if (item !== LV_ITEM) {
    const s = partState(u, item);
    if (!s) return `${label} is not made of ${lvItemLabel(item)} — record the whole ${wholeWord(kind)}${kind ? " or one of its own parts" : ""}.`;
    if (step === "Delivered") return `A ${wholeWord(kind)} is delivered whole — record the delivery on the ${wholeWord(kind)}, not on a part.`;
    if (step === LV_PRESS && s.punched === undefined) return pressRefusal(`${label} ${lvItemLabel(item, kind)}`);
    return lvChainError(s, step, delta, `${label} ${lvItemLabel(item, kind)}`);
  }
  if (step === LV_PRESS) return pressRefusal(label);
  if (!u.parts?.length || step === "Delivered") return lvChainError(u.state, step, delta, label);
  for (const p of u.parts) {
    const n = partPerBox(p.part);
    const e = lvStageChainError(p.state, step, delta * n, `${label} ${mbPartName(p.part, kind)}`);
    // the sentence counts the part's pieces, and the record was typed in boxes — say so
    if (e) return n > 1 ? `${e} A ${wholeWord(kind)} takes ${n} of them — these figures are its pieces.` : e;
  }
  return null;
}

/** Why a press record cannot go where it was aimed. */
export function pressRefusal(label: string): string {
  return `Chain check: ${label} is not pressed — the press is recorded on ${PRESS_PARTS_WORDS}, each on its own.`;
}
/** The same, for a record aimed at `item` of an order: the order itself for
 *  a panel or a whole box, the order's part otherwise. */
export function pressRefusalOn(order: string, item: string): string {
  return pressRefusal(item === LV_ITEM ? order : `${order} ${lvItemLabel(item)}`);
}

/** The first link a whole state breaks — each part's chain, then the box's
 *  delivery against its fewest painted. What an edit or a delete of a log
 *  row is judged on. `delivery: false` leaves the delivery out (lvChainViolation). */
export function lvUnitViolation(u: LvUnit, label: string, kind: MbKind | null = null, opts: { delivery?: boolean } = {}): string | null {
  if (!u.parts?.length) return lvChainViolation(u.state, label, opts);
  for (const p of u.parts) {
    const e = lvChainViolation({ ...p.state, delivered: 0 }, `${label} ${mbPartName(p.part, kind)}`);
    if (e) return e;
  }
  const paint = Math.min(...u.parts.map((p) => boxesOf(p.part, p.state.paint)));
  if (opts.delivery !== false && u.state.delivered > paint) {
    return `Chain check: ${label} would have ${u.state.delivered} delivered but only ${paint} ${paint === 1 ? wholeWord(kind) : wholeWord(kind) === "box" ? "boxes" : "panels"} ${paint === 1 ? "has" : "have"} every part ${LV_STAGE_DONE.Painting} — delivered must stay ≤ painted.`;
  }
  return null;
}

/** A step's total on one row of the tracker: a part's, or the box's — the
 *  figure its cell shows (a pressed part's Punch the punched, its Press the
 *  pressed). */
export function lvUnitStage(u: LvUnit, item: string, step: LvStep): number {
  const s = item === LV_ITEM ? u.state : partState(u, item);
  return s ? lvStepOf(s, step) : 0;
}

/** What is ordered of one row of the tracker: a part's pieces, or the
 *  order's boxes (or panels). */
export function lvUnitRequired(u: LvUnit, item: string): number {
  return (item === LV_ITEM ? u.state : partState(u, item) ?? u.state).required;
}

/** A ledger quantity as boxes or panels: a part is its share of the whole —
 *  a box's worth of a meter box part an eighth, of a USS skid or case a
 *  half; a hinge cover a third of that eighth, a door glass holder half of
 *  it — so a day's parts make whole boxes and panels on the output figures
 *  and the hours. */
export function lvUnitQty(item: string, qty: number): number {
  const part = mbPartOfItem(item);
  if (!part) return qty;
  return qty / partPerBox(part) / ((USS_PARTS as readonly string[]).includes(part) ? USS_PARTS.length : MB_PARTS.length);
}

/** The boxes a part's record closes: how far the fewest boxes painted of any
 *  part rose with it (0 when another part is still behind, or the pieces
 *  added do not make one more box). `parts` are the order's, as they stood
 *  before the record; `qty` the part's pieces. */
export function mbBoxesClosed(parts: readonly MbPartState[], item: string, qty: number): number {
  if (!parts.some((p) => p.item === item)) return 0;
  const boxes = (add: number) => Math.min(...parts.map((p) => boxesOf(p.part, p.state.paint + (p.item === item ? add : 0))));
  return Math.max(0, boxes(qty) - boxes(0));
}

/** The Close-out log rows to lower once a part's painting was taken back and the
 *  log has more boxes closed than are still painted in full: `rows` are the
 *  order's live rows born of its paintings, newest first — `open` while
 *  nobody has worked the row — and `excess` the boxes the log has too many.
 *  The newest open rows give them up (a row brought to 0 leaves the log);
 *  `stuck` is what only worked rows hold, which nobody's correction takes. */
export function boxRowsToLower(rows: readonly { id: number; qty: number; open: boolean }[], excess: number): { lower: { id: number; qty: number }[]; stuck: number } {
  const lower: { id: number; qty: number }[] = [];
  let left = excess;
  for (const r of rows) {
    if (left <= 0) break;
    if (!r.open || !(r.qty > 0)) continue;
    const take = Math.min(r.qty, left);
    lower.push({ id: r.id, qty: r.qty - take });
    left -= take;
  }
  return { lower, stuck: Math.max(0, left) };
}

/** The members of a merged BOM row as the group spread needs them: each
 *  MO's room at `stage` for a whole-box (or panel) record, in the order
 *  shown — none on an order on hold, which takes no part until released. */
export function lvUnitGroupMembers(rows: readonly { mo: string; state: LvState; parts?: readonly MbPartState[] | null; hold?: { onHold: boolean } }[], stage: LvChainStage): GroupMember[] {
  return rows.map((r) => {
    if (r.hold?.onHold) return { mo: r.mo, ...HELD_ROOM };
    const c = lvUnitCaps(r, stage);
    return { mo: r.mo, capAdd: c.add, capSub: c.sub };
  });
}

/** An order's boxes (or panels) at one stage from its sums per item code:
 *  the whole rows, plus the fewest boxes any of its parts' own pieces make
 *  — 0 while a part has none, and on a panel made in one piece. The order's
 *  parts are the set its rows carry: a meter box's or a USS panel's. */
export function lvBoxTotalFromItems(byItem: ReadonlyMap<string, number> | Record<string, number>): number {
  const has = (k: string) => (byItem instanceof Map ? byItem.has(k) : k in byItem);
  const get = (k: string) => (byItem instanceof Map ? byItem.get(k) : (byItem as Record<string, number>)[k]) ?? 0;
  const set = [MB_PARTS, USS_PARTS].find((ps) => ps.some((p) => has(MB_PART_ITEM[p])));
  return get(LV_ITEM) + (set ? Math.min(...set.map((p) => boxesOf(p, get(MB_PART_ITEM[p])))) : 0);
}
