"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useHrefWith } from "@/components/useSetParam";
import { LinePicker } from "@/components/LinePicker";
import dynamic from "next/dynamic";
import { AlertTriangle, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, IconButton, Note, Segmented, Tabs, type TabItem } from "@/components/primitives";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { EmptyRow, TableFrame } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import type { RowChange } from "@/components/PlanLibraryRowModal";
import { LIB_TABLES, groupOf, libTable, type LibGroup, type LibTableId } from "@/lib/domain/planLibrary";
import { GAP_TABS, type GapTab } from "@/lib/domain/gaps";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { LibraryRowView, LibraryView } from "@/lib/server/planLibrary";
import type { PartsGap } from "@/lib/tracking/bomPartsCheck";

// Admin › Planning library (ADR 0043, #418): the tables every plan is built from, one at a time, read by whoever sees
// Planning; with the planLibrary.edit key a row is added, changed or deleted: the form, then the review (each cell old
// -> new), then Confirm, kept in Change history. The parts maps sit beside the cut parts, with their own right. The
// factory's settings the engine reads (ADR 0083: departments and their papers, paper machine names, line targets,
// components, MTR items, paper BoM corrections) are a second group of tables, changed the same way. Gaps is the one
// tab of what a parts map or the library lacks (#714): the parts check of a line's active BoMs, the temporary maps and
// the library's kept gaps, each a sub-tab; every other screen counts them and links here.

const RowModal = dynamic(() => import("@/components/PlanLibraryRowModal").then((m) => m.RowModal));
const HistoryModal = dynamic(() => import("@/components/HistoryModal").then((m) => m.HistoryModal));
const PartsMaps = dynamic(() => import("@/components/report/PartsMaps").then((m) => m.PartsMaps), {
  loading: () => <p className="text-sm text-muted" role="status">Reading the parts maps…</p>,
});

type TableTab = LibTableId | "maps";

export function PlanLibrary({ table, first, canRead, canEdit, mapLines, mapLine, mapModel, gap, gapLine, partsGaps }: {
  table: TableTab;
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
  // two groups: the planner's tables (the parts maps beside the cut parts they link to, #391) and the factory's settings
  const spec = libTable(table), group: LibGroup = spec ? groupOf(spec) : "planner";
  const tabs: TabItem[] = (canRead ? LIB_TABLES : []).filter((s) => groupOf(s) === group).flatMap((s) => [
    { id: s.id, label: s.title },
    ...(s.id === "parts" && mapLines.length ? [{ id: "maps", label: "Parts maps" }] : []),
  ]);
  if (!canRead && mapLines.length) tabs.push({ id: "maps", label: "Parts maps" });
  return (
    <div className="space-y-3">
      <h1 className="sr-only">Planning library</h1>
      {canRead && (
        <Segmented<LibGroup> label="Tables" value={group} onChange={(g) => go({ table: LIB_TABLES.find((s) => groupOf(s) === g)!.id, model: null, line: null, bom: null, q: null })}
          options={[{ value: "planner", label: "Planner tables" }, { value: "settings", label: "Factory settings" }]} />
      )}
      {group === "settings" && <p className="text-sm text-muted">What the engine reads to count and check the papers (once the sheet&apos;s Lists tab). A change counts on the next figures.</p>}
      <Tabs label="Library tables" items={tabs} value={table} onChange={(id) => go({ table: id, model: null, line: null, bom: null, q: null, gap: null, kind: null })} />
      {table === "gaps" && <Tabs label="Gaps" items={[...GAP_TABS]} value={gap} onChange={(id) => go({ gap: id, model: null, line: null, q: null, kind: null })} />}
      {table === "maps" ? (
        <section className="space-y-2">
          {mapLines.length > 1 && (
            <LinePicker mode="filter" all={false} lines={mapLines} value={mapLine} onChange={(l) => go({ line: l || null, bom: null })} />
          )}
          <PartsMaps key={`${mapLine}:${mapModel ?? ""}`} line={mapLine} initialModel={mapModel ?? ""} />
        </section>
      ) : table === "gaps" && gap === "maps" ? (
        <MapGaps line={gapLine} found={partsGaps} busy={busy} onLine={(l) => go({ line: l })} />
      ) : first && <LibraryTable key={`${first.table}:${first.model ?? ""}`} view={first} busy={busy} canEdit={canEdit} onModel={(m) => go({ model: m || null })} onSaved={() => router.refresh()} />}
    </div>
  );
}

/** Gaps › Parts maps: the parts check of one line's active BoMs, critical first, each with the screen that fixes it. */
function MapGaps({ line, found, busy, onLine }: { line: ProductLine; found: { boms: number; gaps: PartsGap[] } | null; busy: boolean; onLine: (l: ProductLine) => void }) {
  const [q, setQ] = useSavedFilter("library.q");
  const [kind, setKind] = useSavedFilter("library.kind");
  const all = useMemo(() => found?.gaps ?? [], [found]);
  const kinds = useMemo(() => [...new Set(all.map((g) => g.label))].map((k) => ({ value: k, label: k })), [all]);
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase();
    return all.filter((g) => (!kind || g.label === kind) && (!words || [g.map ?? "", g.what, g.fix].some((t) => t.toLowerCase().includes(words))));
  }, [all, q, kind]);
  return (
    <section className="space-y-2" aria-busy={busy}>
      <FilterBar count={rows.length} total={all.length} onReset={() => { setQ(""); setKind(""); }} hasActive={!!q || !!kind}
        head={<><LinePicker mode="filter" all={false} lines={PRODUCT_LINES} value={line} onChange={(l) => l && onLine(l)} /><SearchBox value={q} onChange={setQ} placeholder="BoM, part or fix…" /></>}>
        <FilterSelect label="Kind" value={kind} onChange={setKind} options={kinds} />
      </FilterBar>
      <p className="text-sm text-muted">
        {found ? `${found.boms} active BoM${found.boms === 1 ? "" : "s"} checked (an open MO on the plans or the weekly sheet in force), now.` : "The papers are not loaded yet: nothing to check."}
      </p>
      <TableFrame card className="max-h-[70vh] overflow-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="sticky top-0 z-10">
            <tr>{["Severity", "BoM / map", "Kind", "What", "Fix"].map((h) => <th key={h} className="px-3 py-2 whitespace-nowrap">{h}</th>)}<th className="px-3 py-2"><span className="sr-only">Open</span></th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={6}>{all.length ? "No gap matches the filters." : "No gaps: every active BoM has a full map."}</EmptyRow>}
            {rows.map((g, i) => (
              <tr key={i} className="border-t border-border/40">
                <td className="px-3 py-1.5"><Badge tone={g.critical ? "danger" : "warning"}>{g.critical ? "Critical" : "Review"}</Badge></td>
                <td className="px-3 py-1.5 whitespace-nowrap">{g.map ?? "—"}</td>
                <td className="px-3 py-1.5 whitespace-nowrap">{g.label}</td>
                <td className="px-3 py-1.5 log-wrap">{g.what}</td>
                <td className="px-3 py-1.5 log-wrap text-muted">{g.fix}</td>
                <td className="px-2 py-1"><Link prefetch={false} className="btn btn-ghost btn-sm" href={g.href}>Open</Link></td>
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
  const modelFilter = !!byModel && view.table !== "parts" && !!view.model;
  const modelOptions = useMemo(() => view.models.map((m) => ({ value: m, label: view.unknownModels.includes(m) ? `${m} (not in Models)` : m })), [view.models, view.unknownModels]);

  return (
    <section className="space-y-2" aria-busy={busy}>
      <FilterBar
        count={rows.length}
        total={view.total}
        onReset={() => { setQ(""); setPick(""); if (modelFilter) onModel(""); }}
        hasActive={!!q || (pickAt >= 0 && !!pick) || modelFilter}
        head={<SearchBox value={q} onChange={setQ} placeholder={`Search ${view.title}…`} />}
        actions={<>
          {view.file && <span className="text-xs text-muted">{view.file}</span>}
          {canEdit && <Button variant="primary" size="sm" icon={Plus} onClick={() => { setDone(""); setChange({ kind: "add" }); }}>Add a row</Button>}
        </>}
      >
        {pickAt >= 0 && (
          <FilterSelect label={view.columns[pickAt].header} value={pick} onChange={setPick}
            options={(view.columns[pickAt].oneOf ?? []).map((o) => ({ value: o, label: o }))} allLabel="All" />
        )}
        {byModel && (
          <FilterSelect label="Model" value={view.model ?? ""} onChange={onModel} options={modelOptions}
            required={view.table === "parts"} allLabel="All models" />
        )}
      </FilterBar>
      {view.unknownModels.length > 0 && (
        <p className="text-sm text-warn-fg flex items-center gap-1.5" role="note">
          <AlertTriangle size={14} aria-hidden />
          {view.unknownModels.join(", ")}: listed here, not in Models (BOM).
        </p>
      )}
      {done && <Note msg={{ ok: true, text: done }} />}
      <TableFrame card className="max-h-[70vh] overflow-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="sticky top-0 z-10">
            <tr>
              {view.columns.map((c) => <th key={c.header} className="px-3 py-2 whitespace-nowrap">{c.header}</th>)}
              <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow span={view.columns.length + 1}>{view.rows.length ? "No row matches the search." : "No rows."}</EmptyRow>}
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-border/40">
                {r.cells.map((v, i) => (
                  <td key={i} className={`px-3 py-1.5 ${view.columns[i].kind === "text" ? "max-w-72 truncate" : "tabnum"}`} title={v.length > 40 ? v : undefined}>
                    {v || <span className="text-muted">—</span>}
                    {i === 0 && r.unknownModel && <Badge tone="warning" className="ms-1">not in Models</Badge>}
                  </td>
                ))}
                <td className="px-2 py-1">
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
