"use client";

import { useCallback, useMemo } from "react";
import { Badge, Button, Combobox, DataTable, Empty, Field, Link, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { LineSwitch } from "@/components/pages/LineSwitch";
import { useLookList } from "@/components/pages/panel/lookStore";
import { PlanLists, PlansTabs } from "@/components/pages/plans/PlansTabs";
import { Strip } from "@/components/pages/strip/Strip";
import { useAddress, useGo } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { shortMo } from "@/lib/domain/look";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { GRID_STATE, NO_MONTH, gridSays, stateSays, waitsSays, idleSays, type GridRow, type GridState, type GridStep, type PlanGrid } from "@/lib/domain/planGrid";

const NONE = "–";
const many = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
/** Past so many BoMs what is not begun and what is finished stand closed, so the work in hand is seen at once. */
const LONG = 20;

/** A line of the table: a BoM, or one of its orders under it (`of` = the BoM). */
interface Line { key: string; row: GridRow; of: GridRow | null; open: boolean }
const wholeOf = (rows: readonly Line[]) => rows.filter((l) => !l.of);

/** Plans, The plan (#1459): a month plan of one line: a row a BoM, its orders inside it, and how many of its units have
 *  passed each stage of each component. Full is green, the cell an order waits at stands out, an empty cell is no work of
 *  the order. Late first; what is not cut and what is finished come after. */
export function PlanGridPage({ grid, months, mtrTo, line, lines, d }: { grid: PlanGrid | null; months: string[]; mtrTo: string | null; line: ProductLine; lines: readonly ProductLine[]; d: PageDay }) {
  const go = useGo(), { printing, print } = usePrinting();
  const [find, setFind] = useAddress("find"), [unfolded, setUnfolded] = useAddress("open"), [allRaw, setAll] = useAddress("orders"), all = allRaw === "1";
  const needle = find.trim().toLowerCase();
  const rows = useMemo(() => {
    const has = (r: GridRow) => [r.bom, r.mo, r.type].some((w) => w.toLowerCase().includes(needle)), opened = new Set(unfolded.split(",").filter(Boolean));
    return (grid?.rows ?? []).flatMap((row): Line[] => {
      const own = row.orders.filter((o) => o.mo.toLowerCase().includes(needle)), byOrder = !!needle && !has(row) && own.length > 0;
      if (needle && !has(row) && !byOrder) return [];
      const open = row.orders.length > 0 && (all || byOrder) !== opened.has(row.key);
      return [{ key: row.key, row, of: null, open }, ...(open ? (byOrder ? own : row.orders).map((o) => ({ key: o.key, row: o, of: row, open })) : [])];
    });
  }, [grid, needle, unfolded, all]);
  const hrefOf = useCallback((r: GridRow) => dayHref(traceHref({ ...(r.mo ? { mo: r.mo } : { bom: r.bom }), line }), d), [line, d]);
  useLookList(useMemo(() => rows.map((l) => hrefOf(l.row)), [rows, hrefOf]));
  const fold = (key: string) => { const s = new Set(unfolded.split(",").filter(Boolean)); if (!s.delete(key)) s.add(key); setUnfolded([...s].join(",")); };
  const long = (grid?.rows.length ?? 0) > LONG;
  const strip = <Strip label="Plans" views={<PlansTabs here="plan" d={d} week={lines.includes("TR")} />} sub={<PlanLists here="plan" d={d} />}
    line={lines.length > 1 && <LineSwitch line={line} />}
    filters={grid && <Field hideLabel label="Plan month"><Combobox label="Plan month" value={grid.month || NO_MONTH} options={months.map((m) => ({ value: m || NO_MONTH, label: m || "No month" }))} onChange={(m) => { if (m) go({ month: m, open: "" }); }} /></Field>}
    find={{ label: "Search in this plan", placeholder: "BoM or order", value: find, onChange: setFind }} on={needle ? 1 : 0} onClear={() => setFind("")}
    print={{ run: print, off: !rows.length }} excel={{ off: !grid, run: () => grid && downloadXlsx(sheetOf(grid), `Plan ${line} ${grid.month} ${d.day}`, `${line} ${grid.month}`) }} />;
  return (
    <DataPage
      title={grid ? gridSays(grid) : `${LINE_NAME[line]}: no plan`}
      strip={<>{strip}{grid && <div className="plan-head"><h2>{gridSays(grid)}</h2><Legend /></div>}</>}
      table={<div className="new-list plan-grid" data-tight={line === "MB" || undefined}>
        <DataTable key={`${line}|${all}`} name={`plan-grid-${line}`} fill={!printing} full label={grid ? gridSays(grid) : "The plan"} noun={{ one: "row", other: "rows" }} columns={grid ? columnsOf(grid, hrefOf, fold) : []} rows={rows} rowKey={(l) => l.key} rowTone={(l) => (l.row.state === "late" ? "danger" : undefined)}
          toolbar={grid?.rows.some((r) => r.orders.length) && <Button aria-pressed={all} onClick={() => { setUnfolded(""); setAll(all ? "" : "1"); }}>Every order</Button>}
          groupBy={{
            key: (l) => (l.of ?? l.row).state, narrowed: needle,
            closed: (s) => !printing && long && (s === "idle" || s === "done"),
            head: (s, own) => { const boms = wholeOf(own), left = boms.reduce((n, l) => n + l.row.left, 0); return <span className="new-day-head"><b>{GRID_STATE[s as GridState]}</b><span className="hd-muted">{many(boms.length, "BoM")}{left > 0 && `, ${many(left, "unit")} left`}</span></span>; },
          }}
          empty={grid ? <Empty title="Nothing in this plan matches" action={<Button onClick={() => setFind("")}>Clear the search</Button>}>Another month or line may hold it.</Empty> : <Empty title={`No plan of the ${LINE_NAME[line]} yet`}>It shows once its file is in.</Empty>}
          note={<>Whole units that have passed each stage. Press a BoM for its parts, a number of orders for each of them.{line === "TR" && mtrTo && ` Counted to the last MTR, ${formatDayShort(mtrTo)}.`}</>} />
      </div>}
    />
  );
}

function Legend() {
  return <span className="hd-muted"><span><i data-is="done" />Done so far</span><span><i data-is="waits" />Waits here</span><span><i />Empty: not needed</span></span>;
}

function columnsOf(g: PlanGrid, hrefOf: (r: GridRow) => string, fold: (key: string) => void): Column<Line>[] {
  /** A BoM's figure sorts its orders with it. */
  const ofBom = (l: Line) => l.of ?? l.row, total = (of: (r: GridRow) => number) => (rows: Line[]) => formatFigure(wholeOf(rows).reduce((n, l) => n + of(l.row), 0));
  const share = (r: Pick<GridRow, "made" | "required">) => (r.required ? Math.floor((r.made / r.required) * 100) / 100 : 0);
  /** The eight parts of a box take the whole window: its share and its words wait among the hidden columns, and how late it is stands under its name. */
  const tight = g.line === "MB";
  /** A step whose total has five digits takes the room for them. */
  const wide = (id: string) => g.rows.reduce((n, r) => n + (r.cells[id]?.done ?? 0), 0) >= 10_000;
  const figure = { kind: "number" as const, filterable: false, sortable: false };
  return [
    { id: "bom", header: "BoM", value: (l) => ofBom(l).bom, width: tight ? 206 : 182, pinned: true, filterable: false, cell: (l) => <Name l={l} late={tight} href={hrefOf(l.row)} onFold={() => fold(l.key)} /> },
    { id: "needed", header: "Needed", value: (l) => ofBom(l).required, kind: "number", width: tight ? 58 : 62, filterable: false, cell: (l) => formatFigure(l.row.required), total: total((r) => r.required) },
    { id: "made", header: "Finished", value: (l) => ofBom(l).made, kind: "number", width: tight ? 60 : 66, filterable: false, cell: (l) => <b>{formatFigure(l.row.made)}</b>, total: total((r) => r.made) },
    { id: "share", header: "%", value: (l) => share(ofBom(l)), kind: "number", width: 46, hidden: tight, filterable: false, cell: (l) => formatPercent(share(l.row)), total: (rows) => { const own = wholeOf(rows).map((l) => l.row); return formatPercent(share({ made: own.reduce((n, r) => n + r.made, 0), required: own.reduce((n, r) => n + r.required, 0) })); } },
    ...(!g.fins ? [] : [{ id: "fins", header: "Fins", ...figure, value: (l: Line) => (typeof l.row.fins === "object" ? l.row.fins?.done ?? null : null), of: (l: Line) => (typeof l.row.fins === "object" ? l.row.fins?.need : null), applies: (l: Line) => l.row.fins !== null, width: 46,
      cell: (l: Line) => (l.row.fins === "outside" ? <Outside /> : l.row.fins!.done ? formatFigure(l.row.fins!.done) : <span className="hd-muted">{NONE}</span>), total: total((r) => (typeof r.fins === "object" ? r.fins?.done ?? 0 : 0)) }]),
    ...g.steps.map((s): Column<Line> => ({
      id: s.id, header: s.head, group: s.label, ...figure, width: !tight ? 39 : wide(s.id) ? 51 : 42,
      value: (l) => l.row.cells[s.id]?.done ?? null, of: (l) => l.row.cells[s.id]?.need, applies: (l) => !!l.row.cells[s.id] || l.row.outside.includes(s.part),
      cell: (l) => { const c = l.row.cells[s.id]; return !c ? <Outside /> : l.row.waits === s.id ? <span className="plan-waits" title="It waits here">{formatFigure(c.done)}<span className="hd-sr"> waits here</span></span> : c.done ? formatFigure(c.done) : <span className="hd-muted">{NONE}</span>; },
      total: total((r) => r.cells[s.id]?.done ?? 0),
    })),
    { id: "status", header: "Where it stands", value: (l) => stateSays(ofBom(l)), width: 128, hidden: tight, filterable: false, sortable: false, cell: (l) => <Stands r={l.row} steps={g.steps} /> },
  ];
}

function Name({ l, late, href, onFold }: { l: Line; /** Says how late it is too. */ late: boolean; href: string; onFold: () => void }) {
  const r = l.row, urgent = r.urgent && r.state !== "done" && <> <Badge>Urgent</Badge></>, said = late && r.state === "late" && <>, <span className="plan-late">{stateSays(r)}</span></>;
  if (l.of) return <span><span className="hd-muted" aria-hidden>↳ </span><Link href={href}>{shortMo(r.mo)}</Link>{urgent}{said}</span>;
  return (
    <span className="new-two order-name">
      <span><Link href={href}><b>{r.bom || r.mo}</b></Link>{urgent}</span>
      <span className="hd-muted">{r.type}, {r.orders.length ? <button type="button" className="new-link" aria-expanded={l.open} onClick={onFold}>{many(r.orders.length, "order")}</button> : shortMo(r.mo)}{said}</span>
    </span>
  );
}
const Outside = () => <span className="hd-muted" title="Bought outside: no work here">OSP</span>;
function Stands({ r, steps }: { r: GridRow; steps: readonly GridStep[] }) {
  const at = waitsSays(r, steps), idle = idleSays(r);
  return <span className="new-two">{r.state === "late" ? <span className="plan-late">{stateSays(r)}</span> : (!at || r.state !== "work") && <span>{stateSays(r)}</span>}{at && <span className={r.state === "late" ? "hd-muted" : undefined}>{at}</span>}{idle && <span className="hd-muted">{idle}</span>}</span>;
}

/** The plan as a sheet: a row an order, every BoM's. */
function sheetOf(g: PlanGrid): Record<string, string | number>[] {
  return g.rows.flatMap((r) => (r.orders.length ? r.orders : [r])).map((o) => ({
    BoM: o.bom, Order: o.mo, Type: o.type, Needed: o.required, Finished: o.made, Left: o.left,
    ...(g.fins ? { Fins: o.fins === "outside" ? "OSP" : o.fins?.done ?? "" } : {}),
    ...Object.fromEntries(g.steps.map((s) => [`${s.label} ${s.head.toLowerCase()}`, o.cells[s.id]?.done ?? (o.outside.includes(s.part) ? "OSP" : "")])),
    "Waits at": waitsSays(o, g.steps) || idleSays(o), Status: stateSays(o), Due: o.due ?? "",
  }));
}
