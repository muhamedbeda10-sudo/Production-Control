"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Bot, CircleAlert, Info, Layers, Maximize2, Ruler } from "lucide-react";

import type { CockpitAction } from "@/lib/domain/kpis";
import { hrefWithLine, LINE_LABEL, type ProductLine } from "@/lib/domain/lines";
import { orderHref } from "@/lib/domain/links";
import { formatDate } from "@/lib/domain/format";
import {
  MATERIAL_BREAKDOWNS, MATERIAL_BREAKDOWN_LABEL, MAX_DETAIL_ROWS, RATE_SOURCE_LABEL, WEIGHT_SOURCE_LABEL,
  EMPTY_MATERIAL_DASH_FILTERS, coverageTone, hasMaterialFilters, materialQuery, share, signedTonnes, tonnes,
  kgToT, type CoverageTone, type DetailRow, type DetailTotals, type MaterialAction, type MaterialFilters, type MaterialRequest,
} from "@/lib/domain/materialDashboard";
import type { MaterialDashboardData } from "@/lib/server/fabAnalytics";
import { EmptyState } from "@/components/primitives";
import { Badge } from "@/components/Badge";
import { ChartCard, StatTile, fmt, type TableRow } from "@/components/charts/kit";
import { DashGroup } from "@/components/DashboardLayout";
import { TableEmpty, TableFrame, Th, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { FilterSelect, PhoneFold, SearchBox } from "@/components/FilterControls";
import { TableExport } from "@/components/TableExport";
import { useAiPanel } from "@/components/AiPanel";
import { CockpitDecisions, type DecisionCopy } from "@/components/CockpitDecisions";
import { ChartAbout } from "@/components/ChartAbout";
import { BreakdownChart, OverrunChart, PartCompareChart } from "@/components/LazyCharts";
import { aiTargetRef } from "@/lib/aiTarget";

const MATERIAL_BREAKDOWN_ICON = { thickness: Ruler, material: Layers, size: Maximize2 } as const;
function BreakdownIcon({ by }: { by: keyof typeof MATERIAL_BREAKDOWN_ICON }) {
  const Icon = MATERIAL_BREAKDOWN_ICON[by];
  return <Icon size={14} aria-hidden />;
}

// 📊 The MATERIAL dashboard: what the BOM needs, what the nesting took, and
// how much of it the data covers. Every figure comes worked out from lib/domain/materialDashboard
// — nothing is added up here. The page's state is its address: the line, the
// breakdown and the group filters; a click on a tile or a bar keeps
// them and narrows to what was clicked, and Back undoes it.

const t2 = tonnes;
const n1 = (v: number) => fmt(v, 1);
const pctOf = (f: number | null, digits = 0) => (f === null ? "N/A" : `${(f * 100).toFixed(digits)}%`);

const SOURCES = "Material sheet (MaterialUsage)";

/** The page's own address with some choices changed — the line kept. */
function useHref(req: MaterialRequest, line: ProductLine) {
  return (over: Parameters<typeof materialQuery>[1] = {}, hash = "") => {
    const q = materialQuery(req, over);
    return hrefWithLine(`/dashboards/material${q ? `?${q}` : ""}${hash}`, line);
  };
}

// ---------------------------------------------------------------- the bar

export function MaterialDashboardBar({ req, line, a }: { req: MaterialRequest; line: ProductLine; a: MaterialDashboardData | null }) {
  const router = useRouter();
  const href = useHref(req, line);
  const panel = useAiPanel();
  const ai = panel?.canAsk ? panel : null;
  const setFilter = (key: keyof MaterialFilters, value: string) => {
    const v = key === "thicknessMm" ? (value ? Number(value) : null) : value;
    router.push(href({ filters: { [key]: v } as Partial<MaterialFilters> }), { scroll: false });
  };
  const f = req.filters;
  const o = a?.options;
  const excel = () => ai?.ask(
    `Make an Excel of the Material dashboard (sheet material_dashboard) for the ${LINE_LABEL[line]}, the current sheet` +
    `${hasMaterialFilters(f) ? `, filtered to ${[f.material && `material ${f.material}`, f.thicknessMm !== null && `thickness ${f.thicknessMm} mm`, f.sheetSize && `size ${f.sheetSize}`, f.part && `part ${f.part}`, f.mo && `MO ${f.mo}`, f.soi && `SOI ${f.soi}`].filter(Boolean).join(", ")}` : ""}.`,
  );

  return (
    <div className="no-print toolbar toolbar-row date-bar">
      {/* a phone keeps the bar in sight and folds the filters */}
      <PhoneFold active={hasMaterialFilters(f)}>
        <FilterSelect label="Material" value={f.material} onChange={(v) => setFilter("material", v)} options={(o?.materials ?? []).map((m) => ({ value: m, label: m }))} />
        <FilterSelect label="Thickness" value={f.thicknessMm === null ? "" : String(f.thicknessMm)} onChange={(v) => setFilter("thicknessMm", v)}
          options={(o?.thicknesses ?? []).map((t) => ({ value: String(t), label: `${t} mm` }))} />
        <FilterSelect label="Size" value={f.sheetSize} onChange={(v) => setFilter("sheetSize", v)} options={(o?.sizes ?? []).map((s) => ({ value: s, label: s }))} />
        <FilterSelect label="Part" value={f.part} onChange={(v) => setFilter("part", v)} options={o?.parts ?? []} />
        <FilterSelect label="SOI" value={f.soi} onChange={(v) => setFilter("soi", v)} options={(o?.sois ?? []).map((s) => ({ value: s, label: s }))} />
        <MoBox key={f.mo} value={f.mo} onChange={(v) => setFilter("mo", v)} />
        {hasMaterialFilters(f) && (
          <Link href={href({ filters: EMPTY_MATERIAL_DASH_FILTERS })} className="btn btn-ghost btn-sm text-bad-fg" scroll={false}>
            Reset filters
          </Link>
        )}
      </PhoneFold>
      <span className="ms-auto max-sm:contents sm:inline-flex flex-wrap items-center gap-2 max-w-full">
        {a && <CockpitDecisions copy={ATTENTION} actions={attention(a.actions, line, href)} />}
        {ai && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={excel} title="Ask the assistant for this view as an Excel file">
            <Bot size={14} aria-hidden /> Excel
          </button>
        )}
        <TableExport />
      </span>
    </div>
  );
}

const ATTENTION: DecisionCopy = {
  noun: "a look", title: "Needs a look in the data", button: "Needs a look",
  nothing: "Nothing — every line weighed, rated and nested.",
};

/** The dashboard's items for the bar's "Needs a look" popup: each opens where
 *  it is fixed — the material sheet — or narrows this page. */
function attention(actions: readonly MaterialAction[], line: ProductLine, href: ReturnType<typeof useHref>): CockpitAction[] {
  const material = hrefWithLine("/material", line);
  return actions.map((x) => ({
    tone: x.tone,
    text: x.text,
    href: x.target.kind === "material" ? material : href({ filters: { [x.target.key]: x.target.value } as Partial<MaterialFilters> }),
  }));
}

/** The MO filter, in the shared search box: applied on Enter, when the box is
 *  left, or at once when cleared. Keyed on the filter, so a pick made
 *  elsewhere (a bar, a reset) shows here. */
function MoBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  const apply = (v = text) => { if (v.trim() !== value) onChange(v.trim()); };
  const submit = (e: FormEvent) => { e.preventDefault(); apply(); };
  return (
    <form role="search" onSubmit={submit} onBlur={() => apply()} className="contents">
      <SearchBox value={text} onChange={(v) => { setText(v); if (!v) apply(""); }} placeholder="MO" />
    </form>
  );
}

// ---------------------------------------------------------------- the page body

export function FabAnalyticsView({ a, req, line }: { a: MaterialDashboardData; req: MaterialRequest; line: ProductLine }) {
  const router = useRouter();
  const href = useHref(req, line);
  const go = (over: Parameters<typeof materialQuery>[1]) => router.push(href(over), { scroll: false });

  if (a.sheetLines === 0) {
    return (
      <div className="bg-surface border rounded-xl">
        <EmptyState
          icon={Layers}
          title={`The ${LINE_LABEL[line]} material sheet is empty`}
          hint="Upload it on the Material tab and the dashboard fills in."
          action={<Link href={hrefWithLine("/material", line)} className="btn btn-secondary btn-sm">Open Material</Link>}
        />
      </div>
    );
  }

  const filtered = hasMaterialFilters(req.filters);
  const noRows = a.coverage.lines === 0;

  return (
    <div className="space-y-4">
      <DashGroup id="mat.strip" kind="stack" items={[
        { id: "mat.quality", node: (
      <QualityStrip a={a} line={line} />
        ) },
      ]} />

      {noRows ? (
        <div className="bg-surface border rounded-xl">
          <TableEmpty filtered title="No sheet line matches the filters" hint="Clear a filter to see the lines again." action={<Link href={href({ filters: EMPTY_MATERIAL_DASH_FILTERS })} className="btn btn-secondary btn-sm">Reset filters</Link>} />
        </div>
      ) : (
        <>
      <DashGroup id="mat.tiles" kind="stack" items={[
        { id: "mat.figures", node: (
      <Kpis a={a} href={href} />
        ) },
      ]} />

      <DashGroup id="mat.charts" kind="cards" from="lg" items={[
        { id: "mat.parts", span: 12, node: (
                    <ChartCard
                      title="Actual nesting vs BOM, by part"
                      about="Sheets the nesting took against the sheets the BOM calls for, on the SAME lines — the nested ones — so a part is never compared on all it needs against a part of its nesting. Click a part to narrow the page to it."
                      data={a.parts.map((p): TableRow => ({ Part: p.part, "Part code": p.partCode, "Lines compared": p.lines, "BOM sheets": p.bomSheets, "Actual sheets": p.actualSheets, "Difference": Math.round((p.actualSheets - p.bomSheets) * 10) / 10, "BOM t": kgToT(p.bomKg), "Actual t": kgToT(p.actualKg) }))}
                      table
                    >
                      {a.parts.length
                        ? <PartCompareChart parts={a.parts} onPick={(p) => go({ filters: { part: p } })} />
                        : <EmptyState compact icon={Layers} title="Nothing nested yet" hint="No line of the sheet carries an actual nesting figure, so there is nothing to compare with the BOM." />}
                    </ChartCard>
        ) },
        { id: "mat.breakdown", span: 6, node: (
                  <ChartCard
                    title={`BOM planned by ${MATERIAL_BREAKDOWN_LABEL[req.by].toLowerCase()}`}
                    about={`What the BOM calls for on the current sheet, by ${MATERIAL_BREAKDOWN_LABEL[req.by].toLowerCase()}, with the nested figure beside it in the table. Click a bar to filter to it.`}
                    data={a.breakdown.map((b): TableRow => ({
                      [MATERIAL_BREAKDOWN_LABEL[req.by]]: b.key,
                      "BOM sheets": b.bom.sheets, "BOM t": kgToT(b.bom.kg),
                      "Nested sheets": b.nested.sheets, "Nested t": kgToT(b.nested.kg),
                      "Sheets of unknown weight (BOM)": b.bom.unknownWeightSheets,
                    }))}
                    table
                    right={
                      <nav className="seg seg-sm" aria-label="Break down by">
                        {MATERIAL_BREAKDOWNS.map((b) => (
                          <Link key={b} href={href({ by: b })} scroll={false} aria-current={b === req.by ? "true" : undefined} className={`seg-icon ${b === req.by ? "on" : ""}`} title={`By ${MATERIAL_BREAKDOWN_LABEL[b].toLowerCase()}`} aria-label={`By ${MATERIAL_BREAKDOWN_LABEL[b].toLowerCase()}`}><BreakdownIcon by={b} /></Link>
                        ))}
                      </nav>
                    }
                  >
                    {a.breakdown.some((b) => b.bom.sheets > 0)
                      ? <BreakdownChart rows={a.breakdown} onPick={(_, row) => row.filter && go({ filters: row.filter })} />
                      : <EmptyState compact icon={Layers} title="Nothing planned" />}
                  </ChartCard>
        ) },
        { id: "mat.overrun", span: 6, node: (
                  <ChartCard
                    title="Most over the BOM"
                    about="The MOs whose nesting took the most sheets over their BOM, on their nested lines. Tonnes only where every line of the MO has a known weight. Click an MO to narrow the page to it."
                    data={a.overruns.map((o): TableRow => ({ MO: o.mo, SOI: o.soi, Part: o.part, Units: o.units, "BOM sheets": o.bomSheets, "Actual sheets": o.actualSheets, "Over, sheets": o.deltaSheets, "Over, t": o.deltaKg === null ? "unknown" : Number(tonnes(o.deltaKg)) }))}
                    table
                  >
                    {a.overruns.length
                      ? <OverrunChart rows={a.overruns} onPick={(mo) => go({ filters: { mo } })} />
                      : <EmptyState compact icon={Layers} title="No MO nested over its BOM" hint={a.nesting.nested.lines === 0 ? "Nothing on the sheet is nested yet." : undefined} />}
                  </ChartCard>
        ) },
        { id: "mat.detail", span: 12, node: (
      <DetailTable a={a} line={line} filtered={filtered} />
        ) },
      ]} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- data coverage

function Cover({ label, value, detail, tone }: { label: string; value: string; detail: React.ReactNode; tone: CoverageTone }) {
  const Icon = tone === "bad" ? CircleAlert : tone === "warn" ? AlertTriangle : Info;
  return (
    <div className="min-w-0 px-3 py-2 border-s first:border-s-0 max-sm:border-s-0 max-sm:border-t max-sm:first:border-t-0">
      <div className="text-xs font-bold text-muted flex items-center gap-1">
        {tone !== "ok" && <Icon size={12} className={tone === "bad" ? "text-bad-fg" : tone === "warn" ? "text-warn-fg" : "text-muted"} aria-hidden />}
        {label}
      </div>
      <div className={`text-lg font-semibold tabnum leading-tight ${tone === "bad" ? "text-bad-fg" : tone === "warn" ? "text-warn-fg" : ""}`}>{value}</div>
      <div className="text-xs text-muted">{detail}</div>
    </div>
  );
}

function QualityStrip({ a, line }: { a: MaterialDashboardData; line: ProductLine }) {
  const cov = a.coverage, v = a.versions;
  const { weightKnown, utilKnown, partial } = a.summary;
  const toneOf = coverageTone;
  const about = `How much of the dashboard the data covers, for the ${LINE_LABEL[line]}. Weight: the sheet's own, else size × thickness × density, else unknown. Utilization: share of nested weight with a known utilization. One copy of each MO is read: the living sheet, else the newest month that carries it.`;
  const ref = aiTargetRef({ kind: "figure", title: "Material data coverage", about });
  return (
    <section ref={ref} className="bg-surface border rounded-xl" aria-label="Data coverage">
      <div className="flex flex-wrap items-center gap-2 px-3 pt-2">
        <h2 className="text-sm font-bold"><ChartAbout title="Data coverage" about={about} /></h2>
        {partial ? <Badge tone="warning" icon={<AlertTriangle size={12} />}>Partial data</Badge> : <Badge tone="success">Complete</Badge>}
        <span className="ms-auto text-xs text-muted">
          Sheet updated {a.sheetUpdatedISO ? formatDate(a.sheetUpdatedISO.slice(0, 10)) : "—"}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3">
        <Cover label="Sheet weight known" value={pctOf(weightKnown)} tone={toneOf(weightKnown)}
          detail={<>{fmt(cov.weight.sheet)} from the sheet · {fmt(cov.weight.computed)} computed · {fmt(cov.weight.unknown)} unknown, of {fmt(cov.lines)} lines</>} />
        <Cover label="Utilization known" value={pctOf(utilKnown)} tone={toneOf(utilKnown)}
          detail={<>{t2(a.nesting.utilizationKg)} of {t2(a.nesting.nested.kg)} t nested · {fmt(cov.utilizationLines)} of {fmt(cov.nestedLines)} nested lines</>} />
        <Cover label="Sheet copies read" value={fmt(v.livingLines + v.archivedLines)} tone="muted"
          detail={<>{fmt(v.livingLines)} living{v.archivedLines ? ` · ${fmt(v.archivedLines)} from ${v.archivedMonths.join(", ")}` : ""}{v.skippedLines ? ` · ${fmt(v.skippedLines)} older copies left out` : ""}</>} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- the six tiles

function Tile({ href, title, children }: { href: string; title: string; children: React.ReactNode }) {
  return (
    <Link href={href} title={title} scroll className="flex min-w-0 rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--brand)] hover:[&>div]:border-[var(--border-strong)]">
      {children}
    </Link>
  );
}

function Kpis({ a, href }: { a: MaterialDashboardData; href: ReturnType<typeof useHref> }) {
  const n = a.nesting, sm = a.summary;
  const known = (w: { sheets: number; unknownWeightSheets: number }) => pctOf(share(w.sheets - w.unknownWeightSheets, w.sheets));
  const nestingHref = href({}, "#detail");
  const varShare = share(n.variance.kg, n.variance.bomKg);
  const tiles: { href: string; label: string; value: string; lines: string[]; about: string }[] = [
    {
      href: nestingHref, label: "BOM planned", value: `${t2(n.planned.kg)} t`,
      lines: [`${n1(n.planned.sheets)} sheets · ${fmt(n.planned.lines)} lines · ${fmt(n.planned.mos)} MOs`, `Weight known on ${known(n.planned)} of sheets`],
      about: `Units × BOM sheets per unit × one sheet's weight, over the current sheet's lines. Source: ${SOURCES}. Sheets of unknown weight are counted in sheets only.`,
    },
    {
      href: nestingHref, label: "Nested", value: `${t2(n.nested.kg)} t`,
      lines: [`${n1(n.nested.sheets)} sheets · ${fmt(n.nested.lines)} of ${fmt(n.planned.lines)} lines · ${fmt(n.nested.mos)} MOs`, `Nested on ${pctOf(share(n.nested.lines, n.planned.lines))} of lines`],
      about: `The actual nesting: the job's nested sheets (or actual per unit × units) × one sheet's weight, on the lines nested so far. Source: ${SOURCES}.`,
    },
    {
      href: nestingHref, label: "Nesting variance", value: `${signedTonnes(n.variance.kg)} t`,
      lines: [`${n.variance.sheets > 0 ? "+" : ""}${n1(n.variance.sheets)} sheets on ${fmt(n.variance.lines)} nested lines`, `${pctOf(varShare, 1)} of their BOM ${t2(n.variance.bomKg)} t`],
      about: "Nested − BOM on the SAME lines: only lines that have both an actual nesting and a BOM figure. Positive: the nesting took more steel than the BOM.",
    },
    {
      href: nestingHref, label: "Weighted utilization", value: pctOf(n.utilization, 1),
      lines: [n.utilization === null ? "No nested line has a utilization" : `On ${t2(n.utilizationKg)} of ${t2(n.nested.kg)} t nested`, `Known on ${pctOf(sm.utilKnown)} of nested weight`],
      about: "The nesting's average utilization weighted by each nested line's tonnes, over the lines whose utilization AND weight are known only. Lines without one are left out — never read as 100%.",
    },
  ];
  return (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
      {tiles.map((t) => (
        <Tile key={t.label} href={t.href} title={`${t.about}\n\nClick for the rows behind it.`}>
          <StatTile label={t.label} value={t.value} about={t.about}
            sub={<>{t.lines.map((s) => <span key={s} className="block truncate" title={s}>{s}</span>)}</>} />
        </Tile>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- the detail table

// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
const DETAIL_COLS: SheetCols<DetailRow> = {
  mo: (r) => r.mo,
  soi: (r) => r.soi,
  part: (r) => r.partName || r.partCode,
  material: (r) => r.material,
  thicknessMm: (r) => r.thicknessMm,
  sheetSize: (r) => r.sheetSize,
  units: (r) => r.units,
  bomSheets: (r) => r.bomSheets,
  actualSheets: (r) => r.actualSheets,
  deltaSheets: (r) => r.deltaSheets,
  sheetKg: (r) => r.sheetKg,
  utilization: { get: (r) => r.utilization, text: (v) => (v === null || v === undefined ? "" : pctOf(Number(v), 1)) },
  coverage: (r) => `W: ${r.weightSource === "sheet" ? "sheet" : r.weightSource === "computed" ? "calc" : "unknown"} · U: ${r.utilization === null ? "unknown" : "known"}`,
  rate: (r) => RATE_SOURCE_LABEL[r.rateSource],
};

/** The totals of the lines shown, counted as the server counts them: each
 *  MO once for its units, the nested lines only for Δ. */
function totalsOf(rows: readonly DetailRow[]): DetailTotals {
  const byMo = new Map<string, DetailRow[]>();
  for (const r of rows) if (r.mo) byMo.set(r.mo, [...(byMo.get(r.mo) ?? []), r]);
  const sum = (f: (r: DetailRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    lines: rows.length,
    mos: byMo.size,
    units: r1([...byMo.values()].reduce((n, ls) => n + Math.max(...ls.map((l) => l.units), 0), 0) + sum((r) => (r.mo ? 0 : r.units))),
    bomSheets: r1(sum((r) => r.bomSheets)),
    actualSheets: r1(sum((r) => r.actualSheets ?? 0)),
    deltaSheets: r1(sum((r) => r.deltaSheets ?? 0)),
  };
}

function DetailTable({ a, line, filtered }: { a: MaterialDashboardData; line: ProductLine; filtered: boolean }) {
  const sheet = useSheet(a.rows, DETAIL_COLS);
  // the totals cover every line the server counted; a filtered list adds up what it shows
  const T = useMemo(() => (sheet.filtered ? totalsOf(sheet.rows) : a.totals), [sheet.filtered, sheet.rows, a.totals]);
  return (
    <section id="detail" className="bg-surface border rounded-xl min-w-0 scroll-mt-24" data-ai-title="Material — detail by MO and part" data-ai-about="One row per MO × part × sheet spec — every line of the current sheet; the totals count each MO once.">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h2 className="font-bold leading-tight"><ChartAbout title="Detail by MO and part" about="One row per MO × part × sheet spec — every line of the current sheet; the totals count each MO once and add up to the tiles. Blank where a figure is unknown — never zero." /></h2>
        <span className="text-xs text-muted">
          {fmt(T.lines)} lines · {fmt(T.mos)} MOs{a.rowsTotal > a.rows.length ? ` · showing the first ${fmt(MAX_DETAIL_ROWS)} — narrow the filters, or ask the assistant for the Excel` : ""}
        </span>
        <Link href={hrefWithLine("/material", line)} className="ms-auto text-sm text-brand-ink font-semibold hover:underline no-print">Open the material sheet</Link>
      </div>
      {a.rows.length === 0 ? (
        <TableEmpty filtered={filtered} title="No sheet line" />
      ) : (
        <TableFrame className="max-h-[70vh]" sheet={sheet}>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <Th label="MO" col="mo" />
                <Th label="SOI" col="soi" />
                <Th label="Part" col="part" />
                <Th label="Material" col="material" />
                <Th label="Thk" unit="mm" num full="Thickness" col="thicknessMm" />
                <Th label="Size" col="sheetSize" />
                <Th label="Units" num full="Units of the MO" col="units" />
                <Th label="BOM" unit="sheets" num full="BOM sheets for the job" group="source" col="bomSheets" />
                <Th label="Actual" unit="sheets" num full="Actual nesting sheets for the job" hint="Blank until nested" group="source" col="actualSheets" />
                <Th label="Δ" unit="sheets" num full="Actual − BOM" hint="On nested lines only" group="computed" col="deltaSheets" />
                <Th label="Sheet" unit="kg" num full="One sheet's weight" hint="The sheet's own, else size × thickness × density" group="computed" col="sheetKg" />
                <Th label="Util." num full="Average utilization" group="source" col="utilization" />
                <Th label="Coverage" col="coverage" />
                <Th label="Rate" full="Source of the per-unit rate" col="rate" />
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((r) => (
                <tr key={r.key}>
                  <td className="px-2 whitespace-nowrap ltr font-semibold">
                    {r.mo ? <Link href={orderHref({ mo: r.mo, line: line })} className="hover:underline text-brand-ink" title="Open the order on the Plan Tracker">{r.mo}</Link> : <span className="text-muted" title={`Blank MO — covers BOM ${r.bom}`}>— · {r.bom}</span>}
                  </td>
                  <td className="px-2 whitespace-nowrap ltr text-muted">{r.soi || "—"}</td>
                  <td className="px-2 whitespace-nowrap" dir="auto">{r.partName || r.partCode || "—"}{r.partCode && r.partName ? <span className="text-muted ltr"> · {r.partCode}</span> : null}</td>
                  <td className="px-2 whitespace-nowrap" dir="auto">{r.material || "—"}</td>
                  <td className="px-2 text-right tabnum">{fmt(r.thicknessMm, 2)}</td>
                  <td className="px-2 whitespace-nowrap ltr">{r.sheetSize || "—"}{r.month ? <span className="ms-1"><Badge tone="neutral" title="Read from an older month's sheet — the living sheet does not carry this MO">{r.month}</Badge></span> : null}</td>
                  <td className="px-2 text-right tabnum">{n1(r.units)}</td>
                  <td className="px-2 text-right tabnum">{fmt(r.bomSheets, 2)}</td>
                  <td className="px-2 text-right tabnum">{r.actualSheets === null ? <span className="text-muted">—</span> : fmt(r.actualSheets, 2)}</td>
                  <td className={`px-2 text-right tabnum ${r.deltaSheets !== null && r.deltaSheets > 0 ? "text-bad-fg font-semibold" : ""}`}>{r.deltaSheets === null ? <span className="text-muted">—</span> : `${r.deltaSheets > 0 ? "+" : ""}${fmt(r.deltaSheets, 2)}`}</td>
                  <td className="px-2 text-right tabnum">{r.sheetKg === null ? <span className="text-warn-fg" title={WEIGHT_SOURCE_LABEL.unknown}>?</span> : fmt(r.sheetKg, 1)}</td>
                  <td className="px-2 text-right tabnum">{r.utilization === null ? <span className="text-muted">—</span> : pctOf(r.utilization, 1)}</td>
                  <td className="px-2 whitespace-nowrap text-xs">
                    <span className={r.weightSource === "unknown" ? "text-warn-fg" : "text-muted"} title={WEIGHT_SOURCE_LABEL[r.weightSource]}>W: {r.weightSource === "sheet" ? "sheet" : r.weightSource === "computed" ? "calc" : "unknown"}</span>
                    <span className="text-muted"> · </span>
                    <span className={r.utilization === null ? "text-warn-fg" : "text-muted"}>U: {r.utilization === null ? "unknown" : "known"}</span>
                  </td>
                  <td className="px-2 whitespace-nowrap text-xs">
                    {r.rateSource === "bom" ? <Badge tone="warning">{RATE_SOURCE_LABEL.bom}</Badge> : <span className="text-muted">{RATE_SOURCE_LABEL.actual}</span>}
                    <span className="text-muted tabnum"> · {fmt(r.ratePerUnit, 2)}/unit</span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="px-2" colSpan={6}>{sheet.filtered ? "Total of the rows shown" : "Total"} · {fmt(T.lines)} lines · {fmt(T.mos)} MOs</td>
                <td className="px-2 text-right tabnum" title="Each MO once">{n1(T.units)}</td>
                <td className="px-2 text-right tabnum">{n1(T.bomSheets)}</td>
                <td className="px-2 text-right tabnum">{n1(T.actualSheets)}</td>
                <td className="px-2 text-right tabnum" title="On nested lines only">{T.deltaSheets > 0 ? "+" : ""}{n1(T.deltaSheets)}</td>
                <td className="px-2" />
                <td className="px-2" />
                <td className="px-2" colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </TableFrame>
      )}
    </section>
  );
}
