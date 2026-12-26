"use client";

import { Suspense, use, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { DateDot, DateRows, DateSpan, Failed, Loading, Status, useNearer, type Tone } from "hadi-ui";
import { useAddress } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { HELD_LABEL } from "@/lib/domain/orderBoard";
import { rowKeyOf, type OrderRow } from "@/lib/domain/orderList";
import type { PageDay } from "@/lib/domain/pageDay";
import { monthsAround, type OrderDates } from "@/lib/tracking/orderDates";

type Dates = Record<string, OrderDates>;
interface Props { rows: OrderRow[]; d: PageDay; nameOf: (kind: string) => string; hrefOf: (r: OrderRow) => string }

/** The orders of the list over their days (#1318): from the first paper to the expected finish, the due day as a dot. */
export default function OrdersDates({ dates, ...p }: Props & { dates: Promise<Dates | "failed" | null> }) {
  return <Suspense fallback={<Loading rows={8} />}><Read dates={dates} {...p} /></Suspense>;
}
function Read({ dates, ...p }: Props & { dates: Promise<Dates | "failed" | null> }) {
  const got = use(dates);
  return got === "failed" || !got ? <Failed title="The days of the orders were not read">The list itself is right. Refresh the page in a minute.</Failed> : <Drawn dates={got} {...p} />;
}

const NOT_KNOWN: OrderDates = { from: null, to: null };
/** How an order stands against its due day. */
function standOf(r: OrderRow, { from, to }: OrderDates): { word: string; tone: Tone } {
  if (r.held === "closed") return { word: "Closed", tone: "success" };
  if (r.late) return { word: `${formatFigure(r.late.daysLate)} day${r.late.daysLate === 1 ? "" : "s"} late`, tone: "danger" };
  if (r.held === "hold") return { word: "On hold", tone: "unknown" };
  if (r.expected) return { word: "Will be late", tone: "warning" };
  if (r.held === "made") return { word: "Made, to deliver", tone: "success" };
  if (to && r.due && to > r.due) return { word: "After its due day", tone: "warning" };
  if (to) return { word: "In time", tone: "success" };
  return r.held === "idle" && !from ? { word: "Not started", tone: "unknown" } : { word: "No expected day", tone: "unknown" };
}

function Drawn({ rows, dates, d, nameOf, hrefOf }: Props & { dates: Dates }) {
  const router = useRouter(), [said, say] = useAddress("time");
  const whole = useMemo(() => {
    const { first, months } = monthsAround(d.day, rows.flatMap((r) => { const x = dates[r.mo.toUpperCase()]; return [x?.from ?? null, x?.to ?? null, r.due]; }));
    return { first, months, cut: months > 3 ? "half" as const : "week" as const };
  }, [rows, dates, d.day]);
  const near = useNearer(whole, { kept: { said, say: (s) => say(s ?? "") } });
  const draw = useCallback((r: OrderRow) => {
    const x = dates[r.mo.toUpperCase()] ?? NOT_KNOWN, s = standOf(r, x), start = x.from ?? (x.to ? d.day : null);
    return {
      name: <span className="new-two"><b>{r.mo}</b><span className="hd-muted">{r.kva ? nameOf(r.kva) : r.bom}</span></span>,
      says: [s.word, x.from && `first paper ${formatDayShort(x.from)}`, x.to && `expected ${formatDayShort(x.to)}`, r.due && `due ${formatDayShort(r.due)}`].filter(Boolean).join(", "),
      dates: <>{start && <DateSpan from={start} to={x.to} tone={s.tone} thin={!x.from} mark="run" label={x.to ? `Expected ${formatDayShort(x.to)}` : "No expected finish"} />}{r.due && <DateDot day={r.due} tone="info" mark="due" label={`Due ${formatDayShort(r.due)}`} />}</>,
      last: <span className="new-two"><Status tone={s.tone}>{s.word}</Status><span className="hd-muted">{formatFigure(r.left)} left, {HELD_LABEL[r.held].toLowerCase()}</span></span>,
    };
  }, [dates, d.day, nameOf]);
  return (
    <div className="new-list new-dates">
      <DateRows label="Orders over their days" rows={rows} rowKey={rowKeyOf} time={near.now} near={near} today={d.day} names={{ head: "Order", wide: 165 }} last={{ head: "How it stands", wide: 185 }} high={52} draw={draw}
        tell={(r, mark) => { const x = dates[r.mo.toUpperCase()] ?? NOT_KNOWN; return mark === "due" ? `Due ${formatDayShort(r.due!)}` : `${x.from ? `First paper ${formatDayShort(x.from)}` : "No paper of it here"}, ${x.to ? `expected ${formatDayShort(x.to)}` : "no pace to expect it by"}${r.due ? `, due ${formatDayShort(r.due)}` : ""}`; }}
        onOpen={(r) => router.push(hrefOf(r))} />
      <p className="hd-muted">A stretch goes from the first paper to the day the last component is expected at the floor&apos;s pace; it fades where a stage has no pace, and is a thin line from today where the app holds no paper of it. The list expects an order by its line&apos;s target a day, this drawing by each stage&apos;s own pace, so the two days can differ. The dot is the due day. Press an order to open it.</p>
    </div>
  );
}
