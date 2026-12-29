"use client";

import { use, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { PenLine } from "lucide-react";
import { Button, DataTable, Dialog, Empty, IconButton, SearchInput, Section, type Column } from "hadi-ui";
import type { NoteOf } from "@/components/pages/LateNote";
import { Choice } from "@/components/pages/strip/Choice";
import { usePieces } from "@/components/pages/look/pieces";
import { useLeave } from "@/components/pages/useLinksAsk";
import { useAddressWords } from "@/components/pages/useAddress";
import type { Cell as CellView, TableRow, TableView } from "@/lib/domain/reports/run";
import { totalOf } from "@/lib/domain/reports/total";
import { HeadSigns } from "@/components/pages/HeadSigns";
import { Cell, cellWords } from "./Cell";
import { BehindFigures } from "./behind";
import { cardOf } from "./cards";
import type { SheetRow } from "./FastRowForm";

const FastRowForm = dynamic(() => import("./FastRowForm").then((m) => m.FastRowForm), { ssr: false });
const LateNote = dynamic(() => import("@/components/pages/LateNote").then((m) => m.LateNote), { ssr: false });

/** A table this long gets its own foot with the zoom; a short one is read as it stands. */
const LONG = 25;
/** Points a letter, a head's letter and what stands beside each take, and the sheet a table shares at a usual width. */
const HEAD = 7.2, ROOM = 30, MENU = 58, MOST = 300, SHEET = 1090;
/** A column drawn, not only written: a dot a person, a share with its bar and days, a figure filling up. */
const DOTS = 200, SHARE = 180, REACH = 80;

/** What names an order's BoM in the report sources, its FG where the table has no BoM. */
const NAMES_BOM = ["bom", "design", "fgBom", "fg"];
/** The columns as the screen shows them: an order's BoM before its MO (Beda 27-12). The Excel file keeps the definition's own order. */
const bomAt = (cols: readonly { key: string }[]) => cols.findIndex((c) => c.key === NAMES_BOM.find((k) => cols.some((x) => x.key === k)));
function bomFirst(cols: readonly { key: string; group?: string }[]): number[] {
  const order = cols.map((_, k) => k), bom = bomAt(cols), mo = cols.findIndex((c) => c.key === "mo");
  if (mo < 0 || bom < mo || cols[bom].group !== cols[mo].group) return order;
  order.splice(bom, 1); order.splice(mo, 0, bom);
  return order;
}

type Row = TableRow & { i: number };
const wordsOf = (c: CellView) => [...(c.t || "").split("\n"), c.s ?? ""];
/** A head on up to three lines, no word broken. */
const head = (label: string) => Math.max(Math.ceil(label.length / 3) + 1, ...label.split(/\s+/).map((w) => w.length));
/** A column of figures, its unit beside some of them ("1,100 pcs"), stands on the right; a code or a name does not. */
const FIGURE = /^[\d.,%-]+( [a-zA-Z]+)?( \+ .*)?$/, NOTHING = /^[—–]?$/;
/** The whole units of a figure, its loose pieces beside them left out ("21 units + 9 pcs"). */
const made = (c: CellView): number | null => (typeof c.v === "number" ? c.v : /^[\d,]+/.test(c.t) ? Number(/^[\d,]+/.exec(c.t)![0].replace(/,/g, "")) : null);
/** How wide words stand in a cell: capitals and figures take more than small letters, bold ones more still. */
const wide = (words: string, bold = false) => { const big = words.replace(/[^A-Z\d]/g, "").length; return big * 9 + (words.length - big) * 7.6 + (bold ? words.length * 0.6 : 0); };
/** The words of a line put on two, none broken but a long code at its dash. */
const halved = (words: string) => { const parts = words.split(/(?<=[\s-])/), all = wide(words); let best = all, first = ""; for (const p of parts.slice(0, -1)) { first += p; best = Math.min(best, Math.max(wide(first.trim()), wide(words.slice(first.length)))); } return best; };
/** A figure that fills its cell: the units large, what goes with them small. */
const filled = (t: string) => { const m = /^([\d.,]+)(?: units?)?(.*)$/.exec(t); return m ? m[1].length * 9.4 + m[2].length * 7 : wide(t); };
/** A bar before a figure, with its gap. */
const BAR = 80;
const figures = (cells: readonly CellView[]) => cells.some((c) => FIGURE.test(c.t)) && cells.every((c) => NOTHING.test(c.t) || FIGURE.test(c.t));

/** What a figure is held to, from how far it came (the runner's `reach`); null where nothing is asked. */
const ofReach = (k: number) => (r: Row) => { const c = r.cells[k], v = made(c); return c.x?.reach && v ? v / c.x.reach : null; };

/** A report's table (ADR 0107): its rows as the runner wrote them, its search and filters in the address under the words
 *  its definition names (the screen only narrows what is shown; the Excel file holds every row), its heads grouped, its
 *  rows under heads that fold (#828) and a late order's note. */
export function ReportTable({ view, day, canNote, when }: { view: TableView; day: string; canNote: boolean; when: { from: string; to: string } }) {
  const [word, setWord] = useAddressWords(), router = useRouter(), [editing, setEditing] = useState<NoteOf | null>(null), [typing, setTyping] = useState<SheetRow | null>(null), [leave, asks] = useLeave();
  const { groups, columns: cols } = view, q = view.search ? word(view.search.param) : "";
  const picks = view.filters.map((f) => ({ f, v: word(f.param) })), want = picks.map((p) => p.v);
  const rowsOf = () => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return view.rows.flatMap((r, i): Row[] => (view.filters.every((f, k) => !want[k] || r.f[f.param] === want[k]) && words.every((w) => r.s.includes(w)) ? [{ ...r, i }] : []));
  };
  const rows = rowsOf();
  const card = { when, behind: use(BehindFigures), pieces: { figure: usePieces("figure"), name: usePieces("name") }, columns: cols, rows, title: view.title, ...(groups ? { groups } : {}) };
  const noting = canNote && view.rowAction === "delayNote", sheet = canNote && view.rowAction === "fastAction";
  const columnsOf = () => {
    // the sum of a column over the rows shown: the definition's total, or a group's own where only the groups have one
    const sums = view.total ?? groups?.find((g) => g.total)?.total ?? null;
    const sumOf = (k: number) => function Sum(rs: Row[]) {
      if (!view.total && rs.some((r) => r.g !== rs[0].g)) return null;
      const c = totalOf(sums, cols, rs)?.[k];
      return c && c.v !== null ? <b>{cellWords(c)}</b> : null;
    };
    // more columns than the sheet holds: long words go on two lines before a column leaves the page
    const sized = (two: boolean) => cols.map((c, k) => {
      const drawn = view.rows.map((r) => r.cells[k]);
      if (drawn.some((x) => x.x?.dots)) return DOTS;
      if (drawn.some((x) => x.k && c.format === "pct")) return SHARE;
      if (drawn.some((x) => x.x?.reach !== undefined)) return Math.ceil(Math.max(REACH, head(c.label) * 7.8 + 20, ...drawn.map((x) => filled(x.t) + 22)));
      const line = (words: string) => (two && words.length > 12 ? halved(words) : wide(words)) + (k ? 0 : words.length * 0.6), bar = c.rules?.some((r) => r.kind === "bar") ? BAR : 0;
      return (k && k < cols.length - 1 ? 0 : 14) + Math.round(Math.min(MOST, Math.max(groups && !k ? 170 : 0, two ? head(c.label) * HEAD + MENU - 10 : c.label.length * HEAD + MENU, ...view.rows.slice(0, 200).map((r) => Math.max(0, ...wordsOf(r.cells[k]).map(line)) + ROOM + bar))));
    });
    const plain = sized(false), widths = plain.reduce((n, w) => n + w, 0) > SHEET ? sized(true) : plain;
    const order = bomFirst(cols), first = order[0], boms = cols.some((x) => x.key === "mo" || x.key === "bom") ? bomAt(cols) : -1;
    return order.map((k) => ({ c: cols[k], k })).map(({ c, k }): Column<Row> => ({
      id: c.key, header: c.label, kind: c.numeric || (k !== first && !view.rows.some((r) => r.cells[k].x?.dots) && figures(view.rows.map((r) => r.cells[k]))) ? "number" : "text", pinned: k === first, ...(c.group ? { group: c.group } : {}),
      value: (r) => { const v = r.cells[k].v; return c.numeric ? (typeof v === "number" ? v : null) : r.cells[k].x?.reach !== undefined ? made(r.cells[k]) : r.cells[k].t || null; },
      cell: (r) => (k === boms ? <span className="order-bom"><Cell c={r.cells[k]} col={c} /></span> : <Cell c={r.cells[k]} col={c} />),
      ...(view.rows.some((r) => r.cells[k].x?.dots) ? { sortable: false, filterable: false } : {}),
      // a cell fills up to its target, in its line's colour (.new-report-table in ahead.css)
      ...(view.rows.some((r) => r.cells[k].x?.reach !== undefined) ? { of: ofReach(k) } : {}),
      about: (r) => cardOf(card, k, r),
      width: widths[k],
      ...(k === first && sums ? { total: (rs: Row[]) => (!view.total && rs.some((r) => r.g !== rs[0].g) ? null : <b>Total</b>) } : {}),
      ...(k !== first && sums && typeof sums[k]?.v === "number" ? { total: sumOf(k) } : {}),
    }));
  };
  const columns = columnsOf();
  if (noting) columns.push({ id: "note", header: "Why late", value: () => null, sortable: false, filterable: false, width: 90, cell: (r) => {
    const a = r.action as Partial<NoteOf & { status: string }> | undefined;
    return a?.status === "Delayed" && a.moKey ? <IconButton label={`Why ${a.mo || a.moKey} is late`} icon={<PenLine size={16} aria-hidden />} onClick={() => setEditing(a as NoteOf)} /> : null;
  } });
  // beside the row's name: at the table's far end it stands out of sight
  if (sheet) columns.splice(1, 0, { id: "write", header: "Write", value: () => null, sortable: false, filterable: false, width: 80, cell: (r) => {
    const a = r.action as unknown as SheetRow;
    return <IconButton label={`Write on ${a.work}, ${a.centreName}`} icon={<PenLine size={16} aria-hidden />} onClick={() => setTyping(a)} />;
  } });
  const narrowed = !!q || picks.some((p) => p.v), long = view.rows.length > LONG;
  const clear = () => setWord(Object.fromEntries([...(view.search ? [view.search.param] : []), ...view.filters.map((f) => f.param)].map((k) => [k, ""])));
  const table = (
    <DataTable
      label={view.title ?? "Table of the report"} columns={columns} rows={rows} rowKey={(r) => String(r.i)} zoom={long} {...(long ? { pageSize: view.pageSize } : {})}
      groupBy={groups ? { key: (r) => groups[r.g ?? 0].label, closed: (_, rs) => !groups[rs[0].g ?? 0].open } : undefined}
      toolbar={view.search || view.filters.length > 0 ? <div className="new-picks">
        {view.search && <SearchInput label="Search in this table" placeholder="Filter these rows" value={q} onChange={(v) => setWord({ [view.search!.param]: v })} />}
        {picks.map(({ f, v }) => <Choice key={f.param} label={f.label} all={`All: ${f.label.toLowerCase()}`} value={v} options={f.options} onChange={(x) => setWord({ [f.param]: x })} />)}
        {!long && narrowed && <span className="hd-muted" role="status">{rows.length} of {view.rows.length} rows</span>}
      </div> : undefined}
      empty={narrowed ? <Empty title="Nothing under these filters" action={<Button onClick={clear}>Clear them</Button>} /> : <Empty title={view.empty} />}
    />
  );
  // a list with nothing in it is one sentence, not a table with heads
  if (!view.rows.length && !narrowed) { const none = <p className="new-none" id={view.id}>{view.empty}</p>; return view.title ? <Section title={view.title} level={3}>{none}</Section> : none; }
  const heads = cols.some((c) => c.key.startsWith("col:")) ? cols.filter((c) => c.key.startsWith("col:")).map((c) => ({ id: c.key, name: c.label })) : [];
  return (
    <div className="new-report-table" id={view.id} data-short={long ? undefined : ""}>
      <HeadSigns columns={heads} />
      {view.title ? <Section title={view.title} level={3}>{table}</Section> : table}
      {asks}
      {typing && <Dialog open title={`${typing.work}, ${typing.centreName}`} onClose={() => leave(() => setTyping(null))}><FastRowForm day={day} row={typing} done={() => { setTyping(null); router.refresh(); }} /></Dialog>}
      {editing && <Dialog open title={`Why is ${editing.mo || editing.moKey} late?`} onClose={() => leave(() => setEditing(null))}><LateNote day={day} of={editing} done={() => { setEditing(null); router.refresh(); }} /></Dialog>}
    </div>
  );
}
