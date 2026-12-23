import { Segmented } from "@/components/primitives";
import { hrefWithLine, type ProductLine } from "@/lib/domain/lines";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

/** What the Orders page draws (`?view=`): the open orders, one week's promises, or every delay noted. */
export type OrdersView = "orders" | "week" | "delays";
const VIEWS: readonly { view: OrdersView; word: string; title: string }[] = [
  { view: "orders", word: "Orders", title: "Every open order: where it waits, why it is late; grouped by station, BoM, week or due date" },
  { view: "week", word: "Weekly plan", title: "One week's promises day by day (transformers: the other lines' plans carry no week)" },
  { view: "delays", word: "Delay record", title: "Every delay ever noted, the finished orders' too: why, the day expected and how late it ran" },
];
export const ordersHref = (view: OrdersView, line: ProductLine): string => { const h = hrefWithLine("/orders", line); return view === "orders" ? h : `${h}&view=${view}`; };

/** The one Orders page's views (#1271, ADR 0132), the line and the day going along. */
export function OrdersTabs({ here, d, line }: { here: OrdersView; d: PageDay; line: ProductLine }) {
  return <Segmented label="Orders" value={here} scroll={false} options={VIEWS.map((v) => ({ value: v.view, label: v.word, title: v.title, href: dayHref(ordersHref(v.view, line), d) }))} />;
}
