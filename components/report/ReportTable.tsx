"use client";

import { Fragment, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronRight, PenLine } from "lucide-react";
import { FilterBar, FilterSelect, SearchBox, setAddressParam } from "@/components/FilterControls";
import { IconButton, Note } from "@/components/primitives";
import { EmptyRow, MoreRows, TableEmpty, TableFrame, useRowLimit } from "@/components/DataTable";
import type { Cell, ColumnView, TableRow, TableView } from "@/lib/domain/reports/run";
import { totalOf } from "@/lib/domain/reports/total";
import { CellBody, markStyle, toneClass } from "./ReportCell";
import { DelayNoteModal, type NoteRow } from "./DelayNoteModal";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A cell's order against another: numbers by size, words as words (numbers inside them by size), empty last. */
function byCell(k: number, desc: boolean) {
  return (a: TableRow, b: TableRow) => {
    const x = a.cells[k], y = b.cells[k];
    const ex = x.v === null || x.v === "", ey = y.v === null || y.v === "";
    if (ex !== ey) return ex ? 1 : -1;
    const nx = num(x.v), ny = num(y.v);
    const d = nx !== null && ny !== null ? nx - ny : x.t.localeCompare(y.t, "en", { numeric: true });
    return desc ? -d : d;
  };
}

/** The heads over the columns: one per run of columns of the same group (an empty one over columns of none). */
function groupHeads(cols: readonly ColumnView[]): { label: string; span: number }[] | null {
  if (!cols.some((c) => c.group)) return null;
  const heads: { label: string; span: number }[] = [];
  for (const c of cols) {
    const last = heads.at(-1), label = c.group ?? "";
    if (last && last.label === label) last.span++; else heads.push({ label, span: 1 });
  }
  return heads;
}

/** A report's table (ADR 0107): its rows as the runner wrote them, its search and filters in the address (the screen
 *  only narrows what is shown; the Excel file holds every row), its columns' heads grouped, its cells coloured by their
 *  rules, its rows under heads that fold (#828), a sort by any head, "more" past its page, and a Delayed MO's note. */
export function ReportTable({ view, day, canNote }: { view: TableView; day: string; canNote: boolean }) {
  const sp = useSearchParams();
  // its search and filters are in the address under the words its definition names
  const q = view.search ? sp.get(view.search.param) ?? "" : "";
  const setQ = (v: string) => { if (view.search) setAddressParam(view.search.param, v); };
  const picks = view.filters.map((f) => ({ f, v: sp.get(f.param) ?? "" }));
  const [editing, setEditing] = useState<NoteRow | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sort, setSort] = useState<{ k: number; desc: boolean } | null>(null);
  const groups = view.groups;
  // the groups turned from how they start, by their label (the next filter's groups may be others)
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  const open = groups?.map((g) => g.open !== turned.has(g.label)) ?? [];
  const turn = (label: string) => setTurned((t) => { const n = new Set(t); if (!n.delete(label)) n.add(label); return n; });
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = view.rows.filter((r) => picks.every(({ f, v }) => !v || r.f[f.param] === v) && words.every((w) => r.s.includes(w)));
  if (sort) {
    const by = byCell(sort.k, sort.desc);
    // a sort keeps each row in its group
    shown.sort(groups ? (a, b) => (a.g ?? 0) - (b.g ?? 0) || by(a, b) : by);
  }
  const visible = groups ? shown.filter((r) => open[r.g ?? 0]) : shown;
  const limit = useRowLimit(visible, view.pageSize);
  const filtered = !!q || picks.some(({ v }) => v);
  const total = filtered ? totalOf(view.total, view.columns, shown) : view.total;
  const cols = view.columns;
  const heads = groupHeads(cols);
  const noting = canNote && view.rowAction === "delayNote";
  const span = cols.length + (noting ? 1 : 0);
  const sortBy = (k: number) => setSort((s) => (s?.k !== k ? { k, desc: cols[k].numeric } : s.desc === cols[k].numeric ? { k, desc: !s.desc } : null));
  const counts = groups?.map((_, n) => shown.filter((r) => r.g === n).length) ?? [];
  const groupTotal = (n: number): Cell[] | null => (groups?.[n].total ? (filtered ? totalOf(groups[n].total, cols, shown.filter((r) => r.g === n)) : groups[n].total) : null);
  const row = (r: TableRow, i: number) => {
    const a = r.action as Partial<NoteRow & { status: string }> | undefined;
    return (
      <tr key={i}>
        {r.cells.map((c, k) => (
          <td key={k} className={`${toneClass(c.n)} ${cols[k].numeric ? "tabnum" : "text-xs"}`} style={markStyle(c.x, cols[k])}>
            <CellBody c={c} meter={cols[k].meter} col={cols[k]} />
          </td>
        ))}
        {noting && <td>{a?.status === "Delayed" && a.moKey ? (
          <IconButton icon={PenLine} label={`Delay note of ${a.mo || a.moKey}`} title="Type the delay reason, recovery plan and expected date"
            onClick={() => { setMsg(null); setEditing(a as NoteRow); }} />
        ) : null}</td>}
      </tr>
    );
  };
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
            {heads && (
              <tr className="report-group-head">
                {heads.map((h, i) => <th key={i} scope="colgroup" colSpan={h.span}>{h.label}</th>)}
                {noting && <th aria-hidden />}
              </tr>
            )}
            <tr>
              {cols.map((c, k) => (
                <th key={c.key} scope="col" title={c.hint} aria-sort={sort?.k === k ? (sort.desc ? "descending" : "ascending") : undefined}>
                  <button type="button" className="report-sort" onClick={() => sortBy(k)} title={`Sort by ${c.label}`}>
                    {c.label}
                    {sort?.k === k && (sort.desc ? <ArrowDown size={12} aria-hidden /> : <ArrowUp size={12} aria-hidden />)}
                  </button>
                </th>
              ))}
              {noting && <th scope="col"><span className="sr-only">Delay note</span></th>}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && <EmptyRow span={span}><TableEmpty title={filtered ? "Nothing under these filters" : view.empty} /></EmptyRow>}
            {groups ? groups.map((g, n) => counts[n] > 0 && (
              <Fragment key={n}>
                <tr className="report-group">
                  <th scope="rowgroup" colSpan={groupTotal(n) ? 1 : span}>
                    <button type="button" aria-expanded={open[n]} onClick={() => turn(g.label)}>
                      <ChevronRight size={14} aria-hidden className={open[n] ? "rotate-90" : ""} />
                      {g.label} <span className="text-muted font-normal">({counts[n]})</span>
                    </button>
                  </th>
                  {groupTotal(n)?.slice(1).map((c, k) => <td key={k} className="tabnum">{c.t}</td>)}
                  {groupTotal(n) && noting && <td />}
                </tr>
                {open[n] && limit.shown.filter((r) => r.g === n).map(row)}
              </Fragment>
            )) : limit.shown.map(row)}
            {total && limit.shown.length === visible.length && (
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
