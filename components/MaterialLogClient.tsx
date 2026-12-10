"use client";

import { memo, useCallback, useDeferredValue, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BrickWall, Layers, Trash2 } from "lucide-react";
import { FIELD_DP, formatDateTime, formatNumber, formatQty, formatShare } from "@/lib/domain/format";
import { MO_MATERIAL_ITEMS, materialTotals, type MaterialCodeTotal } from "@/lib/domain/moMaterial";
import { ITEM_PART } from "@/lib/domain/constants";
import type { SheetCols } from "@/lib/domain/sheet";
import type { MaterialLogEntry } from "@/lib/server/moMaterial";
import { removeMoMaterialEntryAction } from "@/app/tracker/materialActions";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { MoreRows, TableEmpty, TableFrame, Th, useConfirm, useRowLimit, useSheet } from "@/components/DataTable";
import { EmptyState, Kpi, KpiStrip, Switch } from "@/components/primitives";
import { MoMaterialWindow } from "@/components/MoMaterialPopup";
import { IconTag } from "@/components/Badge";
import { OrderLink } from "@/components/ui";
import { MATERIAL_LINE } from "@/lib/domain/lines";

// The MATERIAL tab: every quantity of an order's part closed, with the
// material it was closed with — kept as it was, whatever the order's figures
// per unit (the Plan Tracker's 🧱) become later — and, under
// Source, the entries typed by hand before those figures. "Entries" lists
// them, newest first; "By material" adds them up code by code against the
// BOM for the same units. A row's 🧱 opens the order's window; an old typed
// entry is removed from here (Material — remove an entry). Nothing is typed
// in this table itself.

export type MaterialLogView = "entries" | "codes";

const PERIODS = [
  { value: "", label: "All time", days: 0 },
  { value: "1", label: "Today", days: 1 },
  { value: "7", label: "Last 7 days", days: 7 },
  { value: "30", label: "Last 30 days", days: 30 },
  { value: "90", label: "Last 90 days", days: 90 },
] as const;

const partLabel = (item: string) => (item in ITEM_PART ? ITEM_PART[item as keyof typeof ITEM_PART].product : item);

/** Over the BOM by more than 10% reads red, more than 3% amber; under by more than 10% amber. */
export function varianceTone(v: number | null): string {
  if (v === null) return "text-muted";
  if (v > 0.1) return "text-bad-fg";
  if (v > 0.03 || v < -0.1) return "text-warn-fg";
  return "text-muted";
}
export const varianceText = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${formatShare(v, Math.abs(v) < 0.1 ? 1 : 0)}`);

const SOURCES = [
  { value: "closed", label: "Closed" },
  { value: "typed", label: "Typed by hand (before)" },
] as const;
/** The source the tab opens on — the closings; the old typed entries are a filter away. */
const DEFAULT_SOURCE = "closed";

const ENTRY_COLS: SheetCols<MaterialLogEntry> = {
  at: { get: (e) => e.atISO, text: (v) => (typeof v === "string" ? formatDateTime(v) : "") },
  mo: (e) => e.mo,
  project: (e) => [e.bom, e.soi].filter(Boolean).join(" · ") || null,
  part: (e) => partLabel(e.item),
  units: (e) => e.units,
  by: (e) => e.by,
};

const CODE_COLS: SheetCols<MaterialCodeTotal> = {
  code: (t) => t.code,
  name: (t) => t.name || null,
  entries: (t) => t.entries,
  actual: (t) => t.actual,
  bom: (t) => (t.bom > 0 ? t.bom : null),
  variance: (t) => t.variance,
};

/** What the search reads in an entry, built once a load rather than at every key. */
const haystack = (e: MaterialLogEntry) => [e.mo, e.closedMo ?? "", e.bom, e.soi ?? "", e.customer ?? "", e.by, e.note ?? "", partLabel(e.item), e.item, ...e.lines.flatMap((l) => [l.code, l.name])].join(" ").toLowerCase();

export function MaterialLogClient({ entries, truncated, view, views, canRemove }: {
  entries: MaterialLogEntry[];
  /** More entries than the tab loads: the oldest are left out. */
  truncated: boolean;
  view: MaterialLogView;
  /** The tab's view switch (ViewTabs), last in the bar. */
  views: React.ReactNode;
  /** Material — remove an entry: the row's bin. */
  canRemove: boolean;
}) {
  const router = useRouter();
  // the filters are in the address (lib/domain/filterAddress.ts): a link opens the list searched, Back undoes a pick
  const [q, setQ] = useSavedFilter("material.q");
  const [part, setPart] = useSavedFilter("material.part");
  const [by, setBy] = useSavedFilter("material.by");
  const [period, setPeriod] = useSavedFilter("material.period");
  const [removedRaw, setRemovedRaw] = useSavedFilter("material.removed");
  const removed = removedRaw === "1";
  const setRemoved = (on: boolean) => setRemovedRaw(on ? "1" : "");
  const [source, setSource] = useSavedFilter("material.source", DEFAULT_SOURCE);
  const [open, setOpen] = useState<{ mo: string; item: string } | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  const people = useMemo(() => [...new Set(entries.map((e) => e.by))].sort((a, b) => a.localeCompare(b)), [entries]);
  const parts = useMemo(() => MO_MATERIAL_ITEMS.filter((it) => entries.some((e) => e.item === it)), [entries]);

  // the list follows the search a beat behind the typing, so the box never stalls
  const needle = useDeferredValue(q.trim().toLowerCase());
  // what the search reads, built once a load — and only once someone searches
  const searching = needle !== "";
  const hay = useMemo(() => (searching ? new Map(entries.map((e) => [e.id, haystack(e)])) : null), [entries, searching]);
  const filtered = useMemo(() => {
    const words = needle ? needle.split(/\s+/) : [];
    const days = PERIODS.find((p) => p.value === period)?.days ?? 0;
    // the period counts whole days back from today, today included
    const since = days ? new Date(new Date().setHours(0, 0, 0, 0) - (days - 1) * 86_400_000).getTime() : 0;
    return entries.filter((e) =>
      (removed || !e.voided) &&
      (!source || e.source === source) &&
      (!part || e.item === part) &&
      (!by || e.by === by) &&
      (!since || Date.parse(e.atISO) >= since) &&
      (!hay || words.every((w) => hay.get(e.id)!.includes(w))));
  }, [entries, hay, needle, part, by, period, removed, source]);

  const live = useMemo(() => filtered.filter((e) => !e.voided), [filtered]);
  const totals = useMemo(() => materialTotals(live), [live]);
  const entrySheet = useSheet(filtered, ENTRY_COLS);
  const codeSheet = useSheet(totals, CODE_COLS);
  const page = useRowLimit(entrySheet.rows, 150);

  const hasActive = !!(q || part || by || period || removed || source !== DEFAULT_SOURCE);
  const reset = () => { setQ(""); setPart(""); setBy(""); setPeriod(""); setRemoved(false); setSource(DEFAULT_SOURCE); };

  const stats = useMemo(() => ({
    entries: live.length,
    orders: new Set(live.map((e) => e.mo)).size,
    codes: totals.length,
    offBom: totals.reduce((n, t) => n + t.offBom, 0),
    over: totals.filter((t) => t.variance !== null && t.variance > 0.1).length,
  }), [live, totals]);

  const exportRows = useMemo(() => view === "codes"
    ? codeSheet.rows.map((t) => ({ Code: t.code, Name: t.name, Entries: t.entries, Used: t.actual, "BOM for the same units": t.bom || "", "Used on those lines": t.actualVsBom || "", "Variance %": t.variance === null ? "" : Math.round(t.variance * 1000) / 10, "Lines off the BOM": t.offBom }))
    : entrySheet.rows.flatMap((e) => e.lines.map((l) => ({
        "Date & time": formatDateTime(e.atISO), MO: e.mo, BOM: e.bom, SOI: e.soi ?? "", Part: partLabel(e.item), Units: e.units,
        Code: l.code, Name: l.name, Used: l.actual, "BOM per unit": l.bomPerUnit || "", "BOM for the units": l.bomPerUnit ? Math.round(l.bomPerUnit * e.units * 1000) / 1000 : "",
        Source: e.source === "closed" ? "Closed" : "Typed", "Closed MO": e.closedMo ?? "",
        Typed: e.source === "closed" ? "" : e.mode === "total" ? "Total" : "Per unit", "Spread over": e.batchSize > 1 ? `${e.batchSize} MOs` : "", By: e.by, Removed: e.voided ? (e.voidedBy ?? "yes") : "", Note: e.note ?? "",
      }))), [view, codeSheet.rows, entrySheet.rows]);

  const openEntry = useCallback((e: MaterialLogEntry) => setOpen({ mo: e.mo, item: e.item }), []);
  async function remove(e: MaterialLogEntry) {
    const ok = await confirm({
      title: "Remove this entry?",
      body: "It stays in the list, struck through with your name.",
      items: [`${e.mo} · ${partLabel(e.item)} · ${formatQty(e.units)} units · ${formatDateTime(e.atISO)} by ${e.by}`],
      confirmLabel: "Remove entry",
      danger: true,
    });
    if (!ok) return;
    setError("");
    startTransition(async () => {
      const r = await removeMoMaterialEntryAction(e.id);
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  }

  const bar = (
    <FilterBar
      head={<SearchBox value={q} onChange={setQ} placeholder="Search MO / BOM / SOI / code / name…" wide />}
      actions={views}
      exportRows={{ rows: exportRows, sheetName: view === "codes" ? "By material" : "Entries" }}
      count={view === "codes" ? codeSheet.rows.length : entrySheet.rows.length}
      total={view === "codes" ? totals.length : entries.length}
      onReset={reset}
      hasActive={hasActive}
    >
      <FilterSelect label="Source" value={source} onChange={setSource} options={SOURCES.map((x) => ({ value: x.value, label: x.label }))} allLabel="Any source" />
      <FilterSelect label="Part" value={part} onChange={setPart} options={parts.map((it) => ({ value: it, label: partLabel(it) }))} />
      <FilterSelect label="Period" value={period} onChange={setPeriod} options={PERIODS.filter((p) => p.value).map((p) => ({ value: p.value, label: p.label }))} allLabel="All time" />
      <FilterSelect label="By" value={by} onChange={setBy} options={people.map((p) => ({ value: p, label: p }))} allLabel="Anyone" />
      <Switch on={removed} onChange={setRemoved} label="Show removed" size="sm" />
    </FilterBar>
  );

  return (
    <div className="space-y-3">
      {bar}
      {error && <p role="alert" className="text-sm text-bad-fg">{error}</p>}
      {truncated && <p className="text-xs text-muted">The newest {entries.length.toLocaleString("en-US")} entries are shown — the older ones are kept but not listed here.</p>}

      {entries.length > 0 && (
        <KpiStrip label="What the entries shown add up to">
          <Kpi label="Entries" value={stats.entries} sub={`on ${stats.orders} order${stats.orders === 1 ? "" : "s"}`} />
          <Kpi label="Materials" value={stats.codes} sub="codes used" />
          <Kpi label="Over the BOM" value={stats.over} sub="codes more than 10% over" tone={stats.over > 0 ? "text-bad-fg" : ""} />
          <Kpi label="Off the BOM" value={stats.offBom} sub="lines with no BOM figure" tone={stats.offBom > 0 ? "text-warn-fg" : ""} />
        </KpiStrip>
      )}

      <section className="bg-surface border rounded-xl overflow-hidden print-flow">
        {entries.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="Nothing closed yet"
            hint="Each quantity closed shows here with the material it was closed with."
          />
        ) : view === "codes" ? (
          totals.length === 0 ? (
            <TableEmpty title="No material matches these filters" hint="Change the filters above to see more." filtered action={<button type="button" className="btn btn-sm btn-secondary" onClick={reset}>Reset filters</button>} />
          ) : (
            <TableFrame sheet={codeSheet}>
              <table className="table-cards w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left">
                    <Th label="Code" col="code" />
                    <Th label="Name" col="name" />
                    <Th label="Entries" col="entries" num />
                    <Th label="Used" col="actual" num />
                    <Th label="BOM" col="bom" num full="The BOM's quantity for the units of the lines entered with a BOM figure" />
                    <Th label="vs BOM" col="variance" num full="What was used on those lines against the BOM, in %" />
                    <Th label="Off BOM" num full="Lines entered with no BOM figure — a material added off the BOM, or no BOM read" />
                  </tr>
                </thead>
                <tbody>
                  {codeSheet.rows.map((t) => (
                    <tr key={t.code}>
                      <td className="p-2 ltr font-semibold whitespace-nowrap">{t.code}</td>
                      <td className="p-2 text-muted">{t.name || "—"}</td>
                      <td className="p-2 text-right tabnum">{t.entries}</td>
                      <td className="p-2 text-right tabnum font-bold">{formatQty(t.actual)}</td>
                      <td className="p-2 text-right tabnum">{t.bom > 0 ? formatQty(t.bom) : <span className="text-muted">—</span>}</td>
                      <td className={`p-2 text-right tabnum font-semibold ${varianceTone(t.variance)}`}>{varianceText(t.variance)}</td>
                      <td className="p-2 text-right tabnum">{t.offBom > 0 ? <span className="text-warn-fg font-semibold">{t.offBom}</span> : <span className="text-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableFrame>
          )
        ) : filtered.length === 0 ? (
          <TableEmpty title="No entry matches these filters" hint={`${entries.length.toLocaleString("en-US")} entries are hidden by the filters above.`} filtered action={<button type="button" className="btn btn-sm btn-secondary" onClick={reset}>Reset filters</button>} />
        ) : (
          <>
          <TableFrame sheet={entrySheet}>
            <table className="row-groups w-full text-sm border-collapse">
              <thead>
                <tr className="text-left">
                  <Th label="Date & time" col="at" className="w-px" />
                  <Th label="MO" col="mo" className="w-px" />
                  <Th label="Project" col="project" full="BOM · SOI" className="w-px" />
                  <Th label="Part" col="part" className="w-px" />
                  <Th label="Units" col="units" num className="w-px" />
                  <Th label="Code" full="The material's code" />
                  <Th label="Material" full="The material's name" className="hidden min-[1440px]:table-cell" />
                  <Th label="Used" num full="What the units took of the material, in all" />
                  <Th label="Actual" unit="/ unit" num full="What one unit took: Used ÷ Units" />
                  <Th label="BOM" unit="/ unit" num full="What the BOM gives one unit" />
                  <Th label="vs BOM" num full="Actual against the BOM for the same units — red over by more than 10%, amber over by more than 3% or under by more than 10%" />
                  <Th label="By" col="by" className="w-px" />
                  <Th label={<span className="sr-only">Actions</span>} full="Actions" className="w-px" />
                </tr>
              </thead>
              {page.shown.map((e) => <EntryRows key={e.id} e={e} canRemove={canRemove} pending={pending} onOpen={openEntry} onRemove={remove} />)}
            </table>
          </TableFrame>
          <MoreRows limit={page} noun="entries" />
          </>
        )}
      </section>
      {open && <MoMaterialWindow mos={[open.mo]} items={[open.item]} label={open.mo} onClose={() => { setOpen(null); router.refresh(); }} />}
      {confirmDialog}
    </div>
  );
}

/** One entry: its own cells span the rows of its codes, one row a code —
 *  what the units took in all and a unit, against the BOM's for a unit. */
// Drawn again only when its entry, the right or the pending state change — not
// at every key typed in the search. onRemove may be an earlier render's: it
// reaches only setters and the router, which never change.
const EntryRows = memo(EntryRowsOf, (a, b) => a.e === b.e && a.canRemove === b.canRemove && a.pending === b.pending);

function EntryRowsOf({ e, canRemove, pending, onOpen, onRemove }: { e: MaterialLogEntry; canRemove: boolean; pending: boolean; onOpen: (e: MaterialLogEntry) => void; onRemove: (e: MaterialLogEntry) => void }) {
  const span = Math.max(1, e.lines.length);
  const head = (
    <>
      <td rowSpan={span} className="p-2 ltr tabnum whitespace-nowrap">{formatDateTime(e.atISO)}</td>
      {/* the MO, the BOM and the SOI each open the Plan Tracker searched for it */}
      <td rowSpan={span} className={`p-2 font-semibold whitespace-nowrap ${e.voided ? "line-through" : ""}`}><OrderLink mo={e.mo} line={MATERIAL_LINE} /></td>
      <td rowSpan={span} className="p-2 whitespace-nowrap">
        {e.bom ? <OrderLink bom={e.bom} line={MATERIAL_LINE} className="font-semibold" /> : <span className="font-semibold">—</span>}
        {e.soi && <span className="block text-xs text-muted ltr max-w-[14rem] truncate" title={e.customer ? `${e.soi} · ${e.customer}` : undefined}><OrderLink soi={e.soi} line={MATERIAL_LINE} />{e.customer ? ` · ${e.customer}` : ""}</span>}
      </td>
      <td rowSpan={span} className="p-2 whitespace-nowrap">{partLabel(e.item)}</td>
      <td rowSpan={span} className="p-2 text-right tabnum font-bold whitespace-nowrap">
        {formatQty(e.units)}
        {e.batchSize > 1 && <span className="block text-xs font-semibold text-muted" title="Typed once for the whole BOM and spread over its MOs in the plan's order">of {e.batchSize} MOs</span>}
      </td>
    </>
  );
  const tail = (
    <>
      <td rowSpan={span} className="p-2 text-xs whitespace-nowrap" title={e.source === "closed" ? `Closed${e.closedMo ? ` on ${e.closedMo}` : ""} — kept with the material it was closed with${e.note ? `: ${e.note}` : ""}` : e.mode === "total" ? "Typed as totals for the units" : "Typed per unit"}>
        <span className="font-semibold text-foreground">{e.by}</span>
        <span className="block text-muted">{e.source === "closed" ? <>closed{e.closedMo ? <> on <span className="ltr">{e.closedMo}</span></> : null}</> : `typed · ${e.mode === "total" ? "totals" : "per unit"}`}</span>
        {e.voided && <span className="block text-bad-fg font-semibold">Removed{e.voidedBy ? ` by ${e.voidedBy}` : ""}</span>}
      </td>
      <td rowSpan={span} className="p-2 whitespace-nowrap no-print">
        <span className="inline-flex items-center gap-1">
          <button type="button" className="icon-btn" onClick={() => onOpen(e)} aria-label={`Open the material of ${e.mo} ${partLabel(e.item)}`} title="Open the order's material — its BOM, its figures and what was closed"><BrickWall size={15} aria-hidden /></button>
          {canRemove && !e.voided && e.source === "typed" && (
            <button type="button" className="icon-btn icon-btn-danger" disabled={pending} onClick={() => onRemove(e)} aria-label={`Remove the entry of ${formatQty(e.units)} units on ${e.mo}`} title="Remove this entry">
              <Trash2 size={15} aria-hidden />
            </button>
          )}
        </span>
      </td>
    </>
  );
  // the note (an import's source line, or what was typed) stays off the
  // rows — hover a code for it; the search and the export still carry it
  const note = e.note ? `\n${e.note}` : "";
  return (
    <tbody className={e.voided ? "row-group-off" : undefined}>
      {e.lines.length === 0 ? (
        <tr>{head}<td colSpan={6} className="p-2 text-muted">No material on this entry</td>{tail}</tr>
      ) : e.lines.map((l, i) => {
        const bomForUnits = l.bomPerUnit * e.units;
        const v = l.bomPerUnit > 0 && e.units > 0 ? (l.actual - bomForUnits) / bomForUnits : null;
        return (
          <tr key={l.code}>
            {i === 0 && head}
            <td className="p-2 ltr font-semibold whitespace-nowrap" title={`${l.name || l.code}${note}`}>{l.code}</td>
            <td className="p-2 text-muted max-w-[18rem] truncate hidden min-[1440px]:table-cell" title={l.name || undefined}>{l.name || "—"}</td>
            <td className="p-2 text-right tabnum font-bold whitespace-nowrap">{formatQty(l.actual)}</td>
            <td className="p-2 text-right tabnum whitespace-nowrap">{e.units > 0 ? formatNumber(l.actual / e.units, FIELD_DP.factor) : "—"}</td>
            <td className="p-2 text-right tabnum whitespace-nowrap">{l.bomPerUnit > 0 ? formatNumber(l.bomPerUnit, FIELD_DP.factor) : <span className="text-muted">—</span>}</td>
            <td className="p-2 text-right tabnum whitespace-nowrap">
              {v !== null ? <span className={`font-semibold ${varianceTone(v)}`}>{varianceText(v)}</span> : <IconTag kind="offBom" tone="warning" />}
            </td>
            {i === 0 && tail}
          </tr>
        );
      })}
    </tbody>
  );
}
