"use client";

import { hrefWithLine, LINE_NAME } from "@/lib/domain/lines";
import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Printer } from "lucide-react";
import { Sums, Badge, Button, CountFilter, DataTable, Empty, Link, Loading, PageBar, SearchInput, Segmented, Select, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { useClosedRows } from "@/components/useSetParam";
import { LineSwitch } from "@/components/pages/LineSwitch";
import { OrdersViews } from "@/components/pages/OrdersViews";
import { ReasonForAll } from "@/components/pages/ReasonForAll";
import { StageBar } from "@/components/pages/StageBar";
import { useAddress, useGo } from "@/components/pages/useAddress";
import { TellStory } from "@/components/pages/helpers";
import { usePrinting } from "@/components/pages/usePrinting";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { partsMapHref, traceHref } from "@/lib/domain/links";
import { GROUP_BY, HELD_LABEL, HELD_ORDER, pastNotLate, segmentWord, type GroupBy, type HeldAt } from "@/lib/domain/orderBoard";
import { CHIPS, chipHolds, inOrder, orderHas, rowKeyOf as keyOf, waitsWords, type Chip, type OrderList as List, type OrderRow } from "@/lib/domain/orderList";
import { orderFlowOf } from "@/lib/domain/orderFlow";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { planWeekMatches, planWeekOptions } from "@/lib/domain/planWeek";
import { STATION_LABEL } from "@/lib/domain/stationList";
import { totals } from "@/lib/tracking/decideFirst";
import { orderStory } from "@/lib/tracking/pageStories";
import type { OrderDates } from "@/lib/tracking/orderDates";
import { QUICK_STATUSES, matchesQuickStatus, isQuickStatus } from "@/lib/domain/trackerFocus";

const OrdersDates = dynamic(() => import("@/components/pages/OrdersDates"), { ssr: false, loading: () => <Loading rows={8} /> });
const OrdersFlow = dynamic(() => import("@/components/pages/OrdersFlow"), { ssr: false, loading: () => <Loading rows={4} /> });
const NONE = "–", NO_MONTH = "—", NEAR = "near", UNSAID = "No reason yet";
const CHIP: Record<Chip, string> = { late: "Late", soon: "Will be late", unsaid: "No reason yet", week: "On the week plan", nomap: "No parts map" };
const BY: Record<GroupBy, string> = { held: "Group by station", bom: "Group by BoM", week: "Group by week", due: "Group by due day" };
const STATUS = [{ value: "hold", label: "On hold" }, ...QUICK_STATUSES.filter((s) => s.value !== "delayed"), { value: "closed", label: "Closed" }, { value: "all", label: "Open and closed" }];
/** What is still to do at the stage that holds an order whose units are all made. */
const TO_DO: Partial<Record<HeldAt, string>> = { Cut: "to cut", Pressing: "to press", Bending: "to bend", Welding: "to weld", ShotBlast: "to blast", Painting: "to paint", made: "to deliver" };
const days = (n: number) => `${formatFigure(n)} ${n === 1 ? "day" : "days"} late`;

/** Orders, By order (ADR 0134): an order a row, the latest first, with the component that holds it. Every filter is in
 *  the address. */
export function OrderList({ list, dates, focus, closed, mtrTo, shotUnplaced, weekNo, d, hasClosed, canNote }: {
  list: List; /** Each order's first paper and expected finish, read when they are drawn over their days. */ dates: Promise<Record<string, OrderDates> | "failed" | null> | null; focus: Record<string, string[]>; /** How many orders of the line are closed. */ closed: number;
  mtrTo: string | null; /** The week plan in work (transformers). */ weekNo: number | null; /** Components blasted that stand on no order, by component. */ shotUnplaced: Partial<Record<string, number>> | null; d: PageDay; hasClosed: boolean; canNote: boolean;
}) {
  const [find, setFind] = useAddress("find"), [only, setOnly] = useAddress("only"), [group, setGroup] = useAddress("by"), [held, setHeld] = useAddress("held");
  const [status, setStatus] = useAddress("status"), [monthAsked, setMonth] = useAddress("month"), [week, setWeek] = useAddress("week"), [kind, setKind] = useAddress("kind"), [why, setWhy] = useAddress("why");
  const { printing, print } = usePrinting(), loading = useClosedRows(status, hasClosed);
  const chip = CHIPS.find((c) => c === only) ?? null, by = GROUP_BY.find((g) => g === group) ?? null, near = group === NEAR;

  const months = useMemo(() => [...new Set(list.rows.flatMap((r) => r.months))].sort((a, b) => monthLabelSortKey(b) - monthLabelSortKey(a)), [list.rows]);
  // an address kept by hand may say the month alone; one no order has is no filter
  const month = monthAsked === NO_MONTH ? monthAsked : months.find((m) => m === monthAsked || m.split(" ")[0].toLowerCase() === monthAsked.toLowerCase()) ?? "";

  const listed = useMemo(() => list.rows.filter((r) => {
    if (status === "hold" ? r.held !== "hold" : status === "closed" ? r.held !== "closed" : status !== "all" && r.held === "closed") return false;
    if (isQuickStatus(status) && !matchesQuickStatus(focus[JSON.stringify([r.mo, r.bom, r.months])], status)) return false;
    if (month && !(month === NO_MONTH ? !r.months.length : r.months.includes(month))) return false;
    return (!week || planWeekMatches(r.planWeek, week)) && (!held || r.held === held) && (!kind || r.kva === kind) && (!find.trim() || orderHas(r, find.trim()));
  }), [list.rows, focus, status, month, week, held, kind, find]);
  const rows = useMemo(() => inOrder(listed.filter((r) => (!chip || chipHolds[chip](r)) && (!why || (r.late && (r.late.reason ?? UNSAID) === why))), near ? "near" : by), [listed, chip, why, by, near]);
  const reasons = useMemo(() => totals(listed.filter((r) => r.late), (r) => r.late!.reason ?? UNSAID, () => 1), [listed]);
  const kinds = useMemo(() => totals(list.rows.filter((r) => r.held !== "closed" && r.kva), (r) => r.kva, () => 1).sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true })), [list.rows]);
  const weeks = useMemo(() => (list.rows.some((r) => r.planWeek) ? planWeekOptions(list.rows.map((r) => r.planWeek)) : []), [list.rows]);
  const stations = HELD_ORDER.filter((h) => h === held || list.rows.some((r) => r.held === h));
  const picks = [find.trim(), chip, held, status, month, week, kind, why].filter(Boolean).length;
  const reset = () => { for (const set of [setFind, setOnly, setHeld, setStatus, setMonth, setWeek, setKind, setWhy]) set(""); };
  const hrefOf = (r: OrderRow) => dayHref(traceHref({ mo: r.mo, line: list.line }), d), asked = useSearchParams(), [node, setNode] = useState("");
  const kindOf = useCallback((k: string) => (list.line === "TR" && /^\d/.test(k) ? `${k} kVA` : k), [list.line]);
  const blasted = Object.values(shotUnplaced ?? {}).reduce<number>((n, q) => n + (q ?? 0), 0);
  const columns = columnsOf(list, d, hrefOf), go = useGo(), drawn = asked.get("as") === "dates" && dates ? "dates" : asked.get("as") === "flow" ? "flow" : "";
  const flow = useMemo(() => (drawn === "flow" ? orderFlowOf(rows.map((x) => x.row), kindOf) : null), [drawn, rows, kindOf]);
  const inNode = useMemo(() => (flow && flow.nodes.some((n) => n.id === node) ? new Set(flow.links.filter((l) => l.from === node || l.to === node).flatMap((l) => l.rows)) : null), [flow, node]);

  const story = useMemo(() => orderStory(list.rows, (c) => dayHref(`${hrefWithLine("/orders", list.line)}&view=order&only=${c}`, d), (mo) => dayHref(traceHref({ mo, line: list.line }), d)), [list, d]);
  return (
    <DataPage
      title="Orders"
      strip={<>
        <TellStory page="orders" story={story} />
        <PageBar label="Orders: views, line and filters" views={<OrdersViews here="order" d={d} line={list.line} />}
          filters={<>
            <LineSwitch line={list.line} />
            <SearchInput label="Search in these orders" placeholder="Filter these orders" value={find} onChange={setFind} />
            <Segmented label="Drawn as" value={drawn || "list"} onChange={(v) => go({ as: v === "list" ? "" : v })} options={[{ value: "list", label: "List" }, { value: "dates", label: "Over their days" }, { value: "flow", label: "Where they stand" }]} />
          </>} on={find.trim() ? 1 : 0}
          actions={!drawn && <Button className="new-wide-only" icon={<Printer size={16} aria-hidden />} disabled={!rows.length} onClick={print}>Print this list</Button>} />
        <div className="new-filters">
          <CountFilter label="Show only" value={chip ? [chip] : []} onChange={(v) => setOnly(v.find((x) => x !== chip) ?? "")}
            options={CHIPS.map((c) => ({ value: c, label: c === "week" && weekNo ? `On week ${weekNo}'s plan` : CHIP[c], count: listed.filter(chipHolds[c]).length })).filter((c) => c.count || c.value === chip || c.value === "late")} />
          <div className="new-picks">
          <Select aria-label="Group the orders" value={near ? NEAR : by ?? ""} onChange={(e) => setGroup(e.target.value)} placeholder="Latest first" options={[{ value: NEAR, label: "Closest to finished first" }, ...GROUP_BY.map((g) => ({ value: g, label: BY[g] }))]} />
          {kinds.length > 1 && <Select aria-label={list.line === "TR" ? "Size" : "Product"} value={kind} onChange={(e) => setKind(e.target.value)} placeholder={list.line === "TR" ? "Every size" : "Every product"} options={kinds.map(([k, n]) => ({ value: k, label: `${k}${list.line === "TR" ? " kVA" : ""} (${formatFigure(n)})` }))} />}
          <Select aria-label="Held at" value={held} onChange={(e) => setHeld(e.target.value)} placeholder="Held at: any" options={stations.map((h) => ({ value: h, label: HELD_LABEL[h] }))} />
          {reasons.length > 0 && <Select aria-label="Why late" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why late: any" options={reasons.map(([r, n]) => ({ value: r, label: `${r} (${formatFigure(n)})` }))} />}
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Open orders" options={STATUS.map((s) => (s.value === "closed" ? { ...s, label: `Closed (${formatFigure(closed)})` } : { ...s }))} />
          <Select aria-label="Plan month" value={month} onChange={(e) => setMonth(e.target.value)} placeholder="Every plan month" options={[...months.map((m) => ({ value: m, label: m })), ...(list.rows.some((r) => !r.months.length) ? [{ value: NO_MONTH, label: "No month" }] : [])]} />
          {weeks.length > 0 && <Select aria-label="Plan week" value={week} onChange={(e) => setWeek(e.target.value)} placeholder="Every week" options={weeks.map((w) => ({ value: w.value, label: w.label }))} />}
          {picks > 0 && <Button variant="quiet" onClick={reset}>Clear</Button>}
          </div>
        </div>
      </>}
      table={drawn && !rows.length ? <Empty title="No order matches these filters" action={<Button onClick={reset}>Clear the filters</Button>} /> : drawn === "dates" ? <OrdersDates rows={rows.map((x) => x.row)} dates={dates!} d={d} nameOf={kindOf} hrefOf={hrefOf} /> : <div className="new-list">
        {flow && <OrdersFlow flow={flow} line={list.line} open={inNode ? node : ""} orders={inNode?.size ?? 0} onOpen={setNode} />}
        <DataTable key={list.line} fill={!printing && !drawn} full phone="cards" name={`orders-by-order-${list.line.toLowerCase()}`} label={`Orders, ${LINE_NAME[list.line]}`} noun={{ one: "order", other: "orders" }}
          columns={columns} rows={inNode ? rows.filter((x) => inNode.has(keyOf(x.row))) : rows} rowKey={(x) => keyOf(x.row)} busy={loading}
          groupBy={by ? { key: (x) => x.group, head: (name, all) => <GroupHead week={by === "bom" && chip !== "week" ? weekNo : null} name={name} rows={all.map((x) => x.row)} /> } : undefined}
          bulk={canNote ? (picked, clear) => <><Sums items={[{ label: "Left", amounts: picked.map((x) => ({ value: x.row.left, unit: "units" })) }]} /><ReasonForAll day={d.day} rows={picked.map((x) => x.row)} done={clear} /></> : undefined}
          onExport={(shown) => void downloadXlsx(excelRows(shown.map((x) => x.row), list, weekNo), `Orders ${list.line} ${d.day}`, "Orders")}
          empty={loading ? <Empty title="Reading the closed orders">They come in a moment.</Empty> : picks ? <Empty title="No order matches these filters" action={<Button onClick={reset}>Clear the filters</Button>}>The box on top finds any order.</Empty> : <Empty title="No open order on this line">Its plan is finished, or none is in yet.</Empty>}
          note={<>Each bar: {list.reads}. Shaded = what holds the order. Late as of {formatDayShort(d.day)}{mtrTo && list.line === "TR" ? `, counted to the last MTR, ${formatDayShort(mtrTo)}` : ""}.{blasted > 0 ? ` ${formatFigure(blasted)} blasted on no order.` : ""}</>} />
      </div>}
    />
  );
}

type Line = { row: OrderRow; group: string };

/** A group's own row: how many orders, and how many of them late. What is left stands under its head. */
function GroupHead({ name, rows, week }: { name: string; week: number | null; rows: readonly OrderRow[] }) {
  const late = rows.filter((r) => r.late).length, promised = week ? rows.filter((r) => r.inWeek).length : 0;
  return <span className="new-two"><b>{name}</b><span className="hd-muted">{formatFigure(rows.length)} {rows.length === 1 ? "order" : "orders"}{late ? `, ${formatFigure(late)} late` : ""}{promised ? `, ${formatFigure(promised)} on week ${week}'s plan` : ""}</span></span>;
}
const leftOf = (rows: Line[]) => <><b>{formatFigure(rows.reduce((n, { row }) => n + row.left, 0))}</b> of {formatFigure(rows.reduce((n, { row }) => n + row.required, 0))}</>;

function columnsOf(list: List, d: PageDay, hrefOf: (r: OrderRow) => string): Column<Line>[] {
  return [
    { id: "mo", header: "Order", value: ({ row: r }) => r.mo, width: 170, pinned: true, cell: ({ row: r }) => (
      <span className="new-two"><Link href={hrefOf(r)}><b>{r.mo}</b></Link><span className="hd-muted">{r.bom}{r.urgent || r.priority ? <> <Badge>Urgent</Badge></> : null}{r.noMap ? <> <Link href={partsMapHref(list.line, r.bom)}>No parts map</Link></> : null}</span></span>) },
    { id: "left", header: "Left", value: ({ row: r }) => r.left, kind: "number", width: list.line === "TR" ? 100 : 130, total: leftOf, cell: ({ row: r }) => (
      <span className="new-two"><span><b>{formatFigure(r.left)}</b> of {formatFigure(r.required)}</span>{r.after && <span className="hd-muted">{formatFigure(r.after.units)} {TO_DO[r.after.at] ?? "to finish"}</span>}</span>) },
    { id: "due", header: "Due", value: ({ row: r }) => r.due, kind: "date", width: 125, cell: ({ row: r }) => (
      <span className="new-two"><span>{r.due ? formatDayShort(r.due) : NONE}</span>
        {r.late ? <Status tone="danger">{days(r.late.daysLate)}</Status> : r.expected ? <Status tone="warning">Expected {formatDayShort(r.expected)}</Status>
          : pastNotLate({ ...r, late: false }, d.day) ? <span className="hd-muted" title="What the weekly sheet dated for this order is made. What is left is on no weekly sheet, so it does not count as late.">Off the weekly sheet</span> : null}</span>) },
    { id: "held", header: "Held at", value: ({ row: r }) => HELD_LABEL[r.held], width: 145, cell: ({ row: r }) => (
      <span className="new-two"><span>{HELD_LABEL[r.held]}</span>{r.heldPart && <span className="hd-muted">{r.heldPart}{r.waits ? `: ${lower(waitsWords(r.waits))}` : ""}</span>}{r.most && <span>Most at {STATION_LABEL[r.most.station].toLowerCase()}: {formatFigure(r.most.units)}</span>}</span>) },
    { id: "why", header: "Why late", value: ({ row: r }) => (r.late ? r.late.reason ?? UNSAID : null), width: 115, cell: ({ row: r }) => (!r.late ? NONE : <span className="new-two">{r.late.reason ? <span>{r.late.reason}</span> : <span className="hd-muted" title={r.late.words || undefined}>No reason yet</span>}{r.late.says && r.left > 0 && <Status tone="warning"><span title="Its newest note says it is done">{formatFigure(r.left)} still open</span></Status>}</span>) },
    ...list.columns.map((c): Column<Line> => ({ id: c.key, header: c.label, value: ({ row: r }) => r.cells[c.key]?.done ?? null, filterable: false, width: 89, cell: ({ row: r }) => <StageBar cell={r.cells[c.key]} /> })),
  ];
}
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

/** The orders as a sheet: every component's stages as columns, so the file holds what the bars draw. */
function excelRows(rows: readonly OrderRow[], list: List, week: number | null): Record<string, string | number>[] {
  const line = (r: OrderRow): Record<string, string | number> => ({
    Order: r.mo, BoM: r.bom, [list.line === "TR" ? "KVA" : "Product"]: r.kva, SOI: r.soi, "Plan months": r.months.join(", "), Week: r.planWeek ?? "", ...(week ? { [`On week ${week}'s plan`]: r.inWeek ? "Yes" : "" } : {}), ...Object.fromEntries(r.facts.map((f) => [f.label, f.value])),
    Required: r.required, Made: r.made, Left: r.left, Status: r.status, Due: r.due ?? "", "Days late": r.late?.daysLate ?? "", Expected: r.expected ?? "",
    "Held at": HELD_LABEL[r.held], "Held by": r.heldPart, Waits: r.waits ? waitsWords(r.waits) : "", "Why late": r.late?.reason ?? "", "Recovery plan": r.recovery ?? "", "Promised for": r.late?.promised ?? "",
    ...Object.fromEntries(list.columns.flatMap((c) => (r.cells[c.key]?.segments ?? []).map((s) => [`${c.label} ${segmentWord(s.stage)}`, s.done]))),
  });
  const total = (k: "required" | "made" | "left") => rows.reduce((n, r) => n + r[k], 0);
  return [...rows.map(line), { Order: "Total", Required: total("required"), Made: total("made"), Left: total("left") }];
}
