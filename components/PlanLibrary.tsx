"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useHrefWith } from "@/components/useSetParam";
import { LinePicker } from "@/components/LinePicker";
import dynamic from "next/dynamic";
import { FileSpreadsheet, FileText, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, IconButton, Note, Tabs, type TabItem } from "@/components/primitives";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { ColTh, EmptyRow, TableFrame, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { Badge } from "@/components/Badge";
import type { RowChange } from "@/components/PlanLibraryRowModal";
import { LIB_TABLES, groupOf, libTable, type LibGroup, type LibTableId } from "@/lib/domain/planLibrary";
import type { ShiftHours } from "@/lib/domain/shifts";
import { ShiftHoursForm } from "@/components/ShiftHoursForm";
import { GAP_TABS, type GapTab } from "@/lib/domain/gaps";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { LibraryRowView, LibraryView } from "@/lib/server/planLibrary";
import type { PartsGap } from "@/lib/tracking/bomPartsCheck";

// Admin › Planning library (ADR 0043, #418): the BoM tables, the parts maps (their own right) and the gaps (the models
// and cut parts left the app 15-12, #848; the cutting planner keeps its own copy, ADR 0110), read by whoever sees the
// Planning library; with the planLibrary.edit key a row is added, changed or deleted: the form, then the review (each
// cell old -> new), then Confirm, kept in Change history. The factory's settings the engine reads (ADR 0083: departments and their papers, the machines (ADR 0114), dated targets,
// components, MTR items, paper BoM corrections) are a second group of tables, changed the same way. Gaps is the one
// tab of what a parts map lacks (#714): the parts check of a line's active BoMs and the temporary maps, each a sub-tab; every other screen counts them and links here.

const RowModal = dynamic(() => import("@/components/PlanLibraryRowModal").then((m) => m.RowModal));
const HistoryModal = dynamic(() => import("@/components/HistoryModal").then((m) => m.HistoryModal));
const PartsMaps = dynamic(() => import("@/components/report/PartsMaps").then((m) => m.PartsMaps), {
  loading: () => <p className="text-sm text-muted" role="status">Reading the parts maps…</p>,
});

type TableTab = LibTableId | "maps" | "hours";

export function PlanLibrary({ table, first, canRead, canEdit, mapLines, mapLine, mapModel, gap, gapLine, partsGaps, hours }: {
  table: TableTab;
  /** The shift hours and days off (Factory settings › Shift hours), for whoever may set them; null: no such tab. */
  hours: ShiftHours | null;
  /** The Gaps tab's sub-tab, the line its parts check reads and that check (null: not open, or not loaded). */
  gap: GapTab;
  gapLine: ProductLine;
  partsGaps: { boms: number; gaps: PartsGap[] } | null;
  first: LibraryView | null;
  /** Sees the library's tables (Planning); without it, the parts maps alone. */
  canRead: boolean;
  canEdit: boolean;
  mapLines: readonly ProductLine[];
  mapLine: ProductLine;
  mapModel: string | null;
}) {
  const router = useRouter(), hrefWith = useHrefWith();
  const [busy, start] = useTransition();
  /** The address holds what is shown (table, model, line, BoM): the page reads it again. */
  const go = (q: Record<string, string | null>) => start(() => router.replace(hrefWith(q), { scroll: false }));
  // two groups: the BoM tables (the parts maps first, then the gaps) and the factory's settings
  const spec = libTable(table), group: LibGroup = table === "hours" ? "settings" : spec ? groupOf(spec) : "bom";
  // ONE row of tabs (Beda 15-12: no stacked rows): the group is the menu entry (Planning library / Factory settings,
  // lib/domain/appNav), and the Gaps' two sub-tabs are tabs of the row
  const tabs: TabItem[] = group === "bom" ? [
    ...(mapLines.length ? [{ id: "maps", label: "Parts maps" }] : []),
    ...(canRead ? GAP_TABS.map((g) => ({ id: `gaps:${g.id}`, label: g.id === "maps" ? "Map gaps" : g.label })) : []),
  ] : [
    ...(canRead ? LIB_TABLES : []).filter((s) => groupOf(s) === group).map((s) => ({ id: s.id, label: s.title })),
    ...(hours && group === "settings" ? [{ id: "hours", label: "Shift hours" }] : []),
  ];
  const groupTitle = group === "settings" ? "Factory settings" : group === "forms" ? "Forms" : "Planning library";
  const tabOn = table === "gaps" ? `gaps:${gap}` : table;
  const pickTab = (id: string) => {
    const [t, g] = id.split(":");
    go({ table: t, gap: g ?? null, model: null, line: null, bom: null, q: null, kind: null });
  };
  const linePick = mapLines.length > 1 && <LinePicker mode="filter" all={false} lines={mapLines} value={mapLine} onChange={(l) => go({ line: l || null, bom: null })} />;
  return (
    <div className="space-y-3">
      <h1 className="sr-only">{groupTitle}</h1>
      {tabs.length > 1 && <Tabs label={groupTitle} items={tabs} value={tabOn} onChange={pickTab} />}
      {table === "maps" ? (
        <PartsMaps key={`${mapLine}:${mapModel ?? ""}`} line={mapLine} initialModel={mapModel ?? ""} head={linePick} />
      ) : table === "hours" && hours ? (
        <ShiftHoursForm short={hours.short} long={hours.long} overtime={hours.overtime} nightOvertime={hours.nightOvertime} offDays={hours.offDays} />
      ) : table === "gaps" && gap === "maps" ? (
        <MapGaps line={gapLine} found={partsGaps} busy={busy} onLine={(l) => go({ line: l })} />
      ) : first && <LibraryTable key={`${first.table}:${first.model ?? ""}`} view={first} busy={busy} canEdit={canEdit} onModel={(m) => go({ model: m || null })} onSaved={() => router.refresh()} />}
    </div>
  );
}

/** Gaps › Parts maps: the parts check of one line's active BoMs, critical first, each with the screen that fixes it. */
/** The gaps' heads sort and filter (Beda 15-12: every table filters from its column heads). */
export const GAP_COLS: SheetCols<PartsGap> = { severity: (g) => (g.critical ? "Critical" : "Review"), map: (g) => g.map, kind: (g) => g.label, what: (g) => g.what, fix: (g) => g.fix };

function MapGaps({ line, found, busy, onLine }: { line: ProductLine; found: { boms: number; gaps: PartsGap[] } | null; busy: boolean; onLine: (l: ProductLine) => void }) {
  const [q, setQ] = useSavedFilter("library.q");
  const [kind, setKind] = useSavedFilter("library.kind");
  const all = useMemo(() => found?.gaps ?? [], [found]);
  const kinds = useMemo(() => [...new Set(all.map((g) => g.label))].map((k) => ({ value: k, label: k })), [all]);
  const narrowed = useMemo(() => {
    const words = q.trim().toLowerCase();
    return all.filter((g) => (!kind || g.label === kind) && (!words || [g.map ?? "", g.what, g.fix].some((t) => t.toLowerCase().includes(words))));
  }, [all, q, kind]);
  const sheet = useSheet(narrowed, GAP_COLS, "library.gaps");
  const rows = sheet.rows;
  return (
    <section className="space-y-2" aria-busy={busy}>
      <FilterBar count={rows.length} total={all.length} onReset={() => { setQ(""); setKind(""); }} hasActive={!!q || !!kind}
        last={<span className="text-xs text-muted whitespace-nowrap" title="The active BoMs: an open MO on the plans or the weekly sheet in force, checked now">{found ? `${found.boms} active BoM${found.boms === 1 ? "" : "s"}` : "Papers not loaded"}</span>}
        head={<><LinePicker mode="filter" all={false} lines={PRODUCT_LINES} value={line} onChange={(l) => l && onLine(l)} /><SearchBox value={q} onChange={setQ} placeholder="BoM, part or fix…" /></>}>
        <FilterSelect label="Kind" value={kind} onChange={setKind} options={kinds} />
      </FilterBar>
      <TableFrame card className="max-h-[70vh] overflow-auto" sheet={sheet}>
        <table className="erp-table grid-lines log-table w-full border-collapse">
          <thead className="sticky top-0 z-10">
            <tr><ColTh col="severity" name="Severity" /><ColTh col="map" name="BoM / map" /><ColTh col="kind" name="Kind" /><ColTh col="what" name="What" /><ColTh col="fix" name="Fix" /><th><span className="sr-only">Open</span></th></tr>
          </thead>
          <tbody>
            {narrowed.length === 0 && <EmptyRow span={6}>{all.length ? "No gap matches the filters." : "No gaps: every active BoM has a full map."}</EmptyRow>}
            {rows.map((g, i) => (
              <tr key={i}>
                <td><Badge tone={g.critical ? "danger" : "warning"}>{g.critical ? "Critical" : "Review"}</Badge></td>
                <td className="log-code">{g.map ?? "—"}</td>
                <td>{g.label}</td>
                <td className="log-wrap">{g.what}</td>
                <td className="log-wrap text-muted">{g.fix}</td>
                <td><Link prefetch={false} className="btn btn-ghost btn-sm" href={g.href}>Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </section>
  );
}

function LibraryTable({ view, busy, canEdit, onModel, onSaved }: { view: LibraryView; busy: boolean; canEdit: boolean; onModel: (m: string) => void; onSaved: () => void }) {
  const [done, setDone] = useState("");
  const [change, setChange] = useState<RowChange | null>(null);
  const [historyOf, setHistoryOf] = useState<{ key: string; title: string } | null>(null);
  const spec = libTable(view.table)!, byModel = spec.byModel;
  // a table picked by one of its columns (Routing: its plan line), on the rows the server sent
  const pickAt = spec.pickBy ? spec.columns.findIndex((c) => c.field === spec.pickBy) : -1;
  const [pick, setPick] = useSavedFilter("library.pick");
  const keyAt = view.keyHeader ? view.columns.findIndex((c) => c.header === view.keyHeader) : -1;

  const saved = (what: string) => { setChange(null); setDone(what); onSaved(); };
  const nameOf = (r: LibraryRowView) => (keyAt >= 0 ? r.cells[keyAt] : `row ${r.key}`);
  // the search narrows the rows the server sent (the model's, or all): any cell holding the words
  const [q, setQ] = useSavedFilter("library.q");
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase();
    const picked = pickAt >= 0 && pick ? view.rows.filter((r) => r.cells[pickAt] === pick) : view.rows;
    return words ? picked.filter((r) => r.cells.some((c) => c.toLowerCase().includes(words))) : picked;
  }, [view.rows, q, pick, pickAt]);
  const modelFilter = !!byModel && !!view.model;
  // every head sorts and filters its column (Beda 15-12)
  const cols = useMemo<SheetCols<LibraryRowView>>(() => Object.fromEntries(view.columns.map((c, i) => [String(i), c.kind === "text" || c.kind === "date" ? (r: LibraryRowView) => r.cells[i] : (r: LibraryRowView) => (r.cells[i] === "" || Number.isNaN(Number(r.cells[i])) ? r.cells[i] : Number(r.cells[i]))])), [view.columns]);
  const sheet = useSheet(rows, cols);
  const modelOptions = useMemo(() => view.models.map((m) => ({ value: m, label: m })), [view.models]);

  return (
    <section className="space-y-2" aria-busy={busy}>
      <FilterBar
        count={rows.length}
        total={view.total}
        onReset={() => { setQ(""); setPick(""); if (modelFilter) onModel(""); }}
        hasActive={!!q || (pickAt >= 0 && !!pick) || modelFilter}
        head={<SearchBox value={q} onChange={setQ} placeholder={`Search ${view.title}…`} />}
        actions={<>
          {canEdit && <Button variant="primary" size="sm" icon={Plus} onClick={() => { setDone(""); setChange({ kind: "add" }); }}>Add a row</Button>}
        </>}
      >
        {pickAt >= 0 && (
          <FilterSelect label={view.columns[pickAt].header} value={pick} onChange={setPick}
            options={(view.columns[pickAt].oneOf ?? [...new Set(view.rows.map((r) => r.cells[pickAt]))]).map((o) => ({ value: o, label: o }))} allLabel="All" />
        )}
        {byModel && (
          <FilterSelect label="Model" value={view.model ?? ""} onChange={onModel} options={modelOptions}
            allLabel="All models" />
        )}
      </FilterBar>
      {done && <Note msg={{ ok: true, text: done }} />}
      <TableFrame card className="max-h-[70vh] overflow-auto" sheet={sheet}>
        <table className="erp-table grid-lines log-table w-full border-collapse">
          <thead className="sticky top-0 z-10">
            <tr>
              {/* the kept files (a form's PDF and Excel copy) right after the row's name, where the eye starts */}
              {view.columns.map((c, i) => <Fragment key={c.header}><ColTh col={String(i)} name={c.header} />{i === 0 && spec.files && <th>Files</th>}</Fragment>)}
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={view.columns.length + (spec.files ? 2 : 1)}>{view.rows.length ? "No row matches the search." : "No rows."}</EmptyRow>}
            {sheet.rows.map((r) => (
              <tr key={r.key}>
                {r.cells.map((v, i) => (
                  <Fragment key={i}>
                    <td className={view.columns[i].kind === "text" ? "max-w-72 truncate" : "tabnum"} title={v.length > 40 ? v : undefined}>
                      {v || <span className="text-muted">—</span>}
                    </td>
                    {i === 0 && spec.files && (
                      <td className="text-center whitespace-nowrap">
                        {/* the printable form (the browser's PDF viewer prints or downloads it) and its Excel copy */}
                        {r.files?.length
                          ? r.files.map((f) => <a key={f.label} className="btn btn-ghost btn-sm" href={f.url} target="_blank" rel="noopener" title={`Open ${f.name} to print or download`}>{f.label === "Excel" ? <FileSpreadsheet size={14} aria-hidden /> : <FileText size={14} aria-hidden />} {f.label}</a>)
                          : <span className="text-muted">—</span>}
                      </td>
                    )}
                  </Fragment>
                ))}
                <td>
                  <span className="inline-flex items-center gap-0.5">
                    <IconButton icon={History} title="History" label={`History of ${nameOf(r)}`} onClick={() => setHistoryOf({ key: r.key, title: `${view.title} · ${nameOf(r)}` })} />
                    {canEdit && <IconButton icon={Pencil} title="Edit" label={`Edit ${nameOf(r)}`} onClick={() => { setDone(""); setChange({ kind: "edit", row: r }); }} />}
                    {canEdit && <IconButton icon={Trash2} danger title="Delete" label={`Delete ${nameOf(r)}`} onClick={() => { setDone(""); setChange({ kind: "delete", row: r }); }} />}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      {change && <RowModal view={view} change={change} onClose={() => setChange(null)} onSaved={saved} />}
      {historyOf && <HistoryModal title={historyOf.title} query={`table=${libTable(view.table)!.model}&id=${encodeURIComponent(historyOf.key)}`} onClose={() => setHistoryOf(null)} />}
    </section>
  );
}
