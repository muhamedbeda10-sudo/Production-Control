import { ITEMS, type Item } from "@/lib/domain/constants";
import { ITEM_PART } from "@/lib/domain/constants";
import { sheetKg } from "@/lib/domain/fabAnalytics";
import { actualPerUnit, sheetsForJob } from "@/lib/domain/material";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { formatNumber } from "@/lib/domain/format";

// 📊 The MATERIAL dashboard — what the material sheet says about steel, in
// sheets and tonnes, and how much of it the data covers.
//
// It reads the NESTING, Now — the plan and the current sheet: per MO and part,
// the sheets the BOM calls for, the sheets the nesting really took, one
// sheet's weight and the nesting's average utilization. It is read whole — an
// MO nested last month is just as nested today — and no period touches it.
// The machines' sheets are on the Floor, the store's balance on Inventory.
//
// Nothing unknown is ever made a zero: a sheet with no weight leaves its
// kilograms unknown (counted apart), a line with no utilization leaves its
// scrap unknown. Every total says what it covers.
//
// Everything here is pure; the caller brings the rows.

// ---------------------------------------------------------------- inputs

/** One line of the material sheet, as stored. */
export interface SheetLine {
  /** The plan month the line was filed under; "" = the living sheet. */
  month: string;
  mo: string;
  soi: string;
  bom: string;
  partCode: string;
  partName: string;
  material: string;
  thicknessMm: number;
  sheetSize: string;
  units: number;
  /** BOM Qty for one Unit. */
  sheetsPerUnit: number;
  /** Pieces in Actual Nesting for one Unit — null until nested. */
  actualPerUnit: number | null;
  /** Pieces in Actual Nesting for the Job — null until nested. */
  sheetsUsed: number | null;
  /** One sheet's weight as the sheet writes it; null when blank. */
  weightKg: number | null;
  /** Average Utilization as the sheet writes it: 0.86 or 86. */
  utilization: number | null;
}

// ---------------------------------------------------------------- the request

export const MATERIAL_BREAKDOWNS = ["thickness", "material", "size"] as const;
export type MaterialBreakdownBy = (typeof MATERIAL_BREAKDOWNS)[number];
export const MATERIAL_BREAKDOWN_LABEL: Record<MaterialBreakdownBy, string> = { thickness: "Thickness", material: "Material", size: "Sheet size" };

/** The groups the page narrows to. Empty = any. */
export interface MaterialFilters {
  material: string;
  thicknessMm: number | null;
  sheetSize: string;
  /** A part code or a part name. */
  part: string;
  mo: string;
  soi: string;
}
export const EMPTY_MATERIAL_DASH_FILTERS: MaterialFilters = { material: "", thicknessMm: null, sheetSize: "", part: "", mo: "", soi: "" };

/** The URL keys of the filters — read and written through this one map. */
export const MATERIAL_FILTER_PARAM = { material: "material", thicknessMm: "thickness", sheetSize: "size", part: "part", mo: "mo", soi: "soi" } as const satisfies Record<keyof MaterialFilters, string>;

export interface MaterialRequest {
  by: MaterialBreakdownBy;
  filters: MaterialFilters;
}

const one = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? "") : typeof v === "string" ? v : "").trim().slice(0, 120);

/** What a request is made of, typed — the page's address and the
 *  assistant's tools both come down to this. */
export interface MaterialScope {
  by?: string;
  filters?: Partial<Record<keyof MaterialFilters, string | number | null | undefined>>;
}

/** The request a scope asks for. Anything unreadable falls back to the
 *  default, never an error: by thickness, no filter. */
export function materialRequestOf(s: MaterialScope): MaterialRequest {
  const by = (MATERIAL_BREAKDOWNS as readonly string[]).includes(s.by ?? "") ? (s.by as MaterialBreakdownBy) : "thickness";
  const text = (v: unknown) => one(v === null || v === undefined ? "" : String(v));
  const f = s.filters ?? {};
  const thick = Number(f.thicknessMm);
  return {
    by,
    filters: {
      material: text(f.material),
      thicknessMm: text(f.thicknessMm) && Number.isFinite(thick) && thick > 0 ? thick : null,
      sheetSize: text(f.sheetSize),
      part: text(f.part),
      mo: text(f.mo),
      soi: text(f.soi),
    },
  };
}

/** The page's request off its address: ?by= and the group filters under
 *  MATERIAL_FILTER_PARAM. An older link's ?view= ?from= ?to= ?all= ?days=
 *  are read past — the page has no period any more. */
export function materialRequest(sp: Record<string, unknown>): MaterialRequest {
  return materialRequestOf({
    by: one(sp.by),
    filters: Object.fromEntries((Object.keys(MATERIAL_FILTER_PARAM) as (keyof MaterialFilters)[]).map((k) => [k, one(sp[MATERIAL_FILTER_PARAM[k]])])),
  });
}

/** The request's own query string (no line): what a link that keeps the
 *  page's choices carries. */
export function materialQuery(r: MaterialRequest, over: Partial<{ by: MaterialBreakdownBy; filters: Partial<MaterialFilters> }>): string {
  const q = new URLSearchParams();
  const by = over.by ?? r.by;
  const f = { ...r.filters, ...over.filters };
  if (by !== "thickness") q.set("by", by);
  for (const k of Object.keys(MATERIAL_FILTER_PARAM) as (keyof MaterialFilters)[]) {
    const v = f[k];
    if (v !== null && v !== "") q.set(MATERIAL_FILTER_PARAM[k], String(v));
  }
  return q.toString();
}

export function hasMaterialFilters(f: MaterialFilters): boolean {
  return !!(f.material || f.thicknessMm !== null || f.sheetSize || f.part || f.mo || f.soi);
}

// ---------------------------------------------------------------- one line's figures

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const up = (s: string) => s.trim().toUpperCase();
/** An MO as lines are grouped on it; "" never matches anything. */
const moKey = (mo: string) => up(mo);

/** Utilization as a fraction, 0–1; the sheet may write 0.86 or 86. */
export function utilizationFraction(u: number | null): number | null {
  if (u === null || !Number.isFinite(u) || u <= 0) return null;
  const f = u > 1.5 ? u / 100 : u;
  return Math.min(1, Math.max(0, f));
}

export type WeightSource = "sheet" | "computed" | "unknown";
export const WEIGHT_SOURCE_LABEL: Record<WeightSource, string> = { sheet: "Weight from the sheet", computed: "Weight from size × thickness × density", unknown: "Weight unknown" };

/** One sheet's weight: the sheet's own where it gives one, else size ×
 *  thickness × the material's density; unknown (null) when neither reads. */
export function sheetWeight(l: Pick<SheetLine, "weightKg" | "sheetSize" | "thicknessMm" | "material">): { kg: number | null; source: WeightSource } {
  if (l.weightKg !== null && Number.isFinite(l.weightKg) && l.weightKg > 0) return { kg: l.weightKg, source: "sheet" };
  const kg = sheetKg(l.sheetSize, l.thicknessMm, l.material);
  return kg !== null && kg > 0 ? { kg, source: "computed" } : { kg: null, source: "unknown" };
}

export type RateSource = "actual" | "bom";
export const RATE_SOURCE_LABEL: Record<RateSource, string> = { actual: "Actual nesting rate", bom: "Estimated from BOM" };

/** Sheets one unit takes: the nesting's (the material tab's own rule), else
 *  the BOM's — said so, as an estimate. */
export function unitRate(l: Pick<SheetLine, "actualPerUnit" | "sheetsUsed" | "units" | "sheetsPerUnit">): { perUnit: number; source: RateSource } {
  const a = actualPerUnit(l.actualPerUnit, l.sheetsUsed, l.units);
  return a !== null ? { perUnit: a, source: "actual" } : { perUnit: l.sheetsPerUnit, source: "bom" };
}

/** Sheets the nesting took for the job — the sheet's job figure, else its
 *  per-unit figure × the units; null until nested. */
function nestedSheets(l: Pick<SheetLine, "sheetsUsed" | "actualPerUnit" | "units">): number | null {
  if (l.sheetsUsed !== null) return l.sheetsUsed;
  if (l.actualPerUnit !== null) return l.actualPerUnit * l.units;
  return null;
}

// ---------------------------------------------------------------- versions

export interface VersionInfo {
  /** Lines read from the living sheet ("" month). */
  livingLines: number;
  /** Lines read from an older month's sheet — MOs the living sheet does not carry. */
  archivedLines: number;
  /** The older months those lines come from, newest first. */
  archivedMonths: string[];
  /** Lines left out because a newer copy of the same MO (or BOM × part) was read. */
  skippedLines: number;
}

const versionKey = (l: SheetLine) => (l.mo.trim() ? `MO|${moKey(l.mo)}` : `BOM|${up(l.bom)}|${up(l.partCode) || up(l.partName)}`);
const monthRank = (m: string) => (m === "" ? Number.MAX_SAFE_INTEGER : monthLabelSortKey(m));

/**
 * One copy of each MO. The import writes the living sheet (month ""); older
 * sheets were filed under a plan month and may carry the same MO again — the
 * same job, not more steel. So each MO (a blank-MO line: its BOM × part) is
 * read from ONE sheet: the living one when it has it, else the newest month
 * that does. MOs only an older month carries stay in — their months are not
 * dropped — and nothing is counted twice.
 */
export function pickSheetVersions(lines: readonly SheetLine[]): { lines: SheetLine[]; versions: VersionInfo } {
  const best = new Map<string, string>();
  for (const l of lines) {
    const k = versionKey(l);
    const cur = best.get(k);
    if (cur === undefined || monthRank(l.month) > monthRank(cur) || (monthRank(l.month) === monthRank(cur) && l.month > cur)) best.set(k, l.month);
  }
  const kept: SheetLine[] = [];
  const months = new Set<string>();
  let skipped = 0;
  for (const l of lines) {
    if (best.get(versionKey(l)) !== l.month) { skipped += 1; continue; }
    kept.push(l);
    if (l.month) months.add(l.month);
  }
  return {
    lines: kept,
    versions: {
      livingLines: kept.filter((l) => l.month === "").length,
      archivedLines: kept.filter((l) => l.month !== "").length,
      archivedMonths: [...months].sort((a, b) => monthRank(b) - monthRank(a) || b.localeCompare(a)),
      skippedLines: skipped,
    },
  };
}

// ---------------------------------------------------------------- filters

const sameText = (a: string, b: string) => up(a) === up(b);

function lineMatches(l: SheetLine, f: MaterialFilters): boolean {
  if (f.material && !sameText(l.material, f.material)) return false;
  if (f.thicknessMm !== null && Math.abs(l.thicknessMm - f.thicknessMm) > 1e-6) return false;
  if (f.sheetSize && !sameText(l.sheetSize, f.sheetSize)) return false;
  if (f.part && !sameText(l.partCode, f.part) && !sameText(l.partName, f.part)) return false;
  if (f.mo && (!l.mo.trim() || moKey(l.mo) !== moKey(f.mo))) return false;
  if (f.soi && !sameText(l.soi, f.soi)) return false;
  return true;
}

export interface FilterOptions {
  materials: string[];
  thicknesses: number[];
  sizes: string[];
  parts: { value: string; label: string }[];
  sois: string[];
}

function filterOptions(lines: readonly SheetLine[]): FilterOptions {
  const uniq = (xs: string[]) => [...new Map(xs.filter(Boolean).map((x) => [up(x), x.trim()])).values()].sort((a, b) => a.localeCompare(b));
  const parts = new Map<string, { value: string; label: string }>();
  for (const l of lines) {
    const value = l.partCode.trim() || l.partName.trim();
    if (!value || parts.has(up(value))) continue;
    parts.set(up(value), { value, label: l.partCode.trim() && l.partName.trim() ? `${l.partName.trim()} · ${l.partCode.trim()}` : value });
  }
  return {
    materials: uniq(lines.map((l) => l.material)),
    thicknesses: [...new Set(lines.map((l) => l.thicknessMm).filter((t) => t > 0))].sort((a, b) => a - b),
    sizes: uniq(lines.map((l) => l.sheetSize)),
    parts: [...parts.values()].sort((a, b) => a.label.localeCompare(b.label)),
    sois: uniq(lines.map((l) => l.soi)),
  };
}

// ---------------------------------------------------------------- outputs

/** Weight with what it covers: kilograms over the sheets whose weight is
 *  known, and the sheets whose weight is not. */
export interface Weighed {
  sheets: number;
  kg: number;
  /** Sheets in `sheets` whose weight is unknown — not in `kg`. */
  unknownWeightSheets: number;
}

export interface NestingFigures {
  planned: Weighed & { lines: number; mos: number };
  nested: Weighed & { lines: number; mos: number };
  /** Nested − BOM on the SAME lines (those nested): >0 the nesting took more. */
  variance: { sheets: number; kg: number; bomSheets: number; bomKg: number; lines: number };
  /** Weighted by the nested kilograms of the lines whose utilization is known. */
  utilization: number | null;
  /** Nested kg with a known utilization / nested kg with a known weight. */
  utilizationKg: number;
  /** Scrap and net product, on the nested kg whose utilization is known only. */
  scrapKg: number;
  netKg: number;
  /** Nested kg whose utilization is unknown — its scrap is unknown, not zero. */
  unknownUtilKg: number;
}

export interface DataCoverage {
  lines: number;
  weight: Record<WeightSource, number>;
  /** Lines nested, and of them with a utilization. */
  nestedLines: number;
  utilizationLines: number;
  /** Lines whose rate is the nesting's, the rest the BOM's. */
  actualRateLines: number;
}

export interface Breakdown {
  key: string;
  /** The thickness, for sorting; null for the other dimensions. */
  thicknessMm: number | null;
  /** What a click on the group narrows the page to; null for a blank group. */
  filter: Partial<MaterialFilters> | null;
  bom: Weighed;
  nested: Weighed;
}

export interface PartCompare {
  part: string;
  partCode: string;
  item: Item | null;
  /** The lines compared — nested lines only, so both sides cover the same rows. */
  lines: number;
  bomSheets: number;
  actualSheets: number;
  bomKg: number;
  actualKg: number;
}

export interface Overrun {
  mo: string;
  soi: string;
  part: string;
  units: number;
  bomSheets: number;
  actualSheets: number;
  deltaSheets: number;
  /** Null where a line of the MO has no known weight. */
  deltaKg: number | null;
}

/** One line of the detail table: one MO × part × sheet spec. */
export interface DetailRow {
  key: string;
  mo: string;
  soi: string;
  bom: string;
  partCode: string;
  partName: string;
  material: string;
  thicknessMm: number;
  sheetSize: string;
  /** The sheet the line was read from: "" the living one, else its month. */
  month: string;
  units: number;
  bomSheets: number;
  actualSheets: number | null;
  deltaSheets: number | null;
  sheetKg: number | null;
  weightSource: WeightSource;
  utilization: number | null;
  rateSource: RateSource;
  ratePerUnit: number;
}

export interface DetailTotals {
  lines: number;
  mos: number;
  /** Units of the MOs (each MO once — its lines share them). */
  units: number;
  bomSheets: number;
  actualSheets: number;
  /** Nested − BOM on the nested lines only. */
  deltaSheets: number;
}

export interface MaterialAction {
  tone: "bad" | "warn" | "info";
  text: string;
  /** Where to fix or see it: "material" the sheet, or a filter on this page. */
  target: { kind: "material" } | { kind: "filter"; key: keyof MaterialFilters; value: string };
}

/** The coverage shares — read once here, by the page and the assistant alike. */
export interface CoverageSummary {
  /** Lines with a known sheet weight. */
  weightKnown: number | null;
  /** Nested tonnes with a known utilization — what the scrap estimate covers. */
  utilKnown: number | null;
  /** Any share short of whole: the figures are partial. */
  partial: boolean;
}

export interface MaterialDashboard {
  nesting: NestingFigures;
  coverage: DataCoverage;
  versions: VersionInfo;
  breakdown: Breakdown[];
  parts: PartCompare[];
  overruns: Overrun[];
  rows: DetailRow[];
  /** How many rows the view has — `rows` carries the first MAX_DETAIL_ROWS (or the caller's maxRows). */
  rowsTotal: number;
  totals: DetailTotals;
  options: FilterOptions;
  actions: MaterialAction[];
  summary: CoverageSummary;
  /** Lines on the sheet (after picking one copy per MO) before the filters. */
  sheetLines: number;
}

/** The most detail rows the browser gets; the totals cover them all. */
export const MAX_DETAIL_ROWS = 400;

// ---------------------------------------------------------------- the build

type Acc = { sheets: number; kg: number; unk: number };
const acc = (): Acc => ({ sheets: 0, kg: 0, unk: 0 });
function addTo(a: Acc, sheets: number, each: number | null) {
  a.sheets += sheets;
  if (each === null) a.unk += sheets; else a.kg += sheets * each;
}
const weighed = (a: Acc): Weighed => ({ sheets: r1(a.sheets), kg: Math.round(a.kg), unknownWeightSheets: r1(a.unk) });

const ITEM_BY_PART = new Map(ITEMS.flatMap((i) => (ITEM_PART[i].partCode ? [[ITEM_PART[i].partCode!.toUpperCase(), i] as const] : [])));

interface LineCalc {
  l: SheetLine;
  key: string;
  mo: string;
  w: { kg: number | null; source: WeightSource };
  rate: { perUnit: number; source: RateSource };
  bomS: number;
  nest: number | null;
  u: number | null;
}

function calcLine(l: SheetLine, i: number): LineCalc {
  return {
    l,
    key: `${i}`,
    mo: l.mo.trim() ? moKey(l.mo) : "",
    w: sheetWeight(l),
    rate: unitRate(l),
    bomS: sheetsForJob(l.sheetsPerUnit, l.units),
    nest: nestedSheets(l),
    u: utilizationFraction(l.utilization),
  };
}

/** The value under `k`, made and stored by `init` the first time. */
function getOr<K, V>(m: Map<K, V>, k: K, init: () => V): V {
  let v = m.get(k);
  if (v === undefined) { v = init(); m.set(k, v); }
  return v;
}

/** A share's reading: complete (≥95 %), partial (≥60 %), poor, or nothing to cover. */
export type CoverageTone = "ok" | "warn" | "bad" | "muted";
export const coverageTone = (f: number | null): CoverageTone => (f === null ? "muted" : f >= 0.95 ? "ok" : f >= 0.6 ? "warn" : "bad");

function summarize(cov: DataCoverage, n: NestingFigures): CoverageSummary {
  const weightKnown = share(cov.weight.sheet + cov.weight.computed, cov.lines);
  const utilKnown = share(n.utilizationKg, n.nested.kg);
  return {
    weightKnown, utilKnown,
    partial: [weightKnown, utilKnown].some((f) => f !== null && f < 0.999) || (n.nested.lines > 0 && utilKnown === null),
  };
}

/**
 * Build the dashboard from the line's material sheet (every month — one copy
 * of each MO is picked here).
 */
export function buildMaterialDashboard(sheet: readonly SheetLine[], req: MaterialRequest, { maxRows = MAX_DETAIL_ROWS }: { maxRows?: number } = {}): MaterialDashboard {
  const { lines: picked, versions } = pickSheetVersions(sheet);
  const options = filterOptions(picked);
  const fc = picked.map(calcLine).filter((c) => lineMatches(c.l, req.filters));
  const byMo = new Map<string, LineCalc[]>();
  for (const c of fc) if (c.mo) getOr(byMo, c.mo, () => []).push(c);

  // ---- the nesting, Now ----
  const planned = acc(), nested = acc(), vBom = acc();
  let nestedLines = 0, uNum = 0, uDen = 0, nestedKnownKg = 0;
  const plannedMos = new Set<string>(), nestedMos = new Set<string>();
  for (const c of fc) {
    addTo(planned, c.bomS, c.w.kg);
    if (c.mo) plannedMos.add(c.mo);
    if (c.nest === null) continue;
    nestedLines += 1;
    if (c.mo) nestedMos.add(c.mo);
    addTo(nested, c.nest, c.w.kg);
    addTo(vBom, c.bomS, c.w.kg); // the same lines' BOM — the variance compares like with like
    if (c.w.kg !== null) {
      const kg = c.nest * c.w.kg;
      nestedKnownKg += kg;
      if (c.u !== null) { uNum += c.u * kg; uDen += kg; }
    }
  }
  const nScrap = uDen - uNum; // Σ kg × (1 − u)
  const nesting: NestingFigures = {
    planned: { ...weighed(planned), lines: fc.length, mos: plannedMos.size },
    nested: { ...weighed(nested), lines: nestedLines, mos: nestedMos.size },
    variance: { sheets: r1(nested.sheets - vBom.sheets), kg: Math.round(nested.kg - vBom.kg), bomSheets: r1(vBom.sheets), bomKg: Math.round(vBom.kg), lines: nestedLines },
    utilization: uDen > 0 ? uNum / uDen : null,
    utilizationKg: Math.round(uDen),
    scrapKg: Math.round(nScrap),
    netKg: Math.round(uDen - nScrap),
    unknownUtilKg: Math.round(nestedKnownKg - uDen),
  };

  const weight: Record<WeightSource, number> = { sheet: 0, computed: 0, unknown: 0 };
  for (const c of fc) weight[c.w.source] += 1;
  const coverage: DataCoverage = {
    lines: fc.length,
    weight,
    nestedLines,
    utilizationLines: fc.filter((c) => c.nest !== null && c.u !== null).length,
    actualRateLines: fc.filter((c) => c.rate.source === "actual").length,
  };

  // ---- the breakdown by thickness, material or sheet size ----
  const bk = new Map<string, { thicknessMm: number | null; filter: Partial<MaterialFilters> | null; bom: Acc; nested: Acc }>();
  for (const c of fc) {
    const t = c.l.thicknessMm, m = c.l.material.trim(), z = c.l.sheetSize.trim();
    const key = req.by === "thickness" ? `${t} mm` : (req.by === "material" ? m : z) || "—";
    const b = getOr(bk, key, () => ({
      thicknessMm: req.by === "thickness" ? t : null,
      // what a click on the group filters to — a blank group is no filter
      filter: req.by === "thickness" ? (t > 0 ? { thicknessMm: t } : null) : req.by === "material" ? (m ? { material: m } : null) : z ? { sheetSize: z } : null,
      bom: acc(), nested: acc(),
    }));
    addTo(b.bom, c.bomS, c.w.kg);
    if (c.nest !== null) addTo(b.nested, c.nest, c.w.kg);
  }
  const breakdown: Breakdown[] = [...bk.entries()]
    .map(([key, b]) => ({ key, thicknessMm: b.thicknessMm, filter: b.filter, bom: weighed(b.bom), nested: weighed(b.nested) }))
    .sort((a, b) => (a.thicknessMm !== null && b.thicknessMm !== null ? a.thicknessMm - b.thicknessMm : b.bom.kg - a.bom.kg || a.key.localeCompare(b.key)));

  // ---- actual vs BOM per part, on the nested lines ----
  const pc = new Map<string, Omit<PartCompare, "bomSheets" | "actualSheets" | "bomKg" | "actualKg"> & { bomAcc: Acc; actAcc: Acc }>();
  for (const c of fc) {
    if (c.nest === null) continue;
    const code = c.l.partCode.trim();
    const p = getOr(pc, up(code) || up(c.l.partName) || "—", () => ({ part: c.l.partName.trim() || code || "—", partCode: code, item: ITEM_BY_PART.get(up(code)) ?? null, lines: 0, bomAcc: acc(), actAcc: acc() }));
    p.lines += 1;
    addTo(p.bomAcc, c.bomS, c.w.kg);
    addTo(p.actAcc, c.nest, c.w.kg);
  }
  const parts: PartCompare[] = [...pc.values()].map(({ bomAcc, actAcc, ...p }) => ({
    ...p, bomSheets: r1(bomAcc.sheets), actualSheets: r1(actAcc.sheets), bomKg: Math.round(bomAcc.kg), actualKg: Math.round(actAcc.kg),
  })).sort((a, b) => b.bomSheets - a.bomSheets);

  // ---- the MOs whose nesting took most over the BOM ----
  const ov = new Map<string, Overrun & { kgKnown: boolean }>();
  for (const c of fc) {
    if (c.nest === null || !c.mo) continue;
    const o = getOr(ov, c.mo, () => ({ mo: c.l.mo.trim(), soi: c.l.soi, part: c.l.partName || c.l.partCode, units: c.l.units, bomSheets: 0, actualSheets: 0, deltaSheets: 0, deltaKg: 0, kgKnown: true }));
    o.bomSheets += c.bomS; o.actualSheets += c.nest;
    if (c.w.kg === null) o.kgKnown = false; else o.deltaKg = (o.deltaKg ?? 0) + (c.nest - c.bomS) * c.w.kg;
  }
  const overruns: Overrun[] = [...ov.values()]
    .map(({ kgKnown, ...o }) => ({ ...o, bomSheets: r1(o.bomSheets), actualSheets: r1(o.actualSheets), deltaSheets: r1(o.actualSheets - o.bomSheets), deltaKg: kgKnown ? Math.round(o.deltaKg ?? 0) : null }))
    .filter((o) => o.deltaSheets > 0)
    .sort((a, b) => (b.deltaKg ?? -1) - (a.deltaKg ?? -1) || b.deltaSheets - a.deltaSheets)
    .slice(0, 10);

  // ---- the detail table: every line ----
  const allRows: DetailRow[] = fc.map((c) => ({
    key: c.key,
    mo: c.l.mo.trim(), soi: c.l.soi, bom: c.l.bom, partCode: c.l.partCode, partName: c.l.partName,
    material: c.l.material, thicknessMm: c.l.thicknessMm, sheetSize: c.l.sheetSize, month: c.l.month,
    units: c.l.units,
    bomSheets: r2(c.bomS),
    actualSheets: c.nest === null ? null : r2(c.nest),
    deltaSheets: c.nest === null ? null : r2(c.nest - c.bomS),
    sheetKg: c.w.kg === null ? null : r2(c.w.kg),
    weightSource: c.w.source,
    utilization: c.u,
    rateSource: c.rate.source,
    ratePerUnit: r2(c.rate.perUnit),
  }));
  allRows.sort((a, b) => b.bomSheets * (b.sheetKg ?? 0) - a.bomSheets * (a.sheetKg ?? 0) || b.bomSheets - a.bomSheets);

  const sum = (f: (c: LineCalc) => number) => fc.reduce((n, c) => n + f(c), 0);
  const totals: DetailTotals = {
    lines: fc.length,
    mos: byMo.size,
    units: r1([...byMo.values()].reduce((n, cs) => n + Math.max(...cs.map((c) => c.l.units), 0), 0) + sum((c) => (c.mo ? 0 : c.l.units))),
    bomSheets: r1(sum((c) => c.bomS)),
    actualSheets: r1(sum((c) => c.nest ?? 0)),
    deltaSheets: r1(sum((c) => (c.nest === null ? 0 : c.nest - c.bomS))),
  };

  return {
    nesting, coverage, versions, breakdown, parts, overruns,
    rows: allRows.slice(0, maxRows), rowsTotal: allRows.length, totals, options,
    actions: materialActions(coverage, overruns),
    summary: summarize(coverage, nesting),
    sheetLines: picked.length,
  };
}

/** What the data asks someone to do, worst first. */
function materialActions(cov: DataCoverage, overruns: readonly Overrun[]): MaterialAction[] {
  const out: MaterialAction[] = [];
  const n = (v: number) => formatNumber(v, Number.isInteger(v) ? 0 : 1);
  if (cov.weight.unknown > 0) out.push({ tone: "warn", text: `${n(cov.weight.unknown)} sheet line(s) have no weight and no readable size — their tonnes are unknown.`, target: { kind: "material" } });
  if (cov.nestedLines > cov.utilizationLines) out.push({ tone: "info", text: `${n(cov.nestedLines - cov.utilizationLines)} nested line(s) have no utilization — their scrap is unknown, not zero.`, target: { kind: "material" } });
  const top = overruns[0];
  if (top) out.push({ tone: "warn", text: `${top.mo} nested ${n(top.deltaSheets)} sheet(s) over its BOM${top.deltaKg !== null ? ` (${signedTonnes(top.deltaKg)} t)` : ""}.`, target: { kind: "filter", key: "mo", value: top.mo } });
  return out;
}

/** Kilograms as tonnes to two decimals — the one rounding the page, its
 *  tables and the assistant all show. */
export const kgToT = (kg: number) => Math.round(kg / 10) / 100;
/** "12.34" — kilograms written as tonnes. */
export const tonnes = (kg: number) => formatNumber(kgToT(kg), 2);
/** "+0.42" / "-0.18" — a difference in tonnes with its sign. */
export const signedTonnes = (kg: number) => `${kg > 0 ? "+" : ""}${tonnes(kg)}`;

/** A share 0–1, or null where the whole is zero (nothing to cover). */
export const share = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);
