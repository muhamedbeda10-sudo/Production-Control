"use client";

import { useMemo, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Download, Printer } from "lucide-react";
import { Badge, Button, DataTable, Empty, Link, PageBar, SearchInput, Select, Status, type Column } from "hadi-next";
import { DataPage } from "hadi-next/templates";
import { downloadXlsx } from "@/components/ExportButton";
import { ordersHref } from "@/components/flow/OrdersTabs";
import { OrdersViews } from "@/components/new/OrdersViews";
import { useAddress } from "@/components/new/useAddress";
import { usePrinting } from "@/components/new/usePrinting";
import { ITEMS, isPaintExempt, type Item } from "@/lib/domain/constants";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { newHref } from "@/lib/domain/newPages";
import { itemLabel } from "@/lib/domain/orderBoard";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { WEEKLY_STAGES, filterWeeklyDays, owedOf, weeklyCoverage, weeklyMetricOf, weeklyStagesFor, weeklyStagesOf, type WeeklyPlanCell, type WeeklyPlanDay, type WeeklyPlanMoRow, type WeeklyPlanRow, type WeeklyPlanTracker, type WeeklyStage } from "@/lib/domain/weeklyPlanView";
import type { WeekPlan } from "@/lib/tracking/planHistory";

const NONE = "–";
const many = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
/** What the measured stage did to a component: the core frame's last stage is its shot blast. */
const doneWord = (s: WeeklyStage, it: Item) => (s === "cut" ? "cut" : s === "weld" ? "welded" : s === "delivered" ? "delivered" : s === "shb" || isPaintExempt(it) ? "blasted" : "painted");
const isBalance = (d: WeeklyPlanDay) => d.iso.endsWith("-balance");
const dayName = (d: WeeklyPlanDay) => (isBalance(d) ? "Left from earlier weeks" : d.label);

/** A line of the table: a project's row, or one of its orders' under it. */
interface Line { key: string; day: string; row: WeeklyPlanRow; of: WeeklyPlanMoRow | null; open: boolean }
type Orders = Record<string, { required: number; left: number }>;

/** Orders, Weekly plan (ADR 0134): one week's promises by oven day, a row a project and its orders under it, the pieces
 *  through each stage. What a day has finished is folded, and its head says how many rows that is. Every pick is in the
 *  address. The transformers' alone: the other lines' plans carry no week. */
export function WeekView({ plan, orders, mtrTo, d, line, seeDelivered, children }: {
  plan: WeeklyPlanTracker; orders: Orders; mtrTo: string | null; d: PageDay; line: ProductLine; seeDelivered: boolean; /** What the weeks before it ended at. */ children: ReactNode;
}) {
  const router = useRouter(), [going, go] = useTransition(), { printing, print } = usePrinting();
  const [find, setFind] = useAddress("find"), [stage, setStage] = useAddress("stage"), [shownDone, setShownDone] = useAddress("done"), [unfolded, setUnfolded] = useAddress("open");
  const picked = WEEKLY_STAGES.filter((s) => s.value === stage && (seeDelivered || s.value !== "delivered")).map((s) => s.value).join(",");
  const stages = useMemo(() => weeklyStagesOf(picked).filter((s) => seeDelivered || s !== "delivered"), [picked, seeDelivered]), metric = weeklyMetricOf(stages, !!picked);
  const days = useMemo(() => filterWeeklyDays(plan.days, { q: find }, metric), [plan.days, find, metric]);
  const doneOf = (r: WeeklyPlanRow) => (weeklyCoverage(r, metric) ?? 0) >= 1;
  const flip = (list: string, key: string) => { const s = new Set(list.split(",").filter(Boolean)); if (!s.delete(key)) s.add(key); return [...s].join(","); };
  const isShown = (day: string) => shownDone.split(",").includes(day);

  const hrefOf = (to: { mo?: string; bom?: string }) => dayHref(newHref(traceHref({ ...to, line: "TR" })), d);
  const needle = find.trim().toLowerCase();
  const lines = days.flatMap((day) => {
    // a day with nothing left keeps its rows under its closed head
    const all = day.rows.every(doneOf);
    return day.rows.filter((r) => all || isShown(day.iso) || !doneOf(r)).flatMap((row): Line[] => {
      const key = `${day.iso}|${row.bom}`, asked = !!needle && !!row.orders?.some((o) => o.mo.toLowerCase().includes(needle));
      const open = !!row.orders && unfolded.split(",").includes(key) !== asked;
      return [{ key, day: day.iso, row, of: null, open }, ...(open ? row.orders!.map((of) => ({ key: `${key}|${of.mo}`, day: day.iso, row, of, open })) : [])];
    });
  });
  const items = ITEMS.filter((it) => lines.some((l) => l.row.items[it]));
  const totals = Object.fromEntries(items.map((it) => {
    const cells = days.flatMap((x) => x.rows.flatMap((r) => r.items[it] ?? []));
    return [it, { owed: cells.reduce((n, c) => n + owedOf(c), 0), done: cells.reduce((n, c) => n + c[metric], 0) }];
  })) as Record<Item, { owed: number; done: number }>;

  /** The orders' whole units, over the orders of the row that the month plans list. */
  const unitsOf = (l: Line, pick: "required" | "left") => {
    const own = (l.of ? [l.of.mo] : l.row.mos).flatMap((mo) => orders[mo] ?? []);
    return own.length ? own.reduce((n, o) => n + o[pick], 0) : null;
  };
  const cellOf = (l: Line, it: Item) => (l.of ?? l.row).items[it];
  const columns: Column<Line>[] = [
    { id: "order", header: "Order", value: (l) => l.row.bom, width: 155, pinned: items.length > 4, filterable: false, cell: (l) => <Names l={l} hrefOf={hrefOf} onFold={() => setUnfolded(flip(unfolded, `${l.day}|${l.row.bom}`))} /> },
    { id: "month", header: "Month", value: (l) => unitsOf({ ...l, of: null }, "required"), kind: "number", width: 52, filterable: false, cell: (l) => figure(unitsOf(l, "required")) },
    { id: "left", header: "Left", value: (l) => unitsOf({ ...l, of: null }, "left"), kind: "number", width: 44, filterable: false, cell: (l) => <b>{figure(unitsOf(l, "left"))}</b> },
    { id: "done", header: picked ? "Done" : "Finished", value: (l) => weeklyCoverage(l.row, metric), kind: "number", width: 62, filterable: false, cell: (l) => { const c = weeklyCoverage(l.of ?? l.row, metric); return c === null ? NONE : formatPercent(c); } },
    ...items.flatMap((it) => {
      const group = `${itemLabel(it)}, ${formatFigure(totals[it].done)} of ${formatFigure(totals[it].owed)} ${doneWord(metric, it)}`;
      return [
        { id: `${it}:req`, header: "Req", group, value: (l: Line) => l.row.items[it]?.req ?? null, kind: "number" as const, width: 42, sortable: false, filterable: false, cell: (l: Line) => <Asked c={cellOf(l, it)} what={itemLabel(it)} /> },
        ...weeklyStagesFor(it, stages).map((s): Column<Line> => ({ id: `${it}:${s}`, header: WEEKLY_STAGES.find((x) => x.value === s)!.short, group, value: (l) => l.row.items[it]?.[s] ?? null, kind: "number", width: 37, sortable: false, filterable: false, cell: (l) => <Through c={cellOf(l, it)} s={s} /> })),
      ];
    }),
  ];
  const now = plan.planNo === plan.currentPlanNo, reset = () => { setFind(""); setStage(""); };

  return (
    <DataPage
      title={`Weekly plan, week ${plan.planNo}`}
      strip={<>
        <PageBar label="Orders: views, week and filters" views={<OrdersViews here="week" d={d} line={line} />}
          filters={<div className="new-picks">
            <Select aria-label="Week" value={String(plan.planNo)} disabled={going} options={plan.planNos.map((w) => ({ value: String(w), label: `Week ${w}${w === plan.currentPlanNo ? ", this week" : ""}` }))}
              onChange={(e) => { const w = Number(e.target.value); go(() => router.push(dayHref(newHref(`${ordersHref("week", line)}${w === plan.currentPlanNo ? "" : `&plan=${w}`}`), d))); }} />
            <SearchInput label="Search in this week" placeholder="Filter these orders" value={find} onChange={setFind} />
            <Select aria-label="Department" value={picked} onChange={(e) => setStage(e.target.value)} placeholder="Every department" options={WEEKLY_STAGES.filter((s) => seeDelivered || s.value !== "delivered").map((s) => ({ value: s.value, label: s.label }))} />
          </div>} on={(needle ? 1 : 0) + (picked ? 1 : 0)}
          actions={<>
            <Button icon={<Printer size={16} aria-hidden />} disabled={!lines.length} onClick={print}>Print</Button>
            <Button icon={<Download size={16} aria-hidden />} disabled={!days.length} onClick={() => void downloadXlsx(sheetRows(days, items, stages, metric, orders), `Weekly plan ${plan.planNo} ${d.day}`, `Week ${plan.planNo}`)}>Excel</Button>
          </>} />
        <p className="new-says"><b>Week {plan.planNo}{now ? " so far" : `, made to ${formatDayShort(d.day)}`}: {formatFigure(plan.covered)} of its {formatFigure(plan.req)} components finished{plan.req > 0 && `, ${formatPercent(plan.covered / plan.req)}`}.</b> {children}</p>
      </>}
      table={<div className="new-list new-week">
        <DataTable key={`${plan.planNo}|${metric}`} fill={!printing} label={`Weekly plan, week ${plan.planNo}`} noun={{ one: "row", other: "rows" }} columns={columns} rows={lines} rowKey={(l) => l.key} busy={going}
          groupBy={{
            key: (l) => l.day,
            closed: (iso) => !printing && !!days.find((x) => x.iso === iso)?.rows.every(doneOf),
            head: (iso) => { const day = days.find((x) => x.iso === iso); return day && <DayHead day={day} done={day.rows.filter(doneOf).length} shown={isShown(iso)} onDone={() => setShownDone(flip(shownDone, iso))} />; },
          }}
          empty={<Empty title="Nothing in this week matches" action={<Button onClick={reset}>Clear the filters</Button>}>The box on top finds any order.</Empty>}
          note={<>Left = whole units of the order still to finish, as By order says. Grey = not due that day. +8 W50 = what week 50 dated and this week&apos;s sheet left out.{mtrTo && ` Counted to the last MTR, ${formatDayShort(mtrTo)}.`}{line !== "TR" && " Transformers alone: the other lines' plans carry no week."}</>} />
      </div>}
    />
  );
}

const figure = (n: number | null) => (n === null ? NONE : formatFigure(n));

function DayHead({ day, done, shown, onDone }: { day: WeeklyPlanDay; done: number; shown: boolean; onDone: () => void }) {
  const open = day.rows.length - done;
  return (
    <span className="new-day-head">
      <span>{dayName(day)}{day.isToday && <> <Badge>Today</Badge></>}</span>
      {open === 0 ? <Status tone="success">{day.rows.length === 1 ? "Its one row is finished" : `All ${formatFigure(day.rows.length)} rows finished`}</Status>
        : day.isPast && !isBalance(day) ? <Status tone="danger">{many(open, "row")} still open, its day has passed</Status> : <span className="hd-muted">{many(open, "row")} still open</span>}
      {open > 0 && done > 0 && <button type="button" className="new-link hd-no-print" aria-expanded={shown} onClick={onDone}>{formatFigure(done)} finished, {shown ? "hide" : "show"} {done === 1 ? "it" : "them"}</button>}
    </span>
  );
}

function Names({ l, hrefOf, onFold }: { l: Line; hrefOf: (to: { mo?: string; bom?: string }) => string; onFold: () => void }) {
  const { row, of } = l;
  if (of) return <span className="new-two"><span><span className="hd-muted" aria-hidden>↳ </span><Link href={hrefOf({ mo: of.mo })}>{of.mo}</Link></span>{of.urgent && <span><Badge>Urgent</Badge></span>}</span>;
  return (
    <span className="new-two">
      {row.orders ? <span><button type="button" className="new-link" aria-expanded={l.open} onClick={onFold}><b>{many(row.orders.length, "order")}</b></button></span>
        : row.mos.map((mo) => <Link key={mo} href={hrefOf({ mo })}><b>{mo}</b></Link>)}
      <span className="hd-muted"><Link href={hrefOf({ bom: row.bom })}>{row.bom}</Link>{row.urgent && <> <Badge>Urgent</Badge></>}</span>
    </span>
  );
}

/** What the day asks of a component, and under it what of that is no work of ours or came from an earlier week. */
function Asked({ c, what }: { c: WeeklyPlanCell | undefined; what: string }) {
  if (!c) return <span className="new-not-due"><span className="hd-sr">{what} not due</span></span>;
  const owed = owedOf(c);
  return (
    <span title={owed === 0 ? (c.over >= c.na ? "Asked for already earlier this week, so not counted again" : "Not made on this order, so not counted") : undefined}>
      {owed === 0 ? <s className="hd-muted">{formatFigure(c.req)}</s> : <b>{formatFigure(c.req)}</b>}
      {c.na > 0 && <small title={`${c.na} of ${c.req} are not made on this order`}>N/A {formatFigure(c.na)}</small>}
      {c.over > 0 && <small title={`${c.over} of ${c.req} were asked for already earlier this week`}>twice {formatFigure(c.over)}</small>}
      {c.osp > 0 && <small title={`${c.osp} made outside`}>OSP {formatFigure(c.osp)}</small>}
      {c.auto && <small title={`Week ${c.auto.from.join(", ")} dated them, the order has not made them and this week's sheet does not carry them`}>+{formatFigure(c.auto.qty)} W{c.auto.from.join(", ")}</small>}
    </span>
  );
}
function Through({ c, s }: { c: WeeklyPlanCell | undefined; s: WeeklyStage }) {
  if (!c) return <span className="new-not-due" />;
  if (owedOf(c) === 0) return null;
  const ahead = s === "delivered" ? 0 : c.ahead?.[s] ?? 0;
  return <>{c[s] ? formatFigure(c[s]) : <span className="hd-muted">{NONE}</span>}{ahead > 0 && <small title="Made past what this week asks of the order">+{formatFigure(ahead)}</small>}</>;
}

/** The weeks before the one on the page: what each ended at. */
export function EndedAt({ weeks }: { weeks: WeekPlan[] }) {
  const ended = weeks.filter((w) => w.asked > 0);
  if (!ended.length) return null;
  return <span className="hd-muted">{ended.map((w, i) => `${i ? "week" : "Week"} ${w.week} ended at ${formatPercent(w.finished / w.asked)} (${formatFigure(w.finished)} of ${formatFigure(w.asked)})`).join(", ")}.</span>;
}

/** The week as a sheet: a row an order each day, the finished ones too. */
function sheetRows(days: readonly WeeklyPlanDay[], items: readonly Item[], stages: readonly WeeklyStage[], metric: WeeklyStage, orders: Orders): Record<string, string | number>[] {
  const word = (s: WeeklyStage) => WEEKLY_STAGES.find((x) => x.value === s)!.label;
  return days.flatMap((day) => day.rows.flatMap((r) => (r.orders ?? [{ mo: r.mos[0] ?? "", items: r.items }]).map((o) => {
    const c = weeklyCoverage(o, metric);
    return {
      Day: dayName(day), Order: o.mo, BoM: r.bom, SOI: r.soi ?? "", "Month plan": orders[o.mo]?.required ?? "", Left: orders[o.mo]?.left ?? "", "Finished %": c === null ? "" : Math.round(c * 100),
      ...Object.fromEntries(items.flatMap((it) => [[`${itemLabel(it)} required`, o.items[it]?.req ?? ""], ...weeklyStagesFor(it, stages).map((s) => [`${itemLabel(it)} ${word(s).toLowerCase()}`, o.items[it]?.[s] ?? ""])])),
    };
  })));
}
