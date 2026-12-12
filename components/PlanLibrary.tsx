"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { AlertTriangle, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, FormError, IconButton, Segmented, Tabs, type TabItem } from "@/components/primitives";
import { FilterSelect } from "@/components/FilterControls";
import { EmptyRow, TableFrame } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import type { RowChange } from "@/components/PlanLibraryRowModal";
import { readLibrary } from "@/app/admin/library/actions";
import { LIB_TABLES, type LibTableId } from "@/lib/domain/planLibrary";
import { LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import type { LibraryRowView, LibraryView } from "@/lib/server/planLibrary";

// Admin › Planning library (ADR 0043, #418): the tables every plan is built from, one at a time, read by whoever sees
// Planning; with the planLibrary.edit key a row is added, changed or deleted: the form, then the review (each cell old
// -> new), then Confirm, kept in Change history. The parts maps sit beside the cut parts, with their own right.

const RowModal = dynamic(() => import("@/components/PlanLibraryRowModal").then((m) => m.RowModal));
const HistoryModal = dynamic(() => import("@/components/HistoryModal").then((m) => m.HistoryModal));
const PartsMaps = dynamic(() => import("@/components/report/PartsMaps").then((m) => m.PartsMaps), {
  loading: () => <p className="text-sm text-muted" role="status">Reading the parts maps…</p>,
});

type TableTab = LibTableId | "maps";
type Change = RowChange;

const AUDIT_TABLE: Record<LibTableId, string> = { models: "LibModel", parts: "LibCutPart", gaps: "LibGap", cutTimes: "LibSheetCutTime", finRates: "LibFinRate" };

export function PlanLibrary({ table, first, canRead, canEdit, mapLines, mapLine, mapModel }: {
  table: TableTab;
  first: LibraryView | null;
  /** Sees the library's tables (Planning); without it, the parts maps alone. */
  canRead: boolean;
  canEdit: boolean;
  mapLines: readonly ProductLine[];
  mapLine: ProductLine;
  mapModel: string | null;
}) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams();
  const go = (q: Record<string, string | null>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(q)) if (v) next.set(k, v); else next.delete(k);
    router.replace(`${path}?${next}`, { scroll: false });
  };
  // the parts maps beside the cut parts they link to (#391)
  const tabs: TabItem[] = (canRead ? LIB_TABLES : []).flatMap((s) => [
    { id: s.id, label: s.title },
    ...(s.id === "parts" && mapLines.length ? [{ id: "maps", label: "Parts maps" }] : []),
  ]);
  if (!canRead && mapLines.length) tabs.push({ id: "maps", label: "Parts maps" });
  return (
    <div className="space-y-3">
      <h1 className="sr-only">Planning library</h1>
      <Tabs label="Library tables" items={tabs} value={table} onChange={(id) => go({ table: id, model: null, line: null, bom: null })} />
      {table === "maps" ? (
        <section className="space-y-2">
          {mapLines.length > 1 && (
            <Segmented label="Line" value={mapLine} onChange={(l) => go({ line: l, bom: null })}
              options={mapLines.map((l) => ({ value: l, label: LINE_WORD[l] ?? l }))} />
          )}
          <PartsMaps key={`${mapLine}:${mapModel ?? ""}`} line={mapLine} initialModel={mapModel ?? ""} />
        </section>
      ) : first && <LibraryTable key={first.table} first={first} canEdit={canEdit} onModel={(m) => go({ model: m || null })} />}
    </div>
  );
}

function LibraryTable({ first, canEdit, onModel }: { first: LibraryView; canEdit: boolean; onModel: (m: string) => void }) {
  const [view, setView] = useState(first);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [change, setChange] = useState<Change | null>(null);
  const [historyOf, setHistoryOf] = useState<{ key: string; title: string } | null>(null);
  const [busy, start] = useTransition();
  const byModel = view.table === "parts" || view.table === "gaps";
  const keyAt = view.keyHeader ? view.columns.findIndex((c) => c.header === view.keyHeader) : -1;

  const load = useCallback((model: string | null) => start(async () => {
    const r = await readLibrary({ table: view.table, model: model ?? undefined }).catch(() => ({ ok: false as const, error: "The library could not be read: try again." }));
    if (r.ok) { setView(r.data); setError(""); } else setError(r.error);
  }), [view.table]);
  const pickModel = (m: string) => { onModel(m); load(m || null); };
  const saved = (what: string) => { setChange(null); setDone(what); load(view.model); };
  const nameOf = (r: LibraryRowView) => (keyAt >= 0 ? r.cells[keyAt] : `row ${r.key}`);
  const modelOptions = useMemo(() => view.models.map((m) => ({ value: m, label: view.unknownModels.includes(m) ? `${m} (not in Models)` : m })), [view.models, view.unknownModels]);

  return (
    <section className="space-y-2" aria-busy={busy}>
      <div className="flex flex-wrap items-center gap-2">
        {byModel && (
          <FilterSelect label="Model" value={view.model ?? ""} onChange={pickModel} options={modelOptions}
            required={view.table === "parts"} allLabel="All models" />
        )}
        <span className="text-xs text-muted tabnum" role="status">
          {view.rows.length}{byModel && view.model ? ` of ${view.total}` : ""} row{view.rows.length === 1 ? "" : "s"} · {view.file}
        </span>
        {canEdit && <Button variant="primary" size="sm" icon={Plus} className="ms-auto" onClick={() => { setDone(""); setChange({ kind: "add" }); }}>Add a row</Button>}
      </div>
      {view.unknownModels.length > 0 && (
        <p className="text-sm text-warn-fg flex items-center gap-1.5" role="note">
          <AlertTriangle size={14} aria-hidden />
          {view.unknownModels.join(", ")}: listed here, not in Models (BOM).
        </p>
      )}
      {done && <p className="text-sm text-ok-fg" role="status">{done}</p>}
      <FormError error={error} />
      <TableFrame card className="max-h-[70vh] overflow-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="sticky top-0 z-10">
            <tr>
              {view.columns.map((c) => <th key={c.header} className="px-3 py-2 whitespace-nowrap">{c.header}</th>)}
              <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {view.rows.length === 0 && <EmptyRow span={view.columns.length + 1}>No rows.</EmptyRow>}
            {view.rows.map((r) => (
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
      {historyOf && <HistoryModal title={historyOf.title} query={`table=${AUDIT_TABLE[view.table]}&id=${encodeURIComponent(historyOf.key)}`} onClose={() => setHistoryOf(null)} />}
    </section>
  );
}
