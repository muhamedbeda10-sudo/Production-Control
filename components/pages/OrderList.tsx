"use client";

import { LINE_NAME } from "@/lib/domain/lines";
import { useCallback, useMemo } from "react";
import { Sums, Badge, Button, CountFilter, DataTable, Empty, Link, Select, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { useClosedRows } from "@/components/useSetParam";
import { OrderName, SameBom, bomCounts, orderWords } from "@/components/pages/OrderName";
import { LineSwitch } from "@/components/pages/LineSwitch";
import { ReasonForAll } from "@/components/pages/ReasonForAll";
import { StageBar } from "@/components/pages/StageBar";
import { useAddress } from "@/components/pages/useAddress";
import { useLater } from "@/components/pages/useLater";
import { usePrinting } from "@/components/pages/usePrinting";
import { useLookList } from "@/components/pages/panel/lookStore";
import { useMoved, type MovedOf } from "@/components/pages/orders/useMoved";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { endSays, expectedSays } from "@/lib/domain/orderEnd";
import { ordersHref, partsMapHref, traceHref } from "@/lib/domain/links";
import { GROUP_BY, HELD_LABEL, HELD_ORDER, pastNotLate, segmentWord, type GroupBy, type HeldAt } from "@/lib/domain/orderBoard";
import { CHIPS, chipHolds, inOrder, orderHas, rowKeyOf as keyOf, waitsWords, type Chip, type OrderList as List, type OrderRow } from "@/lib/domain/orderList";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { planWeekMatches, planWeekOptions } from "@/lib/domain/planWeek";
import { STATION_LABEL } from "@/lib/domain/stationList";
import type { OrdersByOrder } from "@/lib/server/ordersByStation";
import { totals } from "@/lib/tracking/workRules";
import { QUICK_STATUSES, matchesQuickStatus, isQuickStatus } from "@/lib/domain/trackerFocus";
import { Strip } from "@/components/pages/strip/Strip";
import { Choice } from "@/components/pages/strip/Choice";
import { Choices, useBoms, useChoices } from "@/components/pages/strip/Choices";
import { useShown } from "@/components/pages/strip/useShown";
import { DrawnFirst } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane } from "@/components/pages/Lanes";
import { OrdersInside, OrdersTabs } from "@/components/pages/orders/OrdersTabs";

const NONE = "–", NO_MONTH = "—", NEAR = "near", UNSAID = "No reason yet";
const CHIP: Record<Chip, string> = { late: "Late", soon: "Will be late", unsaid: "No reason yet", week: "On the week plan", nomap: "No parts map" };
const BY: Record<GroupBy, string> = { held: "Group by station", bom: "Group by BoM", week: "Group by week", due: "Group by due day" };
const STATUS = [{ value: "hold", label: "On hold" }, ...QUICK_STATUSES.filter((s) => s.value !== "delayed"), { value: "closed", label: "Closed" }, { value: "all", label: "Open and closed" }];
/** What is still to do at the stage that holds an order whose units are all made. */
const TO_DO: Partial<Record<HeldAt, string>> = { Cut: "to cut", Pressing: "to press", Bending: "to bend", Welding: "to weld", ShotBlast: "to blast", Painting: "to paint", made: "to deliver" };
const days = (n: number) => `${formatFigure(n)} ${n === 1 ? "day" : "days"} late`;

/** Orders, By order (ADR 0134): an order a row, the latest first, with the component that holds it. Every filter is in
 *  the address. */
export function OrderList({ feed, later, weekNo, d, hasClosed, canNote }: {
  feed: OrdersByOrder; /** The same orders with their expected finish, while it is still being read. */ later: Promise<OrdersByOrder> | null;
  /** The week plan in work (transformers). */ weekNo: number | null; d: PageDay; hasClosed: boolean; canNote: boolean;
}) {
  const { dated, list, focus, closed, mtrTo, shotUnplaced } = useLater(feed, later);
  const [find, setFind] = useAddress("find"), [only, setOnly] = useAddress("only"), [group, setGroup] = useAddress("by");
  const [status, setStatus] = useAddress("status"), [held, setHeld] = useChoices("held", HELD_ORDER), [monthRaw] = useAddress("month");
  const { printing, print } = usePrinting(), loading = useClosedRows(status, hasClosed);
  const chip = CHIPS.find((c) => c === only) ?? null, by = GROUP_BY.find((g) => g === group) ?? null, near = group === NEAR;

  const months = useMemo(() => [...new Set(list.rows.flatMap((r) => r.months))].sort((a, b) => monthLabelSortKey(b) - monthLabelSortKey(a)), [list.rows]);
  const noMonth = list.rows.some((r) => !r.months.length), [monthsPicked, setMonth] = useChoices("month", [...months, NO_MONTH]);
  // an address kept by hand may say the month alone, or a week another way
  const month = monthsPicked.some((m) => m === NO_MONTH || months.includes(m)) || !monthRaw ? monthsPicked : months.filter((m) => m.split(" ")[0].toLowerCase() === monthRaw.toLowerCase()).slice(0, 1);
  const weeks = useMemo(() => (list.rows.some((r) => r.planWeek) ? planWeekOptions(list.rows.map((r) => r.planWeek)) : []), [list.rows]);
  const [week, setWeek] = useChoices("week", weeks.map((w) => w.value));
  const kinds = useMemo(() => totals(list.rows.filter((r) => r.held !== "closed" && r.kva), (r) => r.kva, () => 1).sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true })), [list.rows]);
  const [kind, setKind] = useChoices("kind", kinds.map(([k]) => k));
  const bom = useBoms(useMemo(() => list.rows.filter((r) => status !== "" || r.held !== "closed"), [list.rows, status])), asked = JSON.stringify([month, week, held, kind, bom.boms]);

  const picked = useMemo(() => list.rows.filter((r) => {
    if (status === "hold" ? r.held !== "hold" : status === "closed" ? r.held !== "closed" : status !== "all" && r.held === "closed") return false;
    if (isQuickStatus(status) && !matchesQuickStatus(focus[JSON.stringify([r.mo, r.bom, r.months])], status)) return false;
    if (month.length && !month.some((m) => (m === NO_MONTH ? !r.months.length : r.months.includes(m)))) return false;
    return (!week.length || week.some((w) => planWeekMatches(r.planWeek, w))) && (!held.length || held.includes(r.held)) && bom.holds(r) && (!kind.length || kind.includes(r.kva)) && (!find.trim() || orderHas(r, find.trim()));
  }), [list.rows, focus, status, asked, find]); // eslint-disable-line react-hooks/exhaustive-deps -- `asked` is the five lists, which are new at each drawing
  const moved = useMoved(picked, d), listed = moved.rows;
  const reasons = useMemo(() => totals(listed.filter((r) => r.late), (r) => r.late!.reason ?? UNSAID, () => 1), [listed]);
  const [why, setWhy] = useChoices("why", reasons.map(([r]) => r)), whyKey = why.join(",");
  const rows = useMemo(() => inOrder(listed.filter((r) => (!chip || chipHolds[chip](r)) && (!why.length || (r.late && why.includes(r.late.reason ?? UNSAID)))), near ? "near" : by), [listed, chip, whyKey, by, near]); // eslint-disable-line react-hooks/exhaustive-deps -- `whyKey` is `why`
  const { onShown, shown } = useShown(rows, (x) => keyOf(x.row));
  const stations = HELD_ORDER.filter((h) => held.includes(h) || list.rows.some((r) => r.held === h));
  const picks = [find.trim(), chip, status, held.length, month.length, week.length, kind.length, bom.boms.length, why.length].filter(Boolean).length;
  const reset = () => { for (const set of [setFind, setOnly, setStatus]) set(""); for (const set of [setHeld, setMonth, setWeek, setKind, setWhy]) set([]); bom.clear(); };
  const hrefOf = useCallback((r: OrderRow) => dayHref(traceHref({ mo: r.mo, line: list.line }), d), [list.line, d]);
  useLookList(useMemo(() => rows.map((x) => hrefOf(x.row)), [rows, hrefOf]));
  const same = useMemo(() => bomCounts(list.rows.filter((r) => r.held !== "closed")), [list.rows]);
  const blasted = Object.values(shotUnplaced ?? {}).reduce<number>((n, q) => n + (q ?? 0), 0);
  const lanes: Lane[] = HELD_ORDER.map((h) => ({ key: h, title: HELD_LABEL[h], href: h in STATION_LABEL ? dayHref(`${ordersHref("station", list.line)}&at=${h}`, d) : undefined, cards: rows.filter((x) => x.row.held === h).map(({ row: r }) => ({
    key: keyOf(r), bom: r.bom, mo: r.mo, line: list.line, href: hrefOf(r), n: r.left, word: `of ${formatFigure(r.required)} left`, part: r.required ? 1 - r.left / r.required : undefined, tone: r.late ? "bad" as const : r.expected ? "warn" as const : "rest" as const,
    says: r.late ? days(r.late.daysLate) : r.expected ? `Expected ${formatDayShort(r.expected)}, due ${r.due ? formatDayShort(r.due) : "earlier"}` : r.due ? `Due ${formatDayShort(r.due)}` : undefined })) }));
  const chips = <CountFilter label="Show only" value={chip ? [chip] : []} onChange={(v) => setOnly(v.find((x) => x !== chip) ?? "")}
    options={CHIPS.map((c) => ({ value: c, label: c === "week" && weekNo ? `On week ${weekNo}'s plan` : c === "soon" && !dated ? "Will be late, being worked out" : CHIP[c], count: listed.filter(chipHolds[c]).length })).filter((c) => c.count || c.value === chip || c.value === "late" || (c.value === "soon" && !dated))} />;
  const columns = columnsOf(list, d, hrefOf, moved.cell, same, by === "bom");

  return (
    <DataPage
      title="Orders"
      strip={<>
        <Strip label="Orders" views={<OrdersTabs here="order" d={d} />} sub={<OrdersInside here="order" d={d} />} line={<LineSwitch line={list.line} />} on={picks} onClear={reset}
          filters={<>
            {bom.pick}
            {(kinds.length > 1 || kind.length > 0) && <Choices label={list.line === "TR" ? "Size" : "Product"} value={kind} onChange={setKind} options={kinds.map(([k, n]) => ({ value: k, label: `${k}${list.line === "TR" ? " kVA" : ""}`, count: n }))} />}
            <Choices label="Held at" value={held} onChange={setHeld} options={stations.map((h) => ({ value: h, label: HELD_LABEL[h] }))} />
            {(reasons.length > 0 || why.length > 0) && <Choices label="Why late" value={why} onChange={setWhy} options={reasons.map(([r, n]) => ({ value: r, label: r, count: n }))} />}
            <Choice label="Status" all="Open orders" value={status} onChange={setStatus} options={STATUS.map((s) => (s.value === "closed" ? { ...s, count: closed } : { ...s }))} />
            <Choices label="Plan month" value={month} onChange={setMonth} options={[...months.map((m) => ({ value: m, label: m })), ...(noMonth ? [{ value: NO_MONTH, label: "No month" }] : [])]} />
            {(weeks.length > 0 || week.length > 0) && <Choices label="Week" value={week} onChange={setWeek} options={weeks.map((w) => ({ value: w.value, label: w.label }))} />}
          </>}
          find={{ label: "Search in these orders", placeholder: "BoM or order", value: find, onChange: setFind }}
          print={{ run: print, off: !rows.length }} excel={{ run: () => downloadXlsx(excelRows(shown().map((x) => x.row), list, weekNo), `Orders ${list.line} ${d.day}`, "Orders"), off: !rows.length }} />
        {moved.bar && <div className="new-filters">{moved.bar}</div>}
      </>}
      table={<DrawnFirst name="orders.all" plain={printing || loading} question={`Where does each open order of the ${LINE_NAME[list.line].toLowerCase().replace(/^lv/, "LV")} stand?`} drawing={<><div className="drawn-pick">{chips}</div>{rows.length ? <Lanes label="Orders by the station that holds them" lanes={lanes} /> : <Empty title="No order matches these filters" action={picks ? <Button onClick={reset}>Clear the filters</Button> : undefined}>The box on top finds any order.</Empty>}</>} table={<div className="new-list">
        <DataTable key={list.line} fill={!printing} full phone="cards" name={`orders-by-order-${list.line.toLowerCase()}`} label={`Orders, ${LINE_NAME[list.line]}`} noun={{ one: "order", other: "orders" }}
          toolbar={<>
            {chips}
            <span className="new-pick"><Select aria-label="Group the orders" value={near ? NEAR : by ?? ""} onChange={(e) => setGroup(e.target.value)} placeholder="Latest first" options={[{ value: NEAR, label: "Closest to finished first" }, ...GROUP_BY.map((g) => ({ value: g, label: BY[g] }))]} /></span>
          </>}
          onShown={onShown} columns={columns} rows={rows} rowKey={(x) => keyOf(x.row)} busy={loading}
          groupBy={by ? { key: (x) => x.group, head: (name, all) => <GroupHead week={by === "bom" && chip !== "week" ? weekNo : null} name={name} rows={all.map((x) => x.row)} /> } : undefined}
          bulk={canNote ? (picked, clear) => <><Sums items={[{ label: "Left", amounts: picked.map((x) => ({ value: x.row.left, unit: "units" })) }]} /><ReasonForAll day={d.day} rows={picked.map((x) => x.row)} done={clear} /></> : undefined}
          empty={loading ? <Empty title="Reading the closed orders">They come in a moment.</Empty> : picks ? <Empty title="No order matches these filters" action={<Button onClick={reset}>Clear the filters</Button>}>The box on top finds any order.</Empty> : <Empty title="No open order on this line">Its plan is finished, or none is in yet.</Empty>}
          note={<>Each bar: {list.reads}. Shaded = what holds the order. Late as of {formatDayShort(d.day)}{mtrTo && list.line === "TR" ? `, counted to the last MTR, ${formatDayShort(mtrTo)}` : ""}.{blasted > 0 ? ` ${formatFigure(blasted)} blasted on no order.` : ""}</>} />
      </div>} />}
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

function columnsOf(list: List, d: PageDay, hrefOf: (r: OrderRow) => string, moved: MovedOf<OrderRow>["cell"], same: ReadonlyMap<string, number>, /** Its orders stand under their BoM already. */ byBom: boolean): Column<Line>[] {
  return [
    { id: "mo", header: "BoM", value: ({ row: r }) => orderWords(r.bom, r.mo), width: list.line === "TR" ? 170 : 235, pinned: true, cell: ({ row: r }) => (
      <OrderName bom={r.bom} mo={r.mo} href={hrefOf(r)}>{(r.urgent || r.priority || r.noMap) && <span>{r.urgent || r.priority ? <Badge>Urgent</Badge> : null}{r.noMap ? <> <Link href={partsMapHref(list.line, r.bom)}>No parts map</Link></> : null}</span>}{!byBom && <SameBom bom={r.bom} line={list.line} count={same.get(r.bom)} d={d} />}{moved(r.mo)}</OrderName>) },
    { id: "left", header: "Left", value: ({ row: r }) => r.left, kind: "number", width: list.line === "TR" ? 100 : 150, total: leftOf, cell: ({ row: r }) => (
      <span className="new-two"><span><b>{formatFigure(r.left)}</b> of {formatFigure(r.required)}</span>{r.after && <span className="hd-muted">{formatFigure(r.after.units)} {TO_DO[r.after.at] ?? "to finish"}</span>}</span>) },
    { id: "due", header: "Due", value: ({ row: r }) => r.due, kind: "date", width: 125, cell: ({ row: r }) => (
      <span className="new-two"><span>{r.due ? formatDayShort(r.due) : NONE}</span>
        {r.late ? <Status tone="danger">{days(r.late.daysLate)}</Status> : r.expected && r.end ? <Status tone="warning">{expectedSays(r.end)}</Status>
          : pastNotLate({ ...r, late: false }, d.day) ? <span className="hd-muted" title="What the weekly sheet dated for this order is made. What is left is on no weekly sheet, so it does not count as late.">Off the weekly sheet</span> : null}
        {!r.expected && r.end?.day && r.left > 0 && <span className="hd-muted">{expectedSays(r.end)}</span>}</span>) },
    { id: "held", header: "Held at", value: ({ row: r }) => HELD_LABEL[r.held], width: 145, cell: ({ row: r }) => (
      <span className="new-two"><span>{HELD_LABEL[r.held]}</span>{r.heldPart && <span className="hd-muted">{r.heldPart}{r.waits ? `: ${lower(waitsWords(r.waits))}` : ""}</span>}{r.most && <span>Most at {STATION_LABEL[r.most.station].toLowerCase()}: {formatFigure(r.most.units)}</span>}</span>) },
    { id: "why", header: "Why late", value: ({ row: r }) => (r.late ? r.late.reason ?? UNSAID : null), width: 115, cell: ({ row: r }) => (!r.late ? NONE : <span className="new-two">{r.late.reason ? <span>{r.late.reason}</span> : <span className="hd-muted" title={r.late.words || undefined}>No reason yet</span>}{r.late.says && r.left > 0 && <Status tone="warning"><span title="Its newest note says it is done">{formatFigure(r.left)} still open</span></Status>}</span>) },
    ...list.columns.map((c): Column<Line> => ({ id: c.key, header: c.label, value: ({ row: r }) => r.cells[c.key]?.done ?? null, filterable: false, width: list.line === "TR" ? 95 : 108, cell: ({ row: r }) => <StageBar cell={r.cells[c.key]} /> })),
  ];
}
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

/** The orders as a sheet: every component's stages as columns, so the file holds what the bars draw. */
function excelRows(rows: readonly OrderRow[], list: List, week: number | null): Record<string, string | number>[] {
  const line = (r: OrderRow): Record<string, string | number> => ({
    Order: r.mo, BoM: r.bom, [list.line === "TR" ? "KVA" : "Product"]: r.kva, SOI: r.soi, "Plan months": r.months.join(", "), Week: r.planWeek ?? "", ...(week ? { [`On week ${week}'s plan`]: r.inWeek ? "Yes" : "" } : {}), ...Object.fromEntries(r.facts.map((f) => [f.label, f.value])),
    Required: r.required, Made: r.made, Left: r.left, Status: r.status, Due: r.due ?? "", "Days late": r.late?.daysLate ?? "", Expected: r.end?.day ?? "", "Expected, in words": r.end && r.left > 0 ? endSays(r.end) : "",
    "Held at": HELD_LABEL[r.held], "Held by": r.heldPart, Waits: r.waits ? waitsWords(r.waits) : "", "Why late": r.late?.reason ?? "", "Recovery plan": r.recovery ?? "", "Promised for": r.late?.promised ?? "",
    ...Object.fromEntries(list.columns.flatMap((c) => (r.cells[c.key]?.segments ?? []).map((s) => [`${c.label} ${segmentWord(s.stage)}`, s.done]))),
  });
  const total = (k: "required" | "made" | "left") => rows.reduce((n, r) => n + r[k], 0);
  return [...rows.map(line), { Order: "Total", Required: total("required"), Made: total("made"), Left: total("left") }];
}
