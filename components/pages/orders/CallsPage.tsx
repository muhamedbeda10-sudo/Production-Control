"use client";

import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Copy } from "lucide-react";
import { Button, DataTable, Empty, Link, Section, useToast } from "hadi-ui";
import { bomCounts } from "@/components/pages/OrderName";
import { Page } from "@/components/pages/Page";
import { downloadXlsx } from "@/components/downloadXlsx";
import { copyPainted, paintedColumns, paintedKey } from "@/components/pages/handover/painted";
import { DrawnFirst } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane, type LaneCard } from "@/components/pages/Lanes";
import { QuietHead } from "@/components/pages/QuietHead";
import { useAddress } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { handoverHref, ordersHref, plansHref, traceHref } from "@/lib/domain/links";
import { boxesSays, callsOf, type CallGroup, type CallRow } from "@/lib/domain/orderCalls";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { HandoverCounts } from "@/lib/server/handoverPage";
import type { OrdersToCall } from "@/lib/server/ordersToCall";
import type { PaintedOrder } from "@/lib/tracking/paintedNotOnMtr";
import { useLookList } from "@/components/pages/panel/lookStore";
import { useLinePicks } from "./LinePicks";
import { useMoved } from "./useMoved";
import { useLater } from "@/components/pages/useLater";
import { OrdersInside, OrdersTabs } from "./OrdersTabs";
import { Strip } from "@/components/pages/strip/Strip";

// drawn on the server too: its code alone comes after the page's
const PartBars = dynamic(() => import("hadi-ui/production").then((m) => m.PartBars));
/** The orders as a table: behind the drawing, so it comes when it is asked for. */
const CallsTable = dynamic(() => import("./CallsTable").then((m) => m.CallsTable));
const ReasonDialog = dynamic(() => import("./ReasonDialog").then((m) => m.ReasonDialog), { ssr: false });

const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;

export interface CallsHandover { painted: PaintedOrder[] | null; mtrTo: string | null; counts: HandoverCounts; /** May open the MTR's own rows. */ mtr: boolean }
interface Props {
  feed: OrdersToCall; /** The same rows with their expected finish, while it is still being read. */ later: Promise<OrdersToCall> | null;
  lines: readonly ProductLine[]; d: PageDay; canNote: boolean; /** Null for who does not see the handover. */ handover: CallsHandover | null;
}

/** Orders (#1324, ADR 0141): which orders to push, and who to call. An order stands in one group only: the late by the
 *  department to ask, then what will be late, what Area 2 has to take, what is finished and not closed, and the rest. */
export function CallsPage({ feed: first, later, lines, d, canNote, handover }: Props) {
  const feed = useLater(first, later);
  const { line, shown, type, rows: listed, on, clear, pickLine, pickType } = useLinePicks(feed.rows, lines), moved = useMoved(listed, d), rows = moved.rows, [open, setOpen] = useAddress("open"), [asking, setAsking] = useState<CallGroup | null>(null);
  const { printing, print } = usePrinting(), router = useRouter(), toast = useToast();
  const calls = useMemo(() => callsOf(rows), [rows]), same = useMemo(() => bomCounts(feed.rows), [feed.rows]);
  useLookList(useMemo(() => [...calls.late.flatMap((g) => g.rows), ...calls.soon, ...calls.rest].map((r) => orderHref(r, d)), [calls, d]));
  const boxes = shown.filter((l) => l !== "TR"), boxesLine = boxesSays(rows.filter((r) => r.line !== "TR"), feed.plans.filter((p) => p.line !== "TR" && shown.includes(p.line)));
  const late = calls.late.reduce((n, g) => n + g.rows.length, 0);
  // the painted list and the closing are the whole plant's: a type picked leaves them out
  const painted = !type && shown.includes("TR") ? handover?.painted ?? null : null;
  const of = line ?? lines[0], to = (view: Parameters<typeof ordersHref>[0], l: ProductLine = of) => dayHref(ordersHref(view, l), d);
  const fold = (id: string) => ({ open: open === id || printing, toggle: () => setOpen(open === id ? "" : id) });
  const table = (label: string, list: CallRow[], more?: Partial<ComponentProps<typeof CallsTable>>) => <CallsTable label={label} rows={list} d={d} moved={moved.cell} same={same} all={printing} lines={shown.length} {...more} />;

  const card = (r: CallRow): LaneCard => ({ key: r.key, bom: r.bom, mo: r.mo, line: r.line, href: orderHref(r, d), tone: r.daysLate ? "bad" : "warn", n: r.left, word: `of ${formatFigure(r.required)} left`,
    drawn: r.bars.length > 0 && <PartBars name={r.mo} quantity={r.required} parts={r.bars} heldAt={r.holdsBar ?? undefined} />,
    says: <><b>{r.daysLate ? `${some(r.daysLate, "day")} late` : r.due ? `Due ${formatDayShort(r.due)}` : "No due day"}{r.expected ? `, ${/^Not before/.test(r.expectedSays) ? r.expectedSays.replace("Not", "not") : `expected ${r.expectedSays}`}` : ""}</b><span>{r.holds}</span></> });
  const lanes: Lane[] = [
    ...calls.late.map((g): Lane => ({ key: g.to, title: g.title, href: g.to in STATION_WORK && new Set(g.rows.map((r) => r.line)).size === 1 ? `${to("station", g.rows[0].line)}&at=${g.to}` : undefined, says: <span className="new-links"><span>{some(g.units, "unit")}{g.to === "start" ? ", nothing cut" : " left"}</span>{canNote && <button type="button" className="new-link" onClick={() => setAsking(g)}>{reasonAsk(g.rows)}</button>}</span>, cards: g.rows.map(card) })),
    ...(calls.soon.length ? [{ key: "soon", title: "Will be late", says: "Expected after the due day", cards: calls.soon.map(card) }] : []),
  ];

  return (
    <Page>
      <QuietHead>Orders: which to push, and who to call</QuietHead>
      <Strip label="Orders" views={<OrdersTabs here="push" d={d} />} sub={<OrdersInside here="push" d={d} />} line={pickLine} filters={pickType} on={on} onClear={clear}
        print={{ run: print, off: !rows.length }} excel={{ run: () => downloadXlsx(excelRows(calls), `Orders to push ${d.day}`, "Orders"), off: !rows.length }} />
      {moved.bar && <div className="new-says">{moved.bar}</div>}
      <DrawnFirst name="orders.push" plain={printing} question="Which orders are late, and who to call?" drawing={lanes.length ? <Lanes label="Late orders by who to call" lanes={lanes} few={4} /> : <div className="new-today"><Empty title="No order is late">None is expected after its due day.</Empty></div>} table={<div className="new-today new-calls">
        {!late && <Empty title="No order is late">What will be late stands under this, the most units first.</Empty>}
        {calls.late.map((g) => (
          <Section key={g.to} title={g.title} note={`${some(g.rows.length, "late order")}, ${some(g.units, "unit")}${g.to === "start" ? ", nothing cut" : " left"}`}
            end={canNote && <Button onClick={() => setAsking(g)}>{reasonAsk(g.rows)}</Button>}>
            {table(g.title, g.rows, { tone: "danger", late: true, foot: g.to in STATION_WORK && [...new Set(g.rows.map((r) => r.line))].map((l) => <Link key={l} href={`${to("station", l)}&at=${g.to}`}>{STATION_WORK[g.to as keyof typeof STATION_WORK]}{shown.length > 1 ? `, ${LINE_NAME[l]}` : ""}</Link>) })}
          </Section>
        ))}
        {calls.soon.length > 0 && <Folded title="Will be late" note={`${some(calls.soon.length, "order")}, expected after the due day`} {...fold("soon")}>
          {table("Will be late", calls.soon, { tone: "warning" })}
        </Folded>}
      </div>} />
      <div className="new-today new-calls">
        {!feed.dated && <p className="hd-muted">What will be late is being worked out.</p>}
        {boxesLine && <Section title={boxes.length > 1 ? "LV panels and meter boxes" : LINE_NAME[boxes[0]]} note={boxesLine} end={<Link href={dayHref(`${plansHref()}?of=${boxes[0]}`, d)}>Open Plans</Link>} />}
        {painted && painted.length > 0 && <Folded title="Painted, ask Area 2 to take them" note={`${some(painted.length, "order")}, ${some(painted.reduce((n, o) => n + o.pieces, 0), "component")}`} {...fold("painted")}
          end={<Button icon={<Copy size={16} aria-hidden />} onClick={() => void copyPainted(painted).then((x) => toast(x.text))}>Copy the list</Button>}>
          <DataTable label="Painted, ask Area 2 to take them" zoom={false} phone="cards" noun={{ one: "order", other: "orders" }} columns={paintedColumns(d)} rows={paintedKey(painted)} rowKey={(o) => o.key} rowTone={(o) => (o.daysLate === null ? undefined : "danger")} />
          <p className="new-foot new-links"><Link href={dayHref(handoverHref(), d)}>Search, print or Excel</Link>{handover?.mtr && <Link href={dayHref(handoverHref("mtr"), d)}>MTR rows and the last sync</Link>}{handover?.mtrTo && <span className="hd-muted">By the MTR to {formatDayShort(handover.mtrTo)}</span>}</p>
        </Folded>}
        {handover && !type && <Section title="Finished, to close" note={`All lines: ${handover.counts.tolog ? `${some(handover.counts.tolog, "row")} to log` : "everything finished is logged"}, ${formatFigure(handover.counts.logged)} on the closing log`}
          end={<span className="new-links"><Link href={dayHref(handoverHref("tolog"), d)}>Log them</Link><Link href={dayHref(handoverHref("logged"), d)}>Closing log</Link><Link href={dayHref(handoverHref("closed"), d)}>Closed on the ERP</Link></span>} />}
        {calls.rest.length > 0 && <Folded title="Not late, by the step they wait at" note={shown.map((l) => [LINE_NAME[l], calls.rest.filter((r) => r.line === l).length] as const).filter(([, n]) => n).map(([l, n]) => `${l} ${formatFigure(n)}`).join(", ")} {...fold("rest")}>
          {table("Not late, by the step they wait at", calls.rest, { byStep: true })}
        </Folded>}
        <p className="hd-muted new-foot">Late as of {formatDayShort(d.day)}{feed.mtrTo && shown.includes("TR") && `, counted to the MTR of ${formatDayShort(feed.mtrTo)}`}.</p>
      </div>
      {asking && <ReasonDialog day={d.day} title={asking.title} rows={asking.rows} onClose={() => setAsking(null)} onSaved={() => { setAsking(null); router.refresh(); }} />}
    </Page>
  );
}

/** The group's button counts the orders that have no reason yet: those are the ones its dialog starts with. */
function reasonAsk(rows: readonly CallRow[]): string {
  const unsaid = rows.filter((r) => !r.reason).length;
  return rows.length === 1 ? (unsaid ? "Write the reason" : "Change the reason") : !unsaid ? "Change the reasons" : unsaid === 1 ? "Write the missing reason" : `One reason for the ${formatFigure(unsaid)}`;
}

/** Each station's own list: all that waits for it, the orders that are not late too. */
const STATION_WORK = { Cut: "All that waits for cutting", Pressing: "All that waits for pressing", Bending: "All that waits for bending", Welding: "All that waits for welding", ShotBlast: "All that waits for shot blasting", Painting: "All that waits for painting" };

/** A group that opens on its press; what it adds up to stands beside its name while it is closed. */
function Folded({ title, note, open, toggle, end, children }: { title: string; note: string; open: boolean; toggle: () => void; end?: ReactNode; children: ReactNode }) {
  return <Section title={title} note={note} end={<span className="new-links">{end}<Button aria-expanded={open} aria-label={`${open ? "Close" : "Show"}: ${title}`} onClick={toggle}>{open ? "Close" : "Show"}</Button></span>}>{open && children}</Section>;
}

const orderHref = (r: CallRow, d: PageDay) => dayHref(traceHref({ mo: r.mo, line: r.line }), d);

/** Every open order in the page's groups, for Excel. */
function excelRows(calls: ReturnType<typeof callsOf>): Record<string, string | number>[] {
  const line = (group: string) => (r: CallRow): Record<string, string | number> => ({
    Group: group, Order: r.mo, BoM: r.bom, Line: LINE_NAME[r.line], Type: r.type, Customer: r.customer, SOI: r.soi, "Plan months": r.months.join(", "), Required: r.required, Left: r.left,
    Due: r.due ?? "", "Days late": r.daysLate ?? "", Expected: r.expected ?? "", "What holds it": r.holds, "Why late": r.reason ?? "", "Recovery plan": r.recovery,
  });
  return [...calls.late.flatMap((g) => g.rows.map(line(g.title))), ...calls.soon.map(line("Will be late")), ...calls.rest.map(line("Not late"))];
}
