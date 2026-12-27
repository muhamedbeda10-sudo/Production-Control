"use client";

import { ViewTabs } from "@/components/pages/ViewTabs";
import type { ProductLine } from "@/lib/domain/lines";
import { ordersHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

/** The lists of the Orders page, from any of them; its first one, by who to call, stands over all the lines. */
export function OrdersViews({ here, d, line }: { here: "station" | "order" | "week" | "plans" | "delays"; d: PageDay; line: ProductLine }) {
  const to = (view: Parameters<typeof ordersHref>[0]) => dayHref(ordersHref(view, line), d);
  return (
    <ViewTabs label="Orders" value={here} tabs={[
      { value: "calls", label: "Who to call", href: dayHref("/orders", d) },
      { value: "order", label: "All orders", href: to("order") },
      { value: "station", label: "By station", href: to("station") },
      { value: "week", label: "Weekly plan", href: to("week") },
      { value: "plans", label: "Plans", href: to("plans") },
      { value: "delays", label: "Delay record", href: to("delays") },
    ]} />
  );
}
