"use client";

import { ViewTabs } from "@/components/pages/ViewTabs";
import type { ProductLine } from "@/lib/domain/lines";
import { ordersHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

/** The views of the Orders page. */
export function OrdersViews({ here = "station", d, line }: { here?: "station" | "order" | "week" | "plans" | "delays"; d: PageDay; line: ProductLine }) {
  return (
    <ViewTabs label="Orders" value={here} tabs={[
      { value: "station", label: "By station", href: dayHref(ordersHref("orders", line), d) },
      { value: "order", label: "By order", href: dayHref(`${ordersHref("orders", line)}&view=order`, d) },
      { value: "week", label: "Weekly plan", href: dayHref(ordersHref("week", line), d) },
      { value: "plans", label: "Plans", href: dayHref(`${ordersHref("orders", line)}&view=plans`, d) },
      { value: "delays", label: "Delay record", href: dayHref(ordersHref("delays", line), d) },
    ]} />
  );
}
