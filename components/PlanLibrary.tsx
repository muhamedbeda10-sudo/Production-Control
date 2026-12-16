"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useHrefWith } from "@/components/useSetParam";
import { LinePicker } from "@/components/LinePicker";
import dynamic from "next/dynamic";
import { FileSpreadsheet, FileText, History, Info, ListTree, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, IconButton, Note, Tabs, type TabItem } from "@/components/primitives";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { ColTh, EmptyRow, TableFrame, useSheet } from "@/components/DataTable";
import { PaperPanel, usePaperPanel, type PaperSet } from "@/components/PaperPanel";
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

export function PlanLibrary({ table, first, content, canRead, canEdit, mapLines, mapLine, mapModel, gap, gapLine, partsGaps, hours }: {
  table: TableTab;
  /** The shift hours and days off (Factory settings › Shift hours), for whoever may set them; null: no such tab. */
  hours: ShiftHours | null;
  /** The Gaps tab's sub-tab, the line its parts check reads and that check (null: not open, or not loaded). */
  gap: GapTab;
  gapLine: ProductLine;
  partsGaps: { boms: number; gaps: PartsGap[] } | null;
  first: LibraryView | null;
  /** The rows that are the content of `first`'s rows (a form's codes), shown in a row's panel; null: none. */
  content: LibraryView | null;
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
      ) : first && <LibraryTable key={`${first.table}:${first.model ?? ""}`} view={first} content={content} busy={busy} canEdit={canEdit} onModel={(m) => go({ model: m || null })} onSaved={() => router.refresh()} />}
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

type LibraryTableProps = { view: LibraryView; content?: LibraryView | null; busy: boolean; canEdit: boolean; onModel: (m: string) => void; onSaved: () => void };

/** A table that keeps files or content (Setup › Forms, Beda 16-12) opens a row in the paper panel beside the rows, as
 *  the Log's papers: its content (a form's codes), its other cells, then its files (PDF and Excel, named by the row so
 *  a download reads "MB painting rev 3.xlsx"). Read only there: a form changes by asking Claude, who makes it again. */
function LibraryTable(props: LibraryTableProps) {
  const { view, content } = props;
  const spec = libTable(view.table)!;
  const shownCols = useMemo(() => view.columns.map((_, i) => i).filter((i) => !spec.shown || spec.shown.includes(spec.columns[i].field)), [view.columns, spec]);
  const papers = useMemo(() => {
    if (!spec.files && !spec.content) return {};
    const hidden = spec.shown ? view.columns.map((c, i) => [c, i] as const).filter(([, i]) => !spec.shown!.includes(spec.columns[i].field)) : [];
    return Object.fromEntries(view.rows.map((r): [number, PaperSet] => [Number(r.key), {
      files: (r.files ?? []).map((f) => ({ name: f.name, url: f.url, size: f.size })), title: r.cells[0],
      // under the title: the list's other cells (a form: its line and rev)
      by: shownCols.slice(1).map((i) => r.cells[i]).filter(Boolean).join(" · ") || null,
      pages: [
        ...(content && spec.content ? [{ key: "content", name: "Content", icon: <ListTree size={14} aria-hidden />,
          body: <RowContent view={content} by={spec.content.by} owner={r.cells[0]} /> }] : []),
        ...(hidden.length ? [{ key: "details", name: "Details", icon: <Info size={14} aria-hidden />,
          body: <RowDetails view={view} row={r} cols={hidden.map(([, i]) => i)} /> }] : []),
      ],
    }]));
  }, [view, content, spec, shownCols]);
  if (!spec.files && !spec.content) return <LibraryRows {...props} shownCols={shownCols} />;
  return <PaperPanel papers={papers} keepTurn={false}><LibraryRows {...props} shownCols={shownCols} /></PaperPanel>;
}

/** A row's content (a form's codes): the content table's rows of this row. */
function RowContent({ view, by, owner }: { view: LibraryView; by: string; owner: string }) {
  const spec = libTable(view.table)!;
  const byAt = spec.columns.findIndex((c) => c.field === by);
  const rows = view.rows.filter((r) => r.cells[byAt] === owner);
  const cols = view.columns.map((c, i) => [c, i] as const).filter(([, i]) => i !== byAt);
  return (
    <div className="space-y-2 p-2">
      <p className="text-xs text-muted">{rows.length} line{rows.length === 1 ? "" : "s"} printed on the form</p>
      <TableFrame card enlarge={false} className="overflow-x-auto"><table className="erp-table grid-lines log-table w-full border-collapse text-xs">
        <thead><tr>{cols.map(([c]) => <th key={c.header}>{c.header}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <EmptyRow span={cols.length}>No codes on this form yet.</EmptyRow>}
          {rows.map((r) => (
            <tr key={r.key}>{cols.map(([c, i]) => <LibCell key={c.header} col={c} value={r.cells[i]} />)}</tr>
          ))}
        </tbody>
      </table></TableFrame>
    </div>
  );
}

/** A row's cells the list does not show (a form's department, stage, machines…). */
function RowDetails({ view, row, cols }: { view: LibraryView; row: LibraryRowView; cols: number[] }) {
  return (
    <div className="space-y-2 p-2">
      <TableFrame card enlarge={false}><table className="erp-table grid-lines log-table w-full border-collapse text-xs">
        <tbody>
          {cols.map((i) => (
            <tr key={i}><th className="text-left w-40">{view.columns[i].header}</th>
              <LibCell col={view.columns[i]} value={row.cells[i]} wrap /></tr>
          ))}
        </tbody>
      </table></TableFrame>
    </div>
  );
}

function LibraryRows({ view, shownCols, busy, canEdit, onModel, onSaved }: LibraryTableProps & {
  /** The list's columns, by index (a form: its name, line and rev; the rest in its panel). */ shownCols: number[] }) {
  const [done, setDone] = useState("");
  const { shown: paperShown, open: openPaper } = usePaperPanel();
  const [change, setChange] = useState<RowChange | null>(null);
  const [historyOf, setHistoryOf] = useState<{ key: string; title: string } | null>(null);
  const spec = libTable(view.table)!, byModel = spec.byModel;
  const panel = !!(spec.files || spec.content);
  const hasFiles = !!spec.files;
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
              {shownCols.map((i) => <Fragment key={view.columns[i].header}><ColTh col={String(i)} name={view.columns[i].header} />{i === 0 && hasFiles && <th>Files</th>}</Fragment>)}
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={shownCols.length + (hasFiles ? 2 : 1)}>{view.rows.length ? "No row matches the search." : "No rows."}</EmptyRow>}
            {sheet.rows.map((r) => (
              <tr key={r.key} className={panel ? `cursor-pointer${paperShown === Number(r.key) ? " paper-shown" : ""}` : undefined}
                onClick={panel ? () => openPaper(Number(r.key), 0) : undefined}>
                {shownCols.map((i) => (
                  <Fragment key={i}>
                    <LibCell col={view.columns[i]} value={r.cells[i]} />
                    {i === 0 && hasFiles && (
                      <td className="text-center whitespace-nowrap">
                        {/* the printable form and its Excel copy, opened in the panel beside the rows (Download there) */}
                        {r.files?.length
                          ? r.files.map((f, j) => <button key={f.label} type="button" className="btn btn-ghost btn-sm" title={`Open ${f.name}`}
                              onClick={(e) => { e.stopPropagation(); openPaper(Number(r.key), j, { file: j, top: 0, bottom: 1 }); }}>{f.label === "Excel" ? <FileSpreadsheet size={14} aria-hidden /> : <FileText size={14} aria-hidden />} {f.label}</button>)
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

/** A cell of the library's table as written (a long text whole on hover, or on its lines in a panel). */
function LibCell({ col, value, wrap = false }: { col: LibraryView["columns"][number]; value: string; /** the whole text on its lines (a panel's details) */ wrap?: boolean }) {
  return (
    <td className={col.kind === "text" ? (wrap ? "log-wrap" : "max-w-72 truncate") : "tabnum"} title={!wrap && value.length > 40 ? value : undefined}>
      {value || <span className="text-muted">—</span>}
    </td>
  );
}
