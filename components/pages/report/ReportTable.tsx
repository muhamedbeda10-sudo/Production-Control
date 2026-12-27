"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PenLine } from "lucide-react";
import { Button, DataTable, Dialog, Empty, IconButton, SearchInput, Section, type Column } from "hadi-ui";
import { LateNote, type NoteOf } from "@/components/pages/LateNote";
import { Pick } from "@/components/pages/Pick";
import { useLeave } from "@/components/pages/useLinksAsk";
import { useAddressWords } from "@/components/pages/useAddress";
import type { Cell as CellView, TableRow, TableView } from "@/lib/domain/reports/run";
import { totalOf } from "@/lib/domain/reports/total";
import { Cell, cellWords } from "./Cell";

/** A table this long gets its own foot with the zoom; a short one is read as it stands. */
const LONG = 25;
/** Points a letter, a head's letter and what stands beside each take, and the sheet a table shares at a usual width. */
const CHAR = 7.4, HEAD = 7.2, ROOM = 30, MENU = 58, MOST = 300, SHEET = 1090;

type Row = TableRow & { i: number };
const wordsOf = (c: CellView) => [...(c.t || "").split("\n"), c.s ?? ""];
/** A head on up to three lines, no word broken. */
const head = (label: string) => Math.max(Math.ceil(label.length / 3) + 1, ...label.split(/\s+/).map((w) => w.length));
/** A column of figures, its unit beside some of them ("1,100 pcs"), stands on the right; a code or a name does not. */
const FIGURE = /^[\d.,%-]+( [a-zA-Z]+)?( \+ .*)?$/, NOTHING = /^[—–]?$/;
const figures = (cells: readonly CellView[]) => cells.some((c) => FIGURE.test(c.t)) && cells.every((c) => NOTHING.test(c.t) || FIGURE.test(c.t));

/** A report's table (ADR 0107): its rows as the runner wrote them, its search and filters in the address under the words
 *  its definition names (the screen only narrows what is shown; the Excel file holds every row), its heads grouped, its
 *  rows under heads that fold (#828) and a late order's note. */
export function ReportTable({ view, day, canNote }: { view: TableView; day: string; canNote: boolean }) {
  const [word, setWord] = useAddressWords(), router = useRouter(), [editing, setEditing] = useState<NoteOf | null>(null), [leave, asks] = useLeave();
  const { groups, columns: cols } = view, q = view.search ? word(view.search.param) : "";
  const picks = view.filters.map((f) => ({ f, v: word(f.param) })), want = picks.map((p) => p.v);
  const rowsOf = () => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return view.rows.flatMap((r, i): Row[] => (view.filters.every((f, k) => !want[k] || r.f[f.param] === want[k]) && words.every((w) => r.s.includes(w)) ? [{ ...r, i }] : []));
  };
  const rows = rowsOf();
  const noting = canNote && view.rowAction === "delayNote";
  const columnsOf = () => {
    // the sum of a column over the rows shown: the definition's total, or a group's own where only the groups have one
    const sums = view.total ?? groups?.find((g) => g.total)?.total ?? null;
    const sumOf = (k: number) => function Sum(rs: Row[]) {
      if (!view.total && rs.some((r) => r.g !== rs[0].g)) return null;
      const c = totalOf(sums, cols, rs)?.[k];
      return c && c.v !== null ? <b>{cellWords(c)}</b> : null;
    };
    // more columns than the sheet holds: long words go on two lines before a column leaves the page
    const wide = (two: boolean) => cols.map((c, k) => {
      const line = (words: string) => (two && words.length > 12 ? Math.max(Math.ceil(words.length / 2) + 2, ...words.split(/\s+/).map((w) => w.length)) : words.length);
      return (k && k < cols.length - 1 ? 0 : 14) + Math.round(Math.min(MOST, Math.max(groups && !k ? 170 : 0, two ? head(c.label) * HEAD + MENU - 10 : c.label.length * HEAD + MENU, ...view.rows.slice(0, 200).map((r) => Math.max(0, ...wordsOf(r.cells[k]).map(line)) * CHAR + ROOM))));
    });
    const plain = wide(false), widths = plain.reduce((n, w) => n + w, 0) > SHEET ? wide(true) : plain;
    return cols.map((c, k): Column<Row> => ({
      id: c.key, header: c.label, kind: c.numeric || (k > 0 && figures(view.rows.map((r) => r.cells[k]))) ? "number" : "text", pinned: k === 0, ...(c.group ? { group: c.group } : {}),
      value: (r) => { const v = r.cells[k].v; return c.numeric ? (typeof v === "number" ? v : null) : r.cells[k].t || null; },
      cell: (r) => <Cell c={r.cells[k]} col={c} />,
      width: widths[k],
      ...(k === 0 && sums ? { total: (rs: Row[]) => (!view.total && rs.some((r) => r.g !== rs[0].g) ? null : <b>Total</b>) } : {}),
      ...(k > 0 && sums && typeof sums[k]?.v === "number" ? { total: sumOf(k) } : {}),
    }));
  };
  const columns = columnsOf();
  if (noting) columns.push({ id: "note", header: "Why late", value: () => null, sortable: false, filterable: false, width: 90, cell: (r) => {
    const a = r.action as Partial<NoteOf & { status: string }> | undefined;
    return a?.status === "Delayed" && a.moKey ? <IconButton label={`Why ${a.mo || a.moKey} is late`} icon={<PenLine size={16} aria-hidden />} onClick={() => setEditing(a as NoteOf)} /> : null;
  } });
  const narrowed = !!q || picks.some((p) => p.v), long = view.rows.length > LONG;
  const clear = () => setWord(Object.fromEntries([...(view.search ? [view.search.param] : []), ...view.filters.map((f) => f.param)].map((k) => [k, ""])));
  const table = (
    <DataTable
      label={view.title ?? "Table of the report"} columns={columns} rows={rows} rowKey={(r) => String(r.i)} zoom={long} {...(long ? { pageSize: view.pageSize } : {})}
      groupBy={groups ? { key: (r) => groups[r.g ?? 0].label, closed: (_, rs) => !groups[rs[0].g ?? 0].open } : undefined}
      toolbar={view.search || view.filters.length > 0 ? <div className="new-picks">
        {view.search && <SearchInput label="Search in this table" placeholder="Filter these rows" value={q} onChange={(v) => setWord({ [view.search!.param]: v })} />}
        {picks.map(({ f, v }) => <Pick key={f.param} label={f.label} all={`All: ${f.label.toLowerCase()}`} value={v} options={f.options} onChange={(x) => setWord({ [f.param]: x })} />)}
        {!long && narrowed && <span className="hd-muted" role="status">{rows.length} of {view.rows.length} rows</span>}
      </div> : undefined}
      empty={narrowed ? <Empty title="Nothing under these filters" action={<Button onClick={clear}>Clear them</Button>} /> : <Empty title={view.empty} />}
    />
  );
  return (
    <div className="new-report-table" id={view.id} data-short={long ? undefined : ""}>
      {view.title ? <Section title={view.title} level={3}>{table}</Section> : table}
      {asks}
      {editing && <Dialog open title={`Why is ${editing.mo || editing.moKey} late?`} onClose={() => leave(() => setEditing(null))}><LateNote day={day} of={editing} done={() => { setEditing(null); router.refresh(); }} /></Dialog>}
    </div>
  );
}
