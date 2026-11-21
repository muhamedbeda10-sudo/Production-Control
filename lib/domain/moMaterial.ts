// MATERIAL per order (the 🧱 on the monthly Plan Tracker): an order's BOM for
// one component as the planner entered it (the sheets and bars one unit takes) and
// the material it takes now. The rules here are pure — the reads and writes
// are lib/server/moMaterial.ts:
//
//   • The BOM is the one kept for the order: one unit's quantity per code.
//   • What the order must make is its MONTHLY PLAN quantity of the
//     component: the order's quantity, less what is outsourced; nothing
//     when the component is N/A on it.
//   • The material it takes is a figure per unit per code, set for one order
//     or for every order of a BOM, and changed at will. A closed quantity
//     keeps, apart, the material it was closed with.

import { ITEMS, applicableItems, itemPartCode, ospOf, type Item, type ItemRuleFields } from "./constants";
import { round3 } from "./material";


/** The part each component is made as (its product code starts with it:
 *  FB-022-12008E14M14), the mono box's FB-052 included. */
export const MO_MATERIAL_PART: Partial<Record<Item, string>> = Object.fromEntries(
  ITEMS.flatMap((it) => {
    const part = itemPartCode(it);
    return part ? [[it, part]] : [];
  }),
);

/** The components the popup keeps a BOM for. */
export const MO_MATERIAL_ITEMS: readonly Item[] = ITEMS.filter((it) => !!MO_MATERIAL_PART[it]);

export const hasMaterialPart = (item: string): item is Item => (MO_MATERIAL_ITEMS as readonly string[]).includes(item);

/** The sheets and bars — the components the floor records what it used of —
 *  by their code's prefix (the families the parts' BOMs carry); a code the
 *  Material tab carries (`known`) counts too. */
export const MATERIAL_CODE_PREFIXES = ["C-SHR-", "C-SAB-", "C-SFB-", "C-UPN-", "C-UJS-", "C-UCH-", "C-ALS-", "T-SSS-", "C-SGI-", "C-GIS-", "C-IS-", "C-SPR-"] as const;

export const normCode = (code: string) => code.trim().toUpperCase();

export function isMaterialCode(code: string, known: ReadonlySet<string> = new Set()): boolean {
  const c = normCode(code);
  return !!c && (MATERIAL_CODE_PREFIXES.some((p) => c.startsWith(p)) || known.has(c));
}

/** A code typed for a material not on the BOM: the material's product code. */
export function extraCodeError(code: string): string | null {
  const c = normCode(code);
  if (!c) return "Type the material's code.";
  if (c.length > 40 || !/^[A-Z0-9][A-Z0-9._\-/xX]*$/.test(c)) return `${code} is not a material code (letters, digits, - . / only).`;
  return null;
}

export interface BomLine { code: string; name: string; uom: string; perUnit: number }

export const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

export interface PlanOrderQty extends ItemRuleFields {
  planQty: number;
  ospCF?: number | null;
  ospTC?: number | null;
  ospTN?: number | null;
  ospCB?: number | null;
}

/** What the order must make of the component on the monthly plan: its
 *  quantity less the outsourced pieces — none when it does not need it. */
export function plannedUnits(o: PlanOrderQty, item: Item): number {
  if (!applicableItems(o).includes(item)) return 0;
  return Math.max(0, (o.planQty || 0) - ospOf(o, item));
}

export type ActualMode = "unit" | "total";

export interface EntryLineIn { code: string; value: number | null }

export const fmtQty = (n: number) => String(round3(n));

/** What is wrong with figures per unit before they are saved, or null:
 *  each code once, a number 0 or more, or null to clear it. */
export function specError(lines: readonly EntryLineIn[]): string | null {
  if (lines.length === 0) return "Change at least one material's figure.";
  if (lines.length > 100) return "Too many materials at once.";
  if (lines.some((l) => !normCode(l.code))) return "A material has no code.";
  if (lines.some((l) => l.value !== null && (!Number.isFinite(l.value) || l.value < 0 || l.value > 100_000))) return "A material's quantity per unit is a number, 0 or more.";
  if (new Set(lines.map((l) => normCode(l.code))).size !== lines.length) return "A material is entered twice.";
  return null;
}

/** One component's lines as the 🧱 reads them with figures per order: the
 *  BOM's, then the codes set before that are not on it, then any added now —
 *  each with every order's figure per unit (null: not set) and the one they
 *  share (sharedFigure). */
export function specLinesOf(
  v: { bomLines: readonly BomLine[]; orders: readonly { spec: readonly { code: string; name: string; perUnit: number }[] }[] },
  extras: readonly { code: string; name: string }[] = [],
) {
  const setBefore = v.orders.flatMap((o) => o.spec.map((x) => ({ code: x.code, name: x.name })));
  const lines = [
    ...v.bomLines.map((l) => ({ code: l.code, name: l.name, uom: l.uom, perUnit: l.perUnit, onBom: true })),
    ...[...setBefore, ...extras].filter((x, i, all) => !v.bomLines.some((l) => l.code === x.code) && all.findIndex((y) => y.code === x.code) === i).map((x) => ({ code: x.code, name: x.name, uom: "", perUnit: 0, onBom: false })),
  ];
  return lines.map((l) => {
    const values = v.orders.map((o) => o.spec.find((x) => x.code === l.code)?.perUnit ?? null);
    const shared = sharedFigure(values);
    return { ...l, values, value: shared.value, mixed: shared.mixed, set: values.some((x) => x !== null) };
  });
}

/** The figure several orders share for a code: the one they all have, or
 *  null when they differ or none has it ("mixed" or blank on screen). */
export function sharedFigure(values: readonly (number | null)[]): { value: number | null; mixed: boolean } {
  const set = [...new Set(values.map((v) => (v === null ? "—" : String(v))))];
  if (set.length === 1) return { value: values[0] ?? null, mixed: false };
  return { value: null, mixed: true };
}

/** The actual against the BOM for the same units, as a share: +0.12 is 12% over. */
export function versusBom(actual: number, bomPerUnit: number, units: number): number | null {
  const bom = bomPerUnit * units;
  return bom > 0 ? (actual - bom) / bom : null;
}

// ---- the 🧱's colours: the material set for the order ----

export type EntryMaterialState = "missing" | "partial" | "ok";
export const ENTRY_MATERIAL_STATES: readonly EntryMaterialState[] = ["missing", "partial", "ok"];

/** Red: nothing set for the order's component. Yellow: set, but a code of its
 *  BOM is left blank — neither a figure nor 0. Green: every code of the BOM
 *  has a figure (a part with no BOM is green once anything is set). */
export function entryMaterialState(entered: ReadonlySet<string>, bomCodes: readonly string[]): EntryMaterialState {
  if (entered.size === 0) return "missing";
  return blankBomCodes(entered, bomCodes).length > 0 ? "partial" : "ok";
}

/** One order's figures against its BOM, as the 🧱 shows them: the colour
 *  (entryMaterialState), the BOM codes with no figure yet (what a fix fills
 *  in — from the BOM's own per unit, the start the 🧱 offers), and each
 *  figure set beside the BOM's (+0.12 = 12% over; null when the BOM has no
 *  figure for it, a code not on the BOM). The assistant reads it to say what
 *  is missing or off, and fills the blanks from it. */
export function orderMaterialCheck(
  bomLines: readonly { code: string; name: string; perUnit: number }[],
  spec: readonly { code: string; perUnit: number }[],
): { state: EntryMaterialState; missing: { code: string; name: string; bomPerUnit: number }[]; set: { code: string; perUnit: number; bomPerUnit: number | null; onBom: boolean; vsBom: number | null }[] } {
  const entered = new Set(spec.map((x) => normCode(x.code)));
  const bom = new Map(bomLines.map((l) => [normCode(l.code), l]));
  return {
    state: entryMaterialState(entered, [...bom.keys()]),
    missing: [...bom.entries()].filter(([c]) => !entered.has(c)).map(([code, l]) => ({ code, name: l.name, bomPerUnit: l.perUnit })),
    set: spec.map((x) => {
      const b = bom.get(normCode(x.code));
      return { code: normCode(x.code), perUnit: x.perUnit, bomPerUnit: b ? b.perUnit : null, onBom: !!b, vsBom: b ? versusBom(x.perUnit, b.perUnit, 1) : null };
    }),
  };
}

/** The BOM's codes with no figure set (not even 0) — what turns the 🧱 yellow. */
function blankBomCodes(entered: ReadonlySet<string>, bomCodes: readonly string[]): string[] {
  return [...new Set(bomCodes.map(normCode))].filter((c) => !entered.has(c));
}

/** One mark for several components or orders (the Plan Tracker's 🧱): green
 *  when every one has all its BOM materials entered, red when none has
 *  anything entered, yellow in between — null with nothing to read. */
export function combineMaterialStates(states: readonly EntryMaterialState[]): EntryMaterialState | null {
  if (states.length === 0) return null;
  if (states.every((s) => s === "ok")) return "ok";
  if (states.every((s) => s === "missing")) return "missing";
  return "partial";
}

/** The row's tint with its coloured left edge, the legend's swatch and number colour, a label and the words behind it. */
export const ENTRY_MATERIAL_FLAG: Record<EntryMaterialState, { cls: string; swatch: string; ink: string; label: string; text: string }> = {
  ok: {
    cls: "bg-ok-bg/70 shadow-[inset_4px_0_0_var(--ok-fg)]", swatch: "bg-ok-bg border-ok-fg", ink: "text-ok-fg",
    label: "material set", text: "Every material of the BOM has a figure per unit set for this order",
  },
  missing: {
    cls: "bg-bad-bg/70 shadow-[inset_4px_0_0_var(--bad-fg)]", swatch: "bg-bad-bg border-bad-fg", ink: "text-bad-fg",
    label: "no material", text: "No material is set for this order and component on its 🧱",
  },
  partial: {
    cls: "bg-warn-bg/70 shadow-[inset_4px_0_0_var(--warn-fg)]", swatch: "bg-warn-bg border-warn-fg", ink: "text-warn-fg",
    label: "a material blank", text: "Material is set for this order, but a material of the BOM is left blank — neither a figure nor 0",
  },
};

// ---- the Material tab: every entry, and the material they add up to ----

/** One code's total over the entries the Material tab shows: what was used,
 *  what the BOM asked for the same units (the lines entered with a BOM
 *  figure), and the variance against it. A removed entry counts nothing. */
export interface MaterialCodeTotal {
  code: string;
  name: string;
  entries: number;
  actual: number;
  /** The BOM's quantity for the units of the lines that had one; 0 when none did. */
  bom: number;
  /** What was used on those same lines — the variance's own side. */
  actualVsBom: number;
  /** (used − BOM) ÷ BOM on the lines with a BOM figure; null when none had one. */
  variance: number | null;
  /** Lines entered with no BOM figure (a material added off the BOM, or no BOM). */
  offBom: number;
}

export function materialTotals(entries: readonly { units: number; voided: boolean; lines: readonly { code: string; name: string; bomPerUnit: number; actual: number }[] }[]): MaterialCodeTotal[] {
  const by = new Map<string, MaterialCodeTotal & { seen: Set<number> }>();
  entries.forEach((e, i) => {
    if (e.voided) return;
    for (const l of e.lines) {
      const code = normCode(l.code);
      const t = by.get(code) ?? { code, name: l.name, entries: 0, actual: 0, bom: 0, actualVsBom: 0, variance: null, offBom: 0, seen: new Set<number>() };
      if (!t.name && l.name) t.name = l.name;
      if (!t.seen.has(i)) { t.seen.add(i); t.entries += 1; }
      t.actual += l.actual;
      if (l.bomPerUnit > 0) { t.bom += l.bomPerUnit * e.units; t.actualVsBom += l.actual; } else t.offBom += 1;
      by.set(code, t);
    }
  });
  return [...by.values()]
    .map((t) => ({ code: t.code, name: t.name, entries: t.entries, offBom: t.offBom, actual: round4(t.actual), bom: round4(t.bom), actualVsBom: round4(t.actualVsBom), variance: t.bom > 0 ? (t.actualVsBom - t.bom) / t.bom : null }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

// ---- an order's trace: its parts' material, one row a code ----

/** One material of one part, as the order's trace reads it. */
export interface PartMaterialRow {
  item: string;
  product: string;
  code: string;
  name: string;
  /** What the BOM gives one unit; null for a material off the BOM. */
  bomPerUnit: number | null;
  /** The figure per unit set now — the one every order shares, else null. */
  perUnit: number | null;
  /** The orders are set at different figures (or only some are set). */
  mixed: boolean;
  /** The units closed with this material, and what they took in all. */
  closedUnits: number;
  used: number;
  /** What was used against the BOM for the same units; null with no BOM figure or nothing closed. */
  variance: number | null;
}

export interface PartMaterialIn {
  item: string;
  product: string;
  bom: { lines: readonly { code: string; name: string; perUnit: number }[] } | null;
  orders: readonly {
    spec: readonly { code: string; name: string; perUnit: number; bomPerUnit: number }[];
    closings: readonly { units: number; voided: boolean; lines: readonly { code: string; name: string; actual: number; bomPerUnit: number }[] }[];
  }[];
}

/** A part's materials: the BOM's codes in the BOM's order, then the ones set
 *  or closed off the BOM — each with the figure set now and what the closed
 *  units took. A part with no BOM, nothing set and nothing closed gives
 *  no row. */
export function partMaterialRows(it: PartMaterialIn): PartMaterialRow[] {
  const rows = new Map<string, PartMaterialRow>();
  const row = (codeIn: string, name: string): PartMaterialRow => {
    const code = normCode(codeIn);
    let r = rows.get(code);
    if (!r) { r = { item: it.item, product: it.product, code, name, bomPerUnit: null, perUnit: null, mixed: false, closedUnits: 0, used: 0, variance: null }; rows.set(code, r); }
    if (!r.name && name) r.name = name;
    return r;
  };
  for (const l of it.bom?.lines ?? []) row(l.code, l.name).bomPerUnit = l.perUnit;
  const bomFor = new Map<string, number>();
  for (const o of it.orders) {
    for (const s of o.spec) {
      const r = row(s.code, s.name);
      if (r.bomPerUnit === null && s.bomPerUnit > 0) r.bomPerUnit = s.bomPerUnit;
    }
    for (const e of o.closings) {
      if (e.voided) continue;
      for (const l of e.lines) {
        const r = row(l.code, l.name);
        r.closedUnits = round3(r.closedUnits + e.units);
        r.used += l.actual;
        if (l.bomPerUnit > 0) bomFor.set(r.code, (bomFor.get(r.code) ?? 0) + l.bomPerUnit * e.units);
      }
    }
  }
  for (const r of rows.values()) {
    const shared = sharedFigure(it.orders.map((o) => o.spec.find((s) => normCode(s.code) === r.code)?.perUnit ?? null));
    r.perUnit = shared.value;
    r.mixed = shared.mixed;
    r.used = round4(r.used);
    // against the BOM the units were closed with, else the BOM now
    const bom = bomFor.get(r.code) ?? (r.bomPerUnit ?? 0) * r.closedUnits;
    r.variance = r.closedUnits > 0 && bom > 0 ? (r.used - bom) / bom : null;
  }
  // Map order is the BOM's, then first met; the ones off the BOM go last by code
  const all = [...rows.values()];
  return [...all.filter((r) => r.bomPerUnit !== null), ...all.filter((r) => r.bomPerUnit === null).sort((a, b) => a.code.localeCompare(b.code))];
}

// ---- the material a row's quantity takes, ready to copy into the ERP ----

/** One material, for the rows' quantity: the sum over the rows of their
 *  order's actual figure per unit × the row's units. `qty` is null when a
 *  row's order has no actual set for the code — nothing to copy, the BOM's
 *  figure (`bomQty`) only says what it would be. A figure set to 0 is 0. */
export interface RowMaterialLine {
  code: string;
  name: string;
  uom: string;
  qty: number | null;
  /** The rows' units × the BOM's per unit — for reference, never copied. */
  bomQty: number;
  /** How many of the rows have no actual set for the code (0: all set). */
  unset: number;
}

/**
 * What a closing's rows take, material by material: each row's units × the
 * actual its order's part takes per unit now (the 🧱's figures). A code with
 * no actual on a row's order is shown as not set — never filled in from the
 * BOM — and a code set to 0 takes 0. Rows whose order or part is not in the
 * view are reported in `missing` rather than guessed.
 */
export function rowMaterialTotals(
  rows: readonly { mo: string; item: string; qty: number }[],
  items: readonly {
    item: string;
    bom: { lines: readonly BomLine[] } | null;
    orders: readonly { mo: string; spec: readonly { code: string; name: string; perUnit: number }[] }[];
  }[],
): { lines: RowMaterialLine[]; missing: string[] } {
  const out = new Map<string, RowMaterialLine & { sum: number }>();
  const missing: string[] = [];
  for (const r of rows) {
    const part = items.find((it) => it.item === r.item);
    const order = part?.orders.find((o) => normCode(o.mo) === normCode(r.mo));
    if (!part || !order) { missing.push(r.mo); continue; }
    const bomLines = part.bom?.lines ?? [];
    const codes = [...bomLines.map((l) => l.code), ...order.spec.map((x) => x.code)]
      .filter((c, i, all) => all.findIndex((y) => normCode(y) === normCode(c)) === i);
    for (const code of codes) {
      const k = normCode(code);
      const bom = bomLines.find((l) => normCode(l.code) === k);
      const set = order.spec.find((x) => normCode(x.code) === k);
      const line = out.get(k) ?? { code: bom?.code ?? set!.code, name: bom?.name || set?.name || "", uom: bom?.uom ?? "", qty: null, bomQty: 0, unset: 0, sum: 0 };
      if (set) line.sum = round3(line.sum + set.perUnit * r.qty);
      else line.unset += 1;
      line.bomQty = round3(line.bomQty + (bom?.perUnit ?? 0) * r.qty);
      if (!line.uom && bom?.uom) line.uom = bom.uom;
      out.set(k, line);
    }
  }
  const lines = [...out.values()].map(({ sum, ...l }) => ({ ...l, qty: l.unset > 0 ? null : sum }));
  return { lines, missing: [...new Set(missing)] };
}
