"use client";

import { orderHref } from "@/lib/domain/links";
import Link from "next/link";

import { MATERIAL_LINE } from "@/lib/domain/lines";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  MATERIAL_STATUS_FILTERS, EMPTY_MATERIAL_FILTERS, NO_PLAN_MONTH,
  partNameFor, filterMaterialLines, groupMaterialBySoi, materialPlanMonthOptions, materialSummary,
  type MaterialLineView, type MaterialFilters, type MaterialStatusFilter, type MaterialSoiGroup, type MaterialPlanMatch, type MaterialSummary, type MaterialOrderFrom,
} from "@/lib/domain/material";
import type { UserPrefs } from "@/lib/domain/userPrefs";
import { FIELD_DP, formatNumber, formatQty } from "@/lib/domain/format";
import { FilterSelect, IconToggle, PhoneFold } from "@/components/FilterControls";
import { ChevronRight, FilterX, ListTree, Search } from "lucide-react";
import { GroupBand, TableEmpty, TableFrame, Th, useSheet, type ColGroup } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { FoldButton, stickAt, useColumns, type Columns } from "@/components/TrackerColumns";
import { parseSaved, savedString, useStoredFilters } from "@/components/useStoredFilters";
import { MaterialHistoryButton } from "@/components/MaterialHistory";
import { TableExport } from "@/components/TableExport";

// The MATERIAL tab — the planner's material sheet as one living table: no
// month, each row known by its MO. The sheet is no longer uploaded: the table shows what the earlier uploads
// recorded, read only.
//
// The table is the sheet's row in the sheet's order — MO · BOM Ref · Quantity of
// Units · Part Code · Part Name · Codes · Material · Thickness · Sheet Size ·
// Sheets in BOM for one Unit · for Job · Actual Nesting for one Unit · for
// Job · Difference · Notes. Each person folds a run of columns from the band over the
// headers (kept on their account), as on the Plan Tracker, and hides any
// column from the table head's own chooser. Plan month is the monthly plan the line's order is
// in on the Plan Tracker, and a filter: a month's plan, what its orders were
// nested on and what that adds up to. The sheet is the tab's only source: nothing is
// typed, edited or deleted here — uploading the sheet again is how a line
// changes. Sheets-for-job, actual weight and Difference are computed.

/* The sheet's own column names are sentences ("No. of Sheets in Actual
   Nesting for one Unit"): the headers carry a short label, and the sheet's
   whole name sits in each one's tooltip (and stays the export's heading). */
/** A numeric column's header and cells: right-aligned, so figures line up. */
const NUM = "num";

/** Sheet counts read as fractions of a sheet — 1.287, not 1.3 — at a fixed
 *  number of decimals per column, so a column's figures line up on the point.
 *  A rate per unit is finer still: the sheet writes 0.2207. */
function Sheets({ v, className = "", digits = FIELD_DP.sheets }: { v: number | null; className?: string; digits?: number }) {
  if (v === null) return <span className="text-muted">—</span>;
  return <span className={`tabnum ltr ${className}`} title={String(v)}>{formatNumber(v, digits)}</span>;
}

/** A count of units: whole as a rule, any fraction kept as typed. */
function Units({ v }: { v: number | null }) {
  if (v === null) return <span className="text-muted">—</span>;
  return <span className="tabnum ltr">{formatQty(v)}</span>;
}

function Utilization({ v }: { v: number | null }) {
  if (v === null) return <span className="text-muted">—</span>;
  return <span className="tabnum ltr">{v <= 1 ? `${Number((v * 100).toFixed(1))}%` : Number(v.toFixed(2))}</span>;
}

// ---- the columns: a run of them folded from the band ----

/** The MO cell: the sheet's MO. */
function MoCell({ mo }: { mo: string }) {
  if (!mo) return <span className="text-muted">—</span>;
  return <span className="block truncate" title={mo}>{mo}</span>;
}


/** Plan month: not from the sheet — read off the Plan Tracker. */
const planCol = <K extends string>(): ColDef<K> => ({
  key: "plan" as K,
  th: { label: "Plan month", hint: "The monthly plan the line's order is in on the Plan Tracker — found by its MO, else its Parent MO (the order its part MO was made under), else its SOI and BOM, else its SOI; a line with neither MO nor SOI, by its BOM. +n: it sits in more plans too" },
  td: "p-2 text-xs",
  cell: (l) => <PlanCell months={l.planMonths} match={l.planMatch} />,
});

const MATCH_WORD: Record<MaterialPlanMatch, string> = { mo: "MO", parent: "parent order", soiBom: "SOI and BOM", soi: "SOI", bom: "BOM" };

/** The monthly plans the line's order was in: the newest, and +n for the
 *  other plans its key also sits in (an order carried over, or a SOI / BOM
 *  whose orders sat in several); the months and the key that tied them in the tooltip. */
function PlanCell({ months, match }: { months: string[]; match: MaterialPlanMatch | null }) {
  if (months.length === 0) return <span className="text-muted" title="No order on the Plan Tracker carries this line's MO or SOI (or, for a line with neither, its BOM)">—</span>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={`${months.join(" · ")}${match ? ` — matched on its ${MATCH_WORD[match]}` : ""}`}>
      {months[0]}
      {months.length > 1 && <span className="pill pill-muted tabnum" aria-hidden>+{months.length - 1}</span>}
      {/* the tooltip's months, for a screen reader */}
      {months.length > 1 && <span className="sr-only">, also {months.slice(1).join(", ")}</span>}
    </span>
  );
}

/** What every line of a group agrees on — or null where they differ. */
function sharedOf<T>(values: T[]): T | null {
  return values.every((v) => v === values[0]) ? values[0] : null;
}

const diffTone = (v: number | null) => (v === null ? "" : v < 0 ? "text-bad-fg" : v > 0 ? "text-ok-fg" : "text-muted");

/** The tab is the transformers' — the panels consume as their BOM says and keep no sheet. */
const LINE = MATERIAL_LINE;

/** One column of the table: its header, its cell on a line, and — on the
 *  transformers' sheet — its cell on a SOI's head row and on the totals row.
 *  A column with no head (or sum) cell joins its neighbours' blank span there. */
interface ColDef<K extends string> {
  key: K;
  th: { label: string; full?: string; unit?: string; hint?: string; group?: ColGroup; num?: boolean; center?: boolean; className?: string };
  td: string | ((l: MaterialLineView) => string);
  cell: (l: MaterialLineView) => React.ReactNode;
  head?: (g: MaterialSoiGroup) => React.ReactNode;
  sum?: (s: MaterialSummary) => React.ReactNode;
}

/** A run of neighbouring columns under one name in the band; its arrow folds
 *  it to the `lead` columns and opens it again. */
interface ColRun<K extends string> { label: string; cols: K[]; lead: K[] }

type TrCol =
  | "mtr" | "soi" | "mo" | "order" | "bom" | "units" | "plan" | "partCode" | "partName" | "batch" | "matCode" | "material" | "thk" | "size" | "weight"
  | "bomUnit" | "actualUnit" | "bomJob" | "actualJob" | "util" | "actualWeight" | "diff" | "notes";

/** The identifiers stay on screen while the figures scroll past: MTR, SOI and
 *  MO are pinned (from a laptop up) at fixed widths, each shown one after the other. */
const STICK_W: Partial<Record<TrCol, number>> = { mtr: 6.5, soi: 6.75, mo: 16 };

// The transformers' sheet: the Nesting Tracker's OWN columns, in the sheet's
// order and under the sheet's own names, so the tab reads as the sheet does —
// every figure from the sheet or worked out from it; Plan month is read from
// the Plan Tracker and only shown.
const TR_COLS: ColDef<TrCol>[] = [
  { key: "mtr", th: { label: "MTR #", full: "MTR Request #", hint: "The material request the sheets were drawn on", group: "source" }, td: "p-2 whitespace-nowrap ltr text-xs",
    cell: (l) => <span className="block truncate" title={l.mtr || undefined}>{l.mtr || <span className="text-muted">—</span>}</span>,
    head: (g) => <span className="block truncate">{sharedOf(g.lines.map((l) => l.mtr)) || <span className="text-muted">—</span>}</span> },
  { key: "soi", th: { label: "SOI", group: "source" }, td: "p-2 whitespace-nowrap ltr text-xs font-semibold",
    cell: (l) => <span className="block truncate" title={l.soi || undefined}>{l.soi || <span className="text-muted">—</span>}</span>,
    head: (g) => <span className="block truncate font-bold" title={g.soi || undefined}>{g.soi || <span className="text-muted font-semibold">No SOI</span>}</span> },
  // the sheet files the transformer's MO (older lines, the part's)
  { key: "mo", th: { label: "MO", hint: "The sheet's MO: the transformer's own (PF01/MO/…). Older lines may still carry a part's MO", group: "source" }, td: "p-2 font-bold whitespace-nowrap ltr text-xs",
    cell: (l) => <MoCell mo={l.mo} />,
    head: (g) => {
      const sharedMo = sharedOf(g.lines.map((l) => l.mo.trim()));
      return sharedMo !== null ? <MoCell mo={sharedMo} /> : <span>{g.mos.length} MOs</span>;
    } },
  { key: "order", th: { label: "Parent MO", hint: "Not from the sheet: the transformer's own MO (the order) — the sheet's MO where it files the order's; else the order this part's MO was made under, as the earlier uploads recorded it" }, td: "p-2 whitespace-nowrap ltr text-xs",
    cell: (l) => <OrderMos mos={l.orderMos} from={l.orderFrom} />,
    head: (g) => {
      const shared = sharedOf(g.lines.map((l) => l.orderMos.join(",")));
      const all = [...new Set(g.lines.flatMap((l) => l.orderMos))];
      return shared !== null ? <OrderMos mos={g.lines[0].orderMos} from={g.lines[0].orderFrom} /> : <span className="text-muted" title={all.join(", ")}>{all.length} orders</span>;
    } },
  { key: "bom", th: { label: "BOM", full: "BOM Ref", group: "source" }, td: "p-2 whitespace-nowrap ltr text-xs",
    cell: (l) => <BomLink bom={l.bom} />,
    head: (g) => {
      const shared = sharedOf(g.lines.map((l) => l.bom));
      const boms = [...new Set(g.lines.map((l) => l.bom))];
      return shared !== null ? <BomLink bom={shared} /> : <span className="text-muted" title={boms.join(", ")}>{boms.length} BOMs</span>;
    } },
  { key: "units", th: { label: "Units", unit: "pcs", full: "Quantity of Units", group: "source", num: true }, td: `p-2 ${NUM} tabnum ltr`,
    cell: (l) => l.units, head: (g) => <Units v={sharedOf(g.lines.map((l) => l.units))} /> },
  { ...planCol<TrCol>(),
    head: (g) => {
      const shared = sharedOf(g.lines.map((l) => l.planMonths.join("|")));
      return shared === null ? <span className="text-muted" title="The lines sit in different plans">…</span> : <PlanCell months={g.lines[0].planMonths} match={g.lines[0].planMatch} />;
    } },
  { key: "partCode", th: { label: "Part code", full: "Part Code", group: "source" }, td: "p-2 whitespace-nowrap ltr text-xs font-bold",
    cell: (l) => l.partCode || <span className="text-muted">—</span> },
  { key: "partName", th: { label: "Part name", full: "Part Name", group: "source" }, td: "p-2 whitespace-nowrap text-xs",
    cell: (l) => l.partName || <span className="text-muted">—</span> },
  { key: "batch", th: { label: "Batch", hint: "From the sheet: one MO × part nested in batches on different material — each batch a run of pieces, used in turn (the first pieces closed take Batch 1's material). Blank: the line covers every piece", group: "source", center: true }, td: "p-2 text-center whitespace-nowrap tabnum",
    cell: (l) => l.batch || <span className="text-muted">—</span>,
    head: (g) => sharedOf(g.lines.map((l) => l.batch)) || <span className="text-muted">—</span> },
  { key: "matCode", th: { label: "Mat. code", full: "Material Code", group: "source" }, td: "p-2 whitespace-nowrap ltr text-xs",
    cell: (l) => l.materialCode || <span className="text-muted">—</span> },
  { key: "material", th: { label: "Material", group: "source" }, td: "p-2 whitespace-nowrap", cell: (l) => l.material },
  { key: "thk", th: { label: "Thk", unit: "mm", full: "Thickness", group: "source", num: true }, td: `p-2 ${NUM} tabnum ltr`, cell: (l) => l.thicknessMm },
  { key: "size", th: { label: "Sheet size", full: "Sheet Size", group: "source", center: true }, td: "p-2 text-center whitespace-nowrap ltr tabnum", cell: (l) => l.sheetSize },
  { key: "weight", th: { label: "Weight", unit: "kg", full: "Weight(Kg)", hint: "One sheet's weight", group: "source", num: true }, td: `p-2 ${NUM} tabnum`,
    cell: (l) => <Sheets v={l.weightKg} digits={3} /> },
  { key: "bomUnit", th: { label: "BOM / unit", full: "BOM Qty for one Unit", group: "source", num: true }, td: `p-2 ${NUM}`,
    cell: (l) => <Sheets v={l.sheetsPerUnit} digits={FIELD_DP.factor} /> },
  { key: "actualUnit", th: { label: "Actual / unit", full: "No. of Pieces in Actual Nesting for one Unit", hint: "From the sheet — where it leaves it blank, Actual for job ÷ units", group: "source", num: true }, td: `p-2 ${NUM}`,
    cell: (l) => <Sheets v={l.actualPerUnit} digits={FIELD_DP.factor} /> },
  { key: "bomJob", th: { label: "BOM for job", full: "BOM Pieces for Job", hint: "BOM Qty for one Unit × units", group: "computed", num: true, className: "emph" }, td: `p-2 ${NUM} emph`,
    cell: (l) => <Sheets v={l.forJob} />, head: (g) => <Sheets v={g.forJob} />, sum: (s) => <Sheets v={s.forJob} /> },
  { key: "actualJob", th: { label: "Actual for job", full: "No. of Pieces in Actual Nesting for Job", hint: "From the sheet", group: "source", num: true, className: "emph" }, td: `p-2 ${NUM} emph`,
    cell: (l) => <Sheets v={l.sheetsUsed} className="font-bold" />,
    head: (g) => <span title="The lines' pieces nested for the job, added up"><Sheets v={g.sheetsUsed} /></span>, sum: (s) => <Sheets v={s.sheetsUsed} /> },
  { key: "util", th: { label: "Utilization", full: "Average Utilization", hint: "As the sheet writes it — 0.85 or 85", group: "source", num: true }, td: `p-2 ${NUM}`,
    cell: (l) => <Utilization v={l.utilization} />, head: (g) => <Utilization v={sharedOf(g.lines.map((l) => l.utilization))} /> },
  { key: "actualWeight", th: { label: "Actual weight", unit: "kg", full: "Actual Weight (Kg)", hint: "Pieces in Actual Nesting for Job × Weight(Kg)", group: "computed", num: true, className: "emph" }, td: `p-2 ${NUM} emph tabnum`,
    cell: (l) => <span title={l.actualWeightKg === null ? "Needs the pieces nested for the job and the weight" : `${l.sheetsUsed} × ${l.weightKg} kg`}><Sheets v={l.actualWeightKg} digits={3} /></span>,
    head: (g) => <Sheets v={g.actualWeightKg} digits={3} />, sum: (s) => <Sheets v={s.actualWeightKg} digits={3} /> },
  { key: "diff", th: { label: "Difference", hint: "BOM Pieces for Job − Actual Nesting for Job. Red = ate more than the BOM allows", group: "computed", num: true, className: "emph" },
    td: (l) => `p-2 ${NUM} emph ${diffTone(l.difference)}`,
    cell: (l) => <Sheets v={l.difference} />,
    head: (g) => <span className={diffTone(g.difference)}><Sheets v={g.difference} /></span>,
    sum: (s) => <span className={diffTone(s.difference)}><Sheets v={s.difference} /></span> },
  { key: "notes", th: { label: "Notes", group: "source" }, td: "p-2 text-xs min-w-[8rem] max-w-[200px]",
    cell: (l) => l.note, head: (g) => sharedOf(g.lines.map((l) => l.note ?? "")) ?? <span className="text-muted">…</span> },
];

const TR_RUNS: ColRun<TrCol>[] = [
  { label: "Order", cols: ["mtr", "soi", "mo"], lead: ["mo"] },
  { label: "Job", cols: ["order", "bom", "units", "plan"], lead: ["order", "bom"] },
  { label: "Part", cols: ["partCode", "partName", "batch"], lead: ["partCode"] },
  { label: "Sheet", cols: ["matCode", "material", "thk", "size", "weight"], lead: ["material", "thk"] },
  { label: "Per unit", cols: ["bomUnit", "actualUnit"], lead: ["actualUnit"] },
  { label: "For the job", cols: ["bomJob", "actualJob", "util", "actualWeight", "diff"], lead: ["bomJob", "actualJob", "diff"] },
  { label: "", cols: ["notes"], lead: ["notes"] },
];

// The heads sort and filter like a spreadsheet's (components/SheetHead.tsx):
// each column's cell as a value, under the column's own key; a column not
// named here keeps a plain head.
const TR_SHEET: SheetCols<MaterialLineView> = {
  mtr: (l) => l.mtr,
  soi: (l) => l.soi,
  mo: (l) => l.mo,
  order: (l) => l.orderMos.join(", "),
  bom: (l) => l.bom,
  units: (l) => l.units,
  plan: (l) => l.planMonths[0] ?? null,
  partCode: (l) => l.partCode,
  partName: (l) => l.partName,
  batch: (l) => l.batch || null,
  matCode: (l) => l.materialCode,
  material: (l) => l.material,
  thk: (l) => l.thicknessMm,
  size: (l) => l.sheetSize,
  weight: (l) => l.weightKg,
  bomUnit: (l) => l.sheetsPerUnit,
  actualUnit: (l) => l.actualPerUnit,
  bomJob: (l) => l.forJob,
  actualJob: (l) => l.sheetsUsed,
  util: (l) => l.utilization,
  actualWeight: (l) => l.actualWeightKg,
  diff: (l) => l.difference,
  notes: (l) => l.note,
};

/** The column that always shows — what the line is. */
const ALWAYS = "mo";
// every column shows until the person picks otherwise
const TR_DEFAULT = TR_COLS.map((c) => c.key).filter((k) => k !== ALWAYS);
/** The transformers' columns each later version of the sheet brought (useColumns `added`). */
const TR_ADDED: readonly (readonly TrCol[])[] = [["order"], [], ["batch"]];
/** The runs' lead columns — no arrow folds them, so an older save that hid
 *  one is read as shown (the table head's own chooser hides any column). */
const TR_ALWAYS: readonly TrCol[] = TR_RUNS.flatMap((r) => r.lead);

/** The columns shown, in the sheet's order, each pinned identifier with its
 *  place: its left edge after the pinned ones shown before it. */
function layoutOf<K extends string>(defs: ColDef<K>[], isOn: (k: K) => boolean, stickW: Partial<Record<K, number>>) {
  const shown = defs.filter((c) => c.key === ALWAYS || isOn(c.key));
  const pinned = shown.filter((c) => stickW[c.key] !== undefined);
  let left = 0;
  const stick = new Map<string, { className: string; style: React.CSSProperties }>();
  pinned.forEach((c, i) => {
    const w = stickW[c.key]!;
    // as CSS variables: the stylesheet applies them on screen only, so the
    // printed sheet keeps its natural column widths
    stick.set(c.key, { className: `stick ${i === pinned.length - 1 ? "stick-end" : ""}`, style: stickAt(left, w) });
    left += w;
  });
  /** The pinned block as one cell, for the rows that span it: the band, the totals. */
  const block = { span: pinned.length, style: stickAt(0, left) };
  return { shown, stick, block };
}
type Layout<K extends string> = ReturnType<typeof layoutOf<K>>;

const tdCls = <K extends string>(c: ColDef<K>, l: MaterialLineView) => (typeof c.td === "function" ? c.td(l) : c.td);

function LineRow<K extends string>({ line, layout, inGroup, className }: {
  line: MaterialLineView; layout: Layout<K>;
  /** A line under an opened SOI's head — framed with it; "last" closes the frame. */
  inGroup?: "child" | "last";
  className?: string;
}) {
  const cls = inGroup ? `casc-row ${inGroup === "last" ? "casc-end" : ""}` : className;
  return (
    <tr className={cls}>
      {layout.shown.map((c, i) => {
        const st = layout.stick.get(c.key);
        return <td key={c.key} className={`${tdCls(c, line)} ${inGroup && i === 0 ? "ps-4" : ""} ${st?.className ?? ""}`} style={st?.style}>{c.cell(line)}</td>;
      })}
    </tr>
  );
}

// ---- the SOI groups and the totals row ----

/** A row's cells along the shown columns: the columns `cellOf` has nothing
 *  for (null) run together into one spanning cell, the first such run holding `firstBlank`. */
function spanCells<K extends string>(cols: ColDef<K>[], cellOf: (c: ColDef<K>, i: number) => React.ReactNode | null, firstBlank: React.ReactNode = null): React.ReactNode[] {
  const cells: React.ReactNode[] = [];
  let blank = 0;
  let filled = false;
  const flush = (at: string) => {
    if (blank === 0) return;
    cells.push(<td key={`blank-${at}`} className="p-2" colSpan={blank}>{filled ? null : firstBlank}</td>);
    filled = true;
    blank = 0;
  };
  cols.forEach((c, i) => {
    const cell = cellOf(c, i);
    if (cell === null) { blank++; return; }
    flush(c.key);
    cells.push(cell);
  });
  flush("end");
  return cells;
}

function SoiGroupRow({ g, open, onToggle, layout, soiShown }: {
  g: MaterialSoiGroup; open: boolean; onToggle: () => void; layout: Layout<TrCol>;
  /** Whether the SOI column is on — off, the SOI is named in the row's summary instead. */
  soiShown: boolean;
}) {
  const n = g.lines.length;
  const label = g.soi || "No SOI";
  const shownMos = g.mos.slice(0, 4);
  const toggle = (
    <button type="button" onClick={onToggle} aria-expanded={open} className="icon-btn !inline-flex items-center !w-auto !h-auto px-0.5 py-0.5 gap-0.5 shrink-0 font-bold tabnum text-foreground" title={open ? `Fold this SOI's ${n} lines` : `Show this SOI's ${n} lines`} aria-label={open ? `Fold the ${n} lines of ${label}` : `Show the ${n} lines of ${label}`}>
      <ChevronRight size={14} className={`transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />{n}
    </button>
  );
  const summary = (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs ltr">
      <span className="font-semibold text-muted tabnum">{n} line{n === 1 ? "" : "s"}</span>
      {g.mos.length > 1 && shownMos.map((mo) => (
        <span key={mo} className="inline-flex items-center gap-1 text-muted">
          {mo}
        </span>
      ))}
      {g.mos.length > shownMos.length && <span className="text-muted" title={g.mos.slice(4).join(", ")}>+{g.mos.length - shownMos.length} more</span>}
    </span>
  );
  // the columns with nothing to say for the group run together into one
  // cell; the first such run carries the group's summary
  const cells = spanCells(layout.shown, (c, i) => {
    if (!c.head) return null;
    const st = layout.stick.get(c.key);
    const body = c.head(g);
    return (
      <td key={c.key} className={`${typeof c.td === "string" ? c.td : `p-2 ${NUM} emph`} ${st?.className ?? ""}`} style={st?.style}>
        {i === 0 ? (
          <span className="flex items-center gap-1 min-w-0">
            {toggle}
            {/* the SOI column off: the group still says which SOI it is */}
            {!soiShown && <b className="truncate shrink-0 max-w-[50%]" title={label}>{label}</b>}
            <span className="min-w-0 flex-1">{body}</span>
          </span>
        ) : body}
      </td>
    );
  }, summary);
  return <tr className={`casc-head ${open ? "is-open" : ""}`}>{cells}</tr>;
}

/** What the lines on screen add up to, pinned under the sheet: the pinned
 *  block names it, each figure sits under its own column. */
function TotalRow({ s, filtering, layout }: { s: MaterialSummary; filtering: boolean; layout: Layout<TrCol> }) {
  const count = s.lines;
  // the label takes the pinned block, or the first column where nothing is pinned
  const lead = Math.max(1, layout.block.span);
  const cells = spanCells(layout.shown.slice(lead), (c) => (c.sum ? <td key={c.key} className={`p-2 ${NUM} emph`}>{c.sum(s)}</td> : null));
  return (
    <tr>
      <td className={`p-2 font-bold whitespace-nowrap ${layout.block.span ? "stick stick-end" : ""}`} colSpan={lead} style={layout.block.span ? layout.block.style : undefined}>
        Total <span className="text-xs text-muted font-semibold tabnum">· {count} line{count === 1 ? "" : "s"}{filtering ? " shown" : ""}</span>
      </td>
      {cells}
    </tr>
  );
}

/** The band over the headers: each run of columns under its name, with the
 *  arrow that folds it to its lead columns — the Plan Tracker's way. */
function RunBand<K extends string>({ runs, layout, cols }: { runs: ColRun<K>[]; layout: Layout<K>; cols: Columns<K> }) {
  const shown = new Set<string>(layout.shown.map((c) => c.key));
  const spans = runs.flatMap((r) => {
    const span = r.cols.filter((k) => shown.has(k)).length;
    if (span === 0) return [];
    const rest = r.cols.filter((k) => !r.lead.includes(k));
    const open = cols.anyOn(rest);
    const pinned = r.cols.every((k) => !shown.has(k) || layout.stick.has(k)) && r.cols.some((k) => layout.stick.has(k));
    return [{
      span,
      className: pinned ? "stick stick-end" : undefined,
      style: pinned ? layout.block.style : undefined,
      label: rest.length === 0 ? r.label : (
        <FoldButton open={open} onClick={() => cols.toggle(rest)} label={r.label} title={open ? `Fold ${r.label}: hide ${rest.length} of its columns` : `Show ${r.label}'s columns`} />
      ),
    }];
  });
  return <GroupBand spans={spans} runs />;
}

// ---- one order's lines, for its trace ----

/** An order's (or a code's) lines of the sheet, on its trace: the tab's own
 *  columns as this person keeps them (folded from the tab's band; the band folds
 *  the same runs here), in the sheet's order, nothing pinned — the trace's
 *  column is narrower than the tab — and the transformers' Total under them. */
export function MaterialLinesTable({ lines, prefs = {} }: {
  lines: MaterialLineView[]; prefs?: UserPrefs;
}) {
  const trCols = useColumns<TrCol>("material:cols", prefs["material:cols"], TR_DEFAULT, TR_ADDED, TR_ALWAYS);
  const trOn = TR_COLS.map((c) => trCols.isOn(c.key)).join();
  const trLayout = useMemo(() => layoutOf(TR_COLS, trCols.isOn, {}), [trOn]); // eslint-disable-line react-hooks/exhaustive-deps
  // the heads sort and filter the lines; the Total follows what is shown
  const sheet = useSheet(lines, TR_SHEET);
  const summary = useMemo(() => materialSummary(sheet.rows), [sheet.rows]);
  return (
    <TableFrame sheet={sheet}>
      <table className="erp-table w-full border-collapse">
        <thead>
          <RunBand runs={TR_RUNS} layout={trLayout} cols={trCols} />
          <tr className="text-left align-bottom">
            {trLayout.shown.map((c) => <Th key={c.key} {...c.th} col={c.key} />)}
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((l) => <LineRow key={l.id} line={l} layout={trLayout} />)}
        </tbody>
        <tfoot className="mat-total">
          <TotalRow s={summary} filtering={sheet.filtered} layout={trLayout} />
        </tfoot>
      </table>
    </TableFrame>
  );
}

// ---- the page body ----

// ---- filters: one row above the table; the totals follow what is shown ----

export const MATERIAL_FILTERS_KEY = "material:filters";

/** Only the known fields, as strings, with a status the page knows — whatever
 *  an old or hand-edited saved value holds. */
export function readSavedFilters(raw: string): MaterialFilters {
  const o = parseSaved(raw);
  const status = savedString(o, "status");
  return {
    q: savedString(o, "q"), partCode: savedString(o, "partCode"), material: savedString(o, "material"),
    thicknessMm: savedString(o, "thicknessMm"), sheetSize: savedString(o, "sheetSize"),
    status: status in MATERIAL_STATUS_FILTERS ? (status as MaterialStatusFilter) : "all",
    planMonth: savedString(o, "planMonth"),
  };
}


function Pick({ label, value, options, onChange, render }: {
  label: string; value: string; options: string[]; onChange: (v: string) => void; render?: (v: string) => string;
}) {
  return <FilterSelect label={label} value={value} onChange={onChange} options={options.map((o) => ({ value: o, label: render ? render(o) : o }))} />;
}

function FilterBar({ lines, filters, onChange, shown, extra }: {
  lines: MaterialLineView[]; filters: MaterialFilters; onChange: (f: MaterialFilters) => void; shown: number;
  /** At the bar's end: the views and the upload. */
  extra?: React.ReactNode;
}) {
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort();
  const parts = uniq(lines.map((l) => l.partCode));
  // the part's name as the lines carry it (FB-024 · CABLE BOX), else the preset's
  const partName = new Map<string, string>();
  for (const l of lines) if (l.partCode && l.partName && !partName.has(l.partCode)) partName.set(l.partCode, l.partName);
  const nameOf = (c: string) => partName.get(c) || partNameFor(c);
  const materials = uniq(lines.map((l) => l.material));
  const thicknesses = [...new Set(lines.map((l) => l.thicknessMm))].sort((a, b) => a - b).map(String);
  const sizes = uniq(lines.map((l) => l.sheetSize));
  // the monthly plans the lines' orders were in, newest first; a saved month
  // no line carries any more keeps its option, so the filter can be read and cleared
  const lineMonths = useMemo(() => materialPlanMonthOptions(lines), [lines]);
  const anyUnplanned = useMemo(() => lines.some((l) => l.planMonths.length === 0), [lines]);
  const planMonths = filters.planMonth && filters.planMonth !== NO_PLAN_MONTH && !lineMonths.includes(filters.planMonth) ? [filters.planMonth, ...lineMonths] : lineMonths;
  const hasNoPlan = filters.planMonth === NO_PLAN_MONTH || anyUnplanned;
  const set = (patch: Partial<MaterialFilters>) => onChange({ ...filters, ...patch });
  const active = JSON.stringify(filters) !== JSON.stringify(EMPTY_MATERIAL_FILTERS);
  return (
    <div className="toolbar-row no-print">
      <label className="relative max-sm:basis-full">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" aria-hidden />
        <input
          type="search" value={filters.q} onChange={(e) => set({ q: e.target.value })}
          placeholder="Search MTR, BOM, SOI, MO, part, code, note…" aria-label="Search"
          className="ctl ltr w-full sm:w-64 pl-8"
        />
      </label>
      <FilterSelect
        label="Plan month" title="The monthly plan the lines' orders are in on the Plan Tracker" value={filters.planMonth} onChange={(v) => set({ planMonth: v })}
        options={[...planMonths.map((m) => ({ value: m, label: m })), ...(hasNoPlan ? [{ value: NO_PLAN_MONTH, label: "Not in a plan" }] : [])]}
      />
      <PhoneFold active={active}>
      <Pick label="Part" value={filters.partCode} options={parts} onChange={(v) => set({ partCode: v })} render={(c) => `${c}${nameOf(c) ? ` · ${nameOf(c)}` : ""}`} />
      <Pick label="Material" value={filters.material} options={materials} onChange={(v) => set({ material: v })} />
      <Pick label="Thickness" value={filters.thicknessMm} options={thicknesses} onChange={(v) => set({ thicknessMm: v })} render={(t) => `${t} mm`} />
      <Pick label="Sheet size" value={filters.sheetSize} options={sizes} onChange={(v) => set({ sheetSize: v })} />
      <FilterSelect
        label="Line status" title="Where the line stands" value={filters.status} emptyValue="all" allLabel={MATERIAL_STATUS_FILTERS.all}
        onChange={(v) => set({ status: v as MaterialStatusFilter })}
        options={(Object.keys(MATERIAL_STATUS_FILTERS) as MaterialStatusFilter[]).filter((k) => k !== "all").map((k) => ({ value: k, label: MATERIAL_STATUS_FILTERS[k] }))}
      />
      </PhoneFold>
      <span className="ml-auto inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-2 min-w-0">
      {extra}
      <span className="text-xs text-muted tabnum whitespace-nowrap">
        {active ? <><b className="text-foreground font-semibold">{shown}</b> of {lines.length} lines</> : `${lines.length} lines`}
      </span>
      </span>
      {active && <button type="button" className="btn btn-sm btn-ghost text-bad-fg" onClick={() => onChange(EMPTY_MATERIAL_FILTERS)}><FilterX size={13} aria-hidden />Reset filters</button>}
    </div>
  );
}

/** What the lines shown add up to — a month's plan when one is picked. */
function SummaryStrip({ s, planMonth }: { s: MaterialSummary; planMonth: string }) {
  const scope = planMonth === NO_PLAN_MONTH ? "Not in a plan" : planMonth || "Every plan";
  // one line a figure — the figure, then what it means — so the strip stays
  // low and the table under it keeps the room to run to the window's foot
  const cell = (label: string, value: React.ReactNode, sub: React.ReactNode, tone = "") => (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-line">
        <span className={`kpi-value ltr ${tone}`}>{value}</span>
        <span className="kpi-sub">{sub}</span>
      </div>
    </div>
  );
  return (
    <div className="kpi-strip kpi-strip-line" role="group" aria-label={`What the lines shown add up to — ${scope}`}>
      {cell("Orders", formatNumber(s.orders), `${scope} · ${s.lines} line${s.lines === 1 ? "" : "s"}`)}
      {cell("BOM for job", formatNumber(s.forJob, FIELD_DP.sheets), "as the BOM allows")}
      {cell("Nested for job", formatNumber(s.sheetsUsed, FIELD_DP.sheets), "planned on the sheet — not used yet")}
      {cell("Nested weight", s.actualWeightKg === null ? "—" : <>{formatNumber(s.actualWeightKg, 0)}<span className="text-sm text-muted ms-1">kg</span></>, "nested × one sheet's weight")}
      {cell("Difference", formatNumber(s.difference, FIELD_DP.sheets), s.overLines ? <span className="text-bad-fg font-semibold">{s.overLines} line{s.overLines === 1 ? "" : "s"} over the BOM</span> : "no line over the BOM", diffTone(s.difference))}
    </div>
  );
}

export function MaterialClient({ lines, canHistory = false, prefs = {}, views }: {
  lines: MaterialLineView[];
  /** The tab's view switch, last in the bar. */
  views?: ReactNode;
  /** May open the History: the uploads, what each changed, the earlier sheets. */
  canHistory?: boolean;
  /** This person's saved columns. */
  prefs?: UserPrefs;
}) {
  const { filters, setFilters: changeFilters } = useStoredFilters(MATERIAL_FILTERS_KEY, readSavedFilters, EMPTY_MATERIAL_FILTERS, LINE);
  const filtered = useMemo(() => filterMaterialLines(lines, filters), [lines, filters]);
  // the heads sort and filter the lines the bar's filters leave; the strip,
  // the Total and the SOI groups follow what is shown
  const sheet = useSheet(filtered, TR_SHEET);
  const shown = sheet.rows;
  const filtering = shown.length !== lines.length;
  const summary = useMemo(() => materialSummary(shown), [shown]);
  // each person's columns, kept on their account
  const trCols = useColumns<TrCol>("material:cols", prefs["material:cols"], TR_DEFAULT, TR_ADDED, TR_ALWAYS);
  // rebuilt only when the columns picked change, not on every keystroke in the search
  const trOn = TR_COLS.map((c) => trCols.isOn(c.key)).join();
  const trLayout = useMemo(() => layoutOf(TR_COLS, trCols.isOn, STICK_W), [trOn]); // eslint-disable-line react-hooks/exhaustive-deps
  // the sheet reads by SOI, its MOs under it; the switch puts the plain sheet
  // order back. A folded SOI stays folded while the page is open.
  const [bySoi, setBySoi] = useState(true);
  const soiGroups = useMemo(() => groupMaterialBySoi(shown), [shown]);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const toggleFold = (soi: string) => setFolded((f) => { const n = new Set(f); if (n.has(soi)) n.delete(soi); else n.add(soi); return n; });
  return (
    <div className="space-y-4">
      <div className="toolbar !mb-0">
        {/* one bar: the filters, then the views and the upload at its end */}
        {lines.length > 0 ? (
          <FilterBar
            lines={lines} filters={filters} onChange={changeFilters} shown={shown.length}
            extra={(
              <>
                <IconToggle label="Group by SOI — each order's MOs under it" icon={ListTree} pressed={bySoi} onClick={() => setBySoi((v) => !v)} />
                {canHistory && <MaterialHistoryButton />}
                {views}
                <TableExport />
              </>
            )}
          />
        ) : (canHistory || views) && (
          <div className="toolbar-row no-print">
            {canHistory && <MaterialHistoryButton />}
            {views && <span className="ms-auto">{views}</span>}
          </div>
        )}
      </div>
      {shown.length > 0 && <SummaryStrip s={summary} planMonth={filters.planMonth} />}
      <section className="bg-surface border rounded-[10px] overflow-hidden">
        {lines.length === 0 ? (
          <TableEmpty
            title="The table is empty"
            hint="Nothing has been recorded on it."
          />
        ) : filtered.length === 0 ? (
          <TableEmpty
            title="No line matches these filters"
            hint={`${lines.length} lines are hidden by the filters above.`}
            action={<button type="button" className="btn btn-sm btn-secondary" onClick={() => changeFilters(EMPTY_MATERIAL_FILTERS)}><FilterX size={13} aria-hidden />Reset filters</button>}
            filtered
          />
        ) : (
          <TableFrame sheet={sheet}>
            <table className="erp-table w-full border-collapse">
              <thead>
                <RunBand runs={TR_RUNS} layout={trLayout} cols={trCols} />
                <tr className="text-left align-bottom">
                  {trLayout.shown.map((c) => {
                    const st = trLayout.stick.get(c.key);
                    return <Th key={c.key} {...c.th} col={c.key} className={`${c.th.className ?? ""} ${st?.className ?? ""}`} style={st?.style} />;
                  })}
                </tr>
              </thead>
              <tbody>
                {!bySoi
                  ? shown.map((l) => <LineRow key={l.id} line={l} layout={trLayout} />)
                  : soiGroups.map((g) => (
                    // a SOI of one line needs no head: the line is the row
                    g.lines.length === 1 ? <LineRow key={g.lines[0].id} line={g.lines[0]} layout={trLayout} /> : (
                    <Fragment key={`soi-${g.soi}`}>
                      <SoiGroupRow g={g} open={!folded.has(g.soi)} onToggle={() => toggleFold(g.soi)} layout={trLayout} soiShown={trCols.isOn("soi")} />
                      {!folded.has(g.soi) && g.lines.map((l, i) => <LineRow key={l.id} line={l} layout={trLayout} inGroup={i === g.lines.length - 1 ? "last" : "child"} />)}
                    </Fragment>
                  )))}
              </tbody>
              <tfoot className="mat-total">
                <TotalRow s={summary} filtering={filtering} layout={trLayout} />
              </tfoot>
            </table>
          </TableFrame>
        )}
      </section>
    </div>
  );
}

const ORDER_FROM: Record<MaterialOrderFrom, string> = {
  own: "The sheet files the order's own MO",
  parent: "The order this part's MO was made under",
};

/** The line's Parent MO — its order(s), each opening on the Plan Tracker; the tooltip says where it came from. */
function OrderMos({ mos, from }: { mos: string[]; from: MaterialOrderFrom | null }) {
  if (mos.length === 0) return <span className="text-muted" title="No parent order recorded for this MO">—</span>;
  const why = from ? `${ORDER_FROM[from]} — open the order on the Plan Tracker` : "Open the order on the Plan Tracker";
  return (
    <span className="inline-flex flex-wrap gap-x-2">
      {mos.map((mo) => <Link key={mo} href={orderHref({ mo, line: LINE })} className="text-brand-ink font-semibold hover:underline" title={why}>{mo}</Link>)}
    </span>
  );
}

/** A line's BOM, opening its orders on the Plan Tracker. */
function BomLink({ bom }: { bom: string }) {
  if (!bom) return <span className="text-muted">—</span>;
  return <Link href={orderHref({ bom, line: LINE })} className="text-brand-ink hover:underline" title="Open the code's orders on the Plan Tracker">{bom}</Link>;
}
