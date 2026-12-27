"use client";

import { useSearchParams } from "next/navigation";
import { useCanSee } from "@/components/TabAccess";
import { SubViews, ViewTabs } from "@/components/pages/ViewTabs";
import { LINE_PARAM, lineParam } from "@/lib/domain/lines";
import { handoverHref, ordersHref, ordersNowHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

export type OrdersTab = "push" | "now" | "asked" | "finished" | "order" | "station" | "delays" | "handover";

/** The five views of Orders (#1400); what one question splits into stands inside its view: the requests and the delay
 *  record in To push, what each station can take in All orders. */
const INSIDE = { push: ["push", "asked", "delays"], order: ["order", "station"] } as const satisfies Partial<Record<OrdersTab, readonly OrdersTab[]>>;
const LABEL: Record<OrdersTab, string> = { push: "To push", now: "Working now", asked: "Asked for", finished: "Finished", order: "All orders", station: "By station", delays: "Delay record", handover: "Handover" };
const TOGETHER: readonly OrdersTab[] = ["push", "now", "asked", "finished", "delays", "handover"];

/** Where each view is. A line picked goes along; so do the BoMs, on the views that narrow by them; a type goes between the
 *  views that hold the lines together. */
function useOrdersHref(here: OrdersTab | undefined, d: PageDay) {
  const sp = useSearchParams(), line = lineParam(sp.get(here === "handover" ? "lineOf" : LINE_PARAM)), type = sp.get("type"), boms = sp.get("boms");
  return (to: OrdersTab) => {
    if (to === "order" || to === "station") return dayHref(`${line ? ordersHref(to, line) : `/orders?view=${to}`}${boms ? `&boms=${encodeURIComponent(boms)}` : ""}`, d);
    if (to === "delays") return dayHref(line ? ordersHref("delays", line) : "/orders?view=delays", d);
    if (to === "handover") return dayHref(`${handoverHref()}${line && here && here !== "order" && here !== "station" ? `&lineOf=${line}` : ""}`, d);
    const [path, query] = (to === "push" ? "/orders" : ordersNowHref(to)).split("?"), q = new URLSearchParams(query);
    if (line && here && TOGETHER.includes(here)) q.set(LINE_PARAM, line);
    if (type) q.set("type", type);
    if (boms) q.set("boms", boms);
    return dayHref(q.size ? `${path}?${q}` : path, d);
  };
}

/** The views of Orders, the same row of them on each. */
export function OrdersTabs({ here, d }: { /** None on one order's own page. */ here?: OrdersTab; d: PageDay }) {
  const sees = useCanSee(), href = useOrdersHref(here, d);
  const on = here === "asked" || here === "delays" ? "push" : here === "station" ? "order" : here ?? "";
  const tabs: OrdersTab[] = ["push", "now", "finished", "order", ...(sees("/handover") ? ["handover" as const] : [])];
  return <ViewTabs label="Orders" value={on} tabs={tabs.map((value) => ({ value, label: LABEL[value], href: href(value) }))} />;
}

/** The lists inside To push, or inside All orders. */
export function OrdersInside({ here, d }: { here: OrdersTab; d: PageDay }) {
  const sees = useCanSee(), href = useOrdersHref(here, d), of = here === "order" || here === "station" ? INSIDE.order : INSIDE.push;
  const words: Partial<Record<OrdersTab, string>> = { push: "Who to call", order: "What holds each" };
  return <SubViews label={of === INSIDE.order ? "All orders" : "To push"} value={here} views={of.filter((v) => v !== "delays" || sees("/orders/delays")).map((value) => ({ value, label: words[value] ?? LABEL[value], href: href(value) }))} />;
}
