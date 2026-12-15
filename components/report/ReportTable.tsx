"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { PenLine } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox, setAddressParam } from "@/components/FilterControls";
import { IconButton, Note } from "@/components/primitives";
import { EmptyRow, MoreRows, TableEmpty, TableFrame, useRowLimit } from "@/components/DataTable";
import type { TableView } from "@/lib/domain/reports/run";
import { totalOf } from "@/lib/domain/reports/total";
import { CellBody, toneClass } from "./ReportCell";
import { DelayNoteModal, type NoteRow } from "./DelayNoteModal";

/** A report's table (ADR 0107): its rows as the runner wrote them, its search and filters in the address (the screen
 *  only narrows what is shown; the Excel file holds every row), "more" past its page, and a Delayed MO's note. */
export function ReportTable({ view, day, canNote }: { view: TableView; day: string; canNote: boolean }) {
  const sp = useSearchParams();
  // its search and filters are in the address under the words its definition names
  const q = view.search ? sp.get(view.search.param) ?? "" : "";
  const setQ = (v: string) => { if (view.search) setAddressParam(view.search.param, v); };
  const picks = view.filters.map((f) => ({ f, v: sp.get(f.param) ?? "" }));
  const [editing, setEditing] = useState<NoteRow | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = view.rows.filter((r) => picks.every(({ f, v }) => !v || r.f[f.param] === v) && words.every((w) => r.s.includes(w)));
  const limit = useRowLimit(shown, view.pageSize);
  const filtered = !!q || picks.some(({ v }) => v);
  const total = filtered ? totalOf(view.total, view.columns, shown) : view.total;
  const cols = view.columns;
  const noting = canNote && view.rowAction === "delayNote";
  return (
    <div className="space-y-2" id={view.id}>
      {view.title && <h3 className="text-sm font-bold">{view.title}</h3>}
      {(view.search || view.filters.length > 0) && (
        <FilterBar count={shown.length} total={view.rows.length} hasActive={filtered} exportHere={false}
          onReset={() => { setQ(""); for (const { f } of picks) setAddressParam(f.param, ""); }}
          head={view.search ? <SearchBox value={q} onChange={setQ} placeholder="Search…" wide /> : undefined}>
          {picks.map(({ f, v }) => <FilterSelect key={f.param} label={f.label} value={v} onChange={(x) => setAddressParam(f.param, x)} options={f.options} />)}
        </FilterBar>
      )}
      <Note msg={msg} />
      <TableFrame card enlarge={false}>
        <table className={`erp-table grid-lines w-full border-collapse ${view.density === "compact" ? "report-compact" : ""}`}>
          <caption className="sr-only">{view.title ?? "Report table"}</caption>
          <thead>
            <tr>
              {cols.map((c) => <th key={c.key} scope="col" title={c.hint}>{c.label}</th>)}
              {noting && <th scope="col"><span className="sr-only">Delay note</span></th>}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && <EmptyRow span={cols.length + (noting ? 1 : 0)}><TableEmpty title={filtered ? "Nothing under these filters" : view.empty} /></EmptyRow>}
            {limit.shown.map((r, i) => {
              const a = r.action as Partial<NoteRow & { status: string }> | undefined;
              return (
                <tr key={i}>
                  {r.cells.map((c, k) => <td key={k} className={`${toneClass(c.n)} ${cols[k].numeric ? "tabnum" : "text-xs"}`}><CellBody c={c} meter={cols[k].meter} /></td>)}
                  {noting && <td>{a?.status === "Delayed" && a.moKey ? (
                    <IconButton icon={PenLine} label={`Delay note of ${a.mo || a.moKey}`} title="Type the delay reason, recovery plan and expected date"
                      onClick={() => { setMsg(null); setEditing(a as NoteRow); }} />
                  ) : null}</td>}
                </tr>
              );
            })}
            {total && limit.shown.length === shown.length && (
              <tr className="font-bold bg-surface-2">{total.map((c, k) => <td key={k} className="tabnum">{c.t}</td>)}{noting && <td />}</tr>
            )}
          </tbody>
        </table>
      </TableFrame>
      <MoreRows limit={limit} noun="rows" />
      {editing && <DelayNoteModal row={editing} day={day} onClose={() => setEditing(null)}
        onSaved={() => { setMsg({ ok: true, text: `${editing.mo || editing.moKey}: the delay note is saved.` }); setEditing(null); }} />}
    </div>
  );
}
