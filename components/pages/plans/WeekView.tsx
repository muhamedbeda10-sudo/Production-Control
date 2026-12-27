"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Download, Printer } from "lucide-react";
import { Badge, Button, DataTable, Empty, Facts, Link, MultiSelect, PageBar, Popover, SearchInput, Segmented, Select, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { HeadSigns } from "@/components/pages/HeadSigns";
import { LineSign } from "@/components/pages/PartSign";
import { LeftBar, ShareBar } from "@/components/pages/orders/Bars";
import { WeekCards } from "@/components/pages/plans/WeekCards";
import { PlansTabs } from "@/components/pages/plans/PlansTabs";
import { Likely, cellFacts, realitySheet } from "@/components/pages/plans/WeekReality";
import { useAddress } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { ITEMS, isPaintExempt, type Item } from "@/lib/domain/constants";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { plansHref, traceHref } from "@/lib/domain/links";
import { itemLabel } from "@/lib/domain/orderBoard";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { WEEKLY_STAGES, filterWeeklyDays, owedOf, weeklyCoverage, weeklyMetricOf, weeklyStagesFor, weeklyStagesOf, weeklyWaits, type WeeklyPlanCell, type WeeklyPlanDay, type WeeklyPlanMoRow, type WeeklyPlanRow, type WeeklyPlanTracker, type WeeklyStage } from "@/lib/domain/weeklyPlanView";
import { realityKey, type CellReality, type WeekReality } from "@/lib/domain/weekReality";

const NONE = "–";
const many = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
/** What the measured stage did to a component: the core frame's last stage is its shot blast. */
const waitWord: Record<WeeklyStage, string> = { cut: "cutting", weld: "welding", shb: "blasting", finish: "painting", delivered: "delivery" };
const doneWord = (s: WeeklyStage, it: Item) => (s === "cut" ? "cut" : s === "weld" ? "welded" : s === "delivered" ? "delivered" : s === "shb" || isPaintExempt(it) ? "blasted" : "painted");
const isBalance = (d: WeeklyPlanDay) => d.iso.endsWith("-balance");
const dayName = (d: WeeklyPlanDay) => (isBalance(d) ? "Left from earlier weeks" : d.label);

/** A line of the table: a project's row, or one of its orders' under it. */
interface Line { key: string; day: string; row: WeeklyPlanRow; of: WeeklyPlanMoRow | null; open: boolean }
type Orders = Record<string, { required: number; left: number }>;

/** Plans, The week (ADR 0134, 0141): one week's promises by oven day, a row a project and its orders under it, a cell a
 *  component: what is left of it and where it waits, its stations on a press; "All stations" is the whole table. What a day has finished is folded, and its head says how many rows that is. Every pick is in the
 *  address. Beside each row stands the day it is likely to leave and whether it fits (ADR 0144). The transformers' alone: the other lines' plans carry no week. */
export function WeekView({ plan, orders, mtrTo, d, seeDelivered, later, children }: {
  plan: WeeklyPlanTracker; orders: Orders; mtrTo: string | null; d: PageDay; seeDelivered: boolean; /** What the plant does of the week, once it is read; null = not the week in work. */ later: Promise<WeekReality | null> | null; /** What the weeks before it ended at: a card. */ children: ReactNode;
}) {
  const router = useRouter(), [going, go] = useTransition(), { printing, print } = usePrinting();
  const [find, setFind] = useAddress("find"), [stage, setStage] = useAddress("stage"), [shownDone, setShownDone] = useAddress("done"), [unfolded, setUnfolded] = useAddress("open"), [wideRaw, setWide] = useAddress("full"), wide = wideRaw === "1";
  // it follows the page: the pace is read off ten days' own runs. undefined = still being read
  const [read, setRead] = useState<{ of: typeof later; r: WeekReality | null }>(), real = !later ? null : read?.of === later ? read.r : undefined;
  useEffect(() => { let on = true; void later?.then((r) => { if (on) setRead({ of: later, r }); }, () => { if (on) setRead({ of: later, r: null }); }); return () => { on = false; }; }, [later]);
  const realOf = (l: Line) => real?.rows[realityKey(l.day, l.row.bom, l.of?.mo)];
  const departments = WEEKLY_STAGES.filter((s) => seeDelivered || s.value !== "delivered"), asked = stage.split(","), chosen = departments.filter((s) => asked.includes(s.value));
  // all of them is the whole plan again, measured by what is finished
  const picked = chosen.length === departments.length ? "" : chosen.map((s) => s.value).join(",");
  const stages = weeklyStagesOf(picked).filter((s) => seeDelivered || s !== "delivered"), metric = weeklyMetricOf(stages, !!picked);
  const days = filterWeeklyDays(plan.days, { q: find }, metric);
  const doneOf = (r: WeeklyPlanRow) => (weeklyCoverage(r, metric) ?? 0) >= 1;
  const flip = (list: string, key: string) => { const s = new Set(list.split(",").filter(Boolean)); if (!s.delete(key)) s.add(key); return [...s].join(","); };
  const isShown = (day: string) => shownDone.split(",").includes(day);

  const hrefOf = (to: { mo?: string; bom?: string }) => dayHref(traceHref({ ...to, line: "TR" }), d);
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
    { id: "order", header: "BoM", value: (l) => l.row.bom, width: wide ? 155 : 205, pinned: wide && items.length > 4, filterable: false, cell: (l) => <Names l={l} plain={wide} hrefOf={hrefOf} onFold={() => setUnfolded(flip(unfolded, `${l.day}|${l.row.bom}`))} /> },
    ...(!wide ? [] : [{ id: "month", header: "Month", value: (l: Line) => unitsOf({ ...l, of: null }, "required"), kind: "number" as const, width: 52, filterable: false, cell: (l: Line) => figure(unitsOf(l, "required")) }]),
    { id: "left", header: "Left", value: (l) => unitsOf({ ...l, of: null }, "left"), kind: "number", width: wide ? 44 : 100, filterable: false, cell: (l) => { const left = unitsOf(l, "left"), required = unitsOf(l, "required"); return wide || left === null || required === null ? <b>{figure(left)}</b> : <LeftBar left={left} required={required} />; } },
    { id: "done", header: picked ? "Done" : "Finished", value: (l) => weeklyCoverage(l.row, metric), kind: "number", width: wide ? 62 : 88, filterable: false, cell: (l) => { const c = weeklyCoverage(l.of ?? l.row, metric); return c === null ? NONE : wide ? formatPercent(c) : <ShareBar share={c} />; } },
    ...(!wide && real !== null ? [{ id: "likely", header: "Likely out", value: (l: Line) => realOf({ ...l, of: null })?.leaves ?? null, width: 160, filterable: false, cell: (l: Line) => <Likely r={realOf(l)} waiting={real === undefined} /> }] : []),
    ...(!wide ? items.map((it): Column<Line> => ({
      id: it, header: itemLabel(it), value: (l) => (l.row.items[it] ? weeklyWaits(it, l.row.items[it], metric).reduce((n, w) => n + w.left, 0) : null), width: 150, filterable: false,
      cell: (l) => <Waits c={cellOf(l, it)} it={it} metric={metric} stages={weeklyStagesFor(it, stages)} real={realOf(l)?.items[it]} until={real?.until} />,
    })) : items.flatMap((it) => {
      const group = `${itemLabel(it)}, ${formatFigure(totals[it].done)} of ${formatFigure(totals[it].owed)} ${doneWord(metric, it)}`;
      return [
        { id: `${it}:req`, header: "Req", group, value: (l: Line) => l.row.items[it]?.req ?? null, kind: "number" as const, width: 52, sortable: false, filterable: false, cell: (l: Line) => <Asked c={cellOf(l, it)} what={itemLabel(it)} /> },
        ...weeklyStagesFor(it, stages).map((s): Column<Line> => ({ id: `${it}:${s}`, header: WEEKLY_STAGES.find((x) => x.value === s)!.short, group, value: (l) => l.row.items[it]?.[s] ?? null, kind: "number", width: s === "delivered" ? 52 : 46, sortable: false, filterable: false, cell: (l) => <Through c={cellOf(l, it)} s={s} /> })),
      ];
    })),
  ];
  const reset = () => { setFind(""); setStage(""); };

  return (
    <DataPage
      title={`Weekly plan, week ${plan.planNo}`}
      strip={<>
        <PageBar label="Plans: views, week and filters" views={<PlansTabs here="week" d={d} week />}
          filters={<div className="new-picks">
            <Select aria-label="Week" value={String(plan.planNo)} disabled={going} options={plan.planNos.map((w) => ({ value: String(w), label: `Week ${w}${w === plan.currentPlanNo ? ", this week" : ""}` }))}
              onChange={(e) => { const w = Number(e.target.value); go(() => router.push(dayHref(`${plansHref("week")}${w === plan.currentPlanNo ? "" : `&plan=${w}`}`, d))); }} />
            <SearchInput label="Search in this week" placeholder="Filter these orders" value={find} onChange={setFind} />
            <Segmented label="Columns" value={wide ? "all" : "short"} onChange={(v) => setWide(v === "all" ? "1" : "")} options={[{ value: "short", label: "What is left" }, { value: "all", label: "All stations" }]} />
            <MultiSelect label="Departments" value={picked ? picked.split(",") : []} onChange={(v) => setStage(v.join(","))} options={departments.map((s) => ({ value: s.value, label: s.label }))} />
          </div>} on={(needle ? 1 : 0) + (picked ? 1 : 0)}
          actions={<>
            <Button icon={<Printer size={16} aria-hidden />} disabled={!lines.length} onClick={print}>Print</Button>
            <Button icon={<Download size={16} aria-hidden />} disabled={!days.length || real === undefined} onClick={() => void downloadXlsx(sheetRows(days, items, stages, metric, orders, real ?? null), `Weekly plan ${plan.planNo} ${d.day}`, `Week ${plan.planNo}`)}>Excel</Button>
          </>} />
        <WeekCards plan={plan} real={real} day={d.day} weeks={children} />
      </>}
      table={<div className="new-list new-week" data-full={wide || undefined}>
        {!wide && <HeadSigns columns={items.map((it) => ({ id: it, name: itemLabel(it) }))} />}
        <DataTable key={`${plan.planNo}|${picked}|${wide}`} fill={!printing} full phone={wide ? undefined : "cards"} label={`Weekly plan, week ${plan.planNo}${wide ? ", all stations" : ""}`} noun={{ one: "row", other: "rows" }} columns={columns} rows={lines} rowKey={(l) => l.key} busy={going}
          groupBy={{
            key: (l) => l.day,
            closed: (iso) => !printing && !!days.find((x) => x.iso === iso)?.rows.every(doneOf),
            head: (iso) => { const day = days.find((x) => x.iso === iso); return day && <DayHead day={day} done={day.rows.filter(doneOf).length} shown={isShown(iso)} onDone={() => setShownDone(flip(shownDone, iso))} />; },
          }}
          empty={<Empty title="Nothing in this week matches" action={<Button onClick={reset}>Clear the filters</Button>}>The box on top finds any order.</Empty>}
          note={<>{wide ? "Grey = not due that day. +8 W50 = what week 50 dated and this week's sheet left out." : "Press a figure for its stations."}{!wide && real && picked && " Likely out is for the whole component, whatever departments are picked."}{mtrTo && ` Counted to the last MTR, ${formatDayShort(mtrTo)}.`}</>} />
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
      <span className="day-share"><i aria-hidden><u style={{ inlineSize: `${day.req > 0 ? Math.min(100, (day.covered / day.req) * 100) : 0}%` }} /></i>{formatFigure(day.covered)} of {formatFigure(day.req)}</span>
      {open > 0 && done > 0 && <button type="button" className="new-link hd-no-print" aria-expanded={shown} onClick={onDone}>{formatFigure(done)} finished, {shown ? "hide" : "show"} {done === 1 ? "it" : "them"}</button>}
    </span>
  );
}

function Names({ l, plain, hrefOf, onFold }: { l: Line; /** All stations stand beside it: no room for its drawing. */ plain: boolean; hrefOf: (to: { mo?: string; bom?: string }) => string; onFold: () => void }) {
  const { row, of } = l;
  if (of) return <span className="new-two"><span><span className="hd-muted" aria-hidden>↳ </span><Link href={hrefOf({ mo: of.mo })}>{of.mo}</Link></span>{of.urgent && <span><Badge>Urgent</Badge></span>}</span>;
  return (
    <span className="sign-two">
      {!plain && <LineSign line="TR" size={28} />}
      <span className="new-two order-name">
        <span><Link href={hrefOf(row.mos.length === 1 ? { mo: row.mos[0] } : { bom: row.bom })}><b>{row.bom}</b></Link>{row.urgent && <> <Badge>Urgent</Badge></>}</span>
        {row.orders ? <span><button type="button" className="new-link" aria-expanded={l.open} onClick={onFold}>{many(row.orders.length, "order")}</button></span>
          : row.mos.length === 1 ? <span className="hd-muted">{row.mos[0]}</span> : row.mos.map((mo) => <span key={mo} className="hd-muted"><Link href={hrefOf({ mo })}>{mo}</Link></span>)}
      </span>
    </span>
  );
}

/** A component in one cell: what is left of it, and where it waits, the station with the most first. Its stations stand
 *  behind a press. */
function Waits({ c, it, metric, stages, real, until }: { c: WeeklyPlanCell | undefined; it: Item; metric: WeeklyStage; stages: readonly WeeklyStage[]; real?: CellReality; until?: string }) {
  if (!c) return <span className="hd-muted"><span aria-hidden>{NONE}</span><span className="hd-sr">{itemLabel(it)} not due</span></span>;
  const owed = owedOf(c), waits = weeklyWaits(it, c, metric), left = waits.reduce((n, w) => n + w.left, 0), most = [...waits].sort((a, b) => b.left - a.left)[0];
  return (
    <span className="new-two">
      <Popover label={`${itemLabel(it)}: its stations`} trigger={<button type="button" className="new-link">{owed <= 0 ? "Not counted" : left ? <b>{formatFigure(left)} left</b> : "Finished"}</button>}>
        <Facts items={[{ label: "Asked for", value: <Asked c={c} what={itemLabel(it)} /> }, ...(owed <= 0 ? [] : stages.map((s) => ({ label: WEEKLY_STAGES.find((x) => x.value === s)!.label, value: <><Through c={c} s={s} /> of {formatFigure(owed)}</> }))), ...cellFacts(it, real, until)]} />
      </Popover>
      {owed > 0 && <Track owed={owed} waits={waits} stages={stages.filter((s) => s !== "delivered" || metric === "delivered")} />}
      {most && <span className="hd-muted">{waitWord[most.stage]}{waits.length > 1 && ` ${formatFigure(most.left)}, +${waits.length - 1} more`}</span>}
      {owed > 0 && !left && <span className="hd-muted">{formatFigure(owed)} {doneWord(metric, it)}</span>}
    </span>
  );
}

/** Its stations in their order, each as full as it came; the one with the most waiting is marked. The words under it say it. */
function Track({ owed, waits, stages }: { owed: number; waits: ReturnType<typeof weeklyWaits>; stages: readonly WeeklyStage[] }) {
  const most = Math.max(0, ...waits.map((w) => w.left));
  const leftAt = (s: WeeklyStage) => waits.find((w) => w.stage === s)?.left ?? 0;
  // what waits at a station not drawn (departments picked) has not come through a later one either
  const place = (s: WeeklyStage) => WEEKLY_STAGES.findIndex((x) => x.value === s);
  return <span className="week-track" aria-hidden>{stages.map((s) => { const left = leftAt(s), through = owed - waits.reduce((n, w) => n + (place(w.stage) <= place(s) ? w.left : 0), 0); return <i key={s} data-held={(left > 0 && left === most) || undefined}><u style={{ inlineSize: `${(through / owed) * 100}%` }} /></i>; })}</span>;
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

/** The week as a sheet: a row an order each day, the finished ones too. */
function sheetRows(days: readonly WeeklyPlanDay[], items: readonly Item[], stages: readonly WeeklyStage[], metric: WeeklyStage, orders: Orders, real: WeekReality | null): Record<string, string | number>[] {
  const word = (s: WeeklyStage) => WEEKLY_STAGES.find((x) => x.value === s)!.label;
  return days.flatMap((day) => day.rows.flatMap((r) => (r.orders ?? [{ mo: r.mos[0] ?? "", items: r.items }]).map((o) => {
    const c = weeklyCoverage(o, metric);
    return {
      Day: dayName(day), Order: o.mo, BoM: r.bom, SOI: r.soi ?? "", "Month plan": orders[o.mo]?.required ?? "", Left: orders[o.mo]?.left ?? "", "Finished %": c === null ? "" : Math.round(c * 100),
      ...(real ? realitySheet(real.rows[realityKey(day.iso, r.bom, r.orders ? o.mo : undefined)], real.until) : {}),
      ...Object.fromEntries(items.flatMap((it) => [[`${itemLabel(it)} required`, o.items[it]?.req ?? ""], ...weeklyStagesFor(it, stages).map((s) => [`${itemLabel(it)} ${word(s).toLowerCase()}`, o.items[it]?.[s] ?? ""])])),
    };
  })));
}
