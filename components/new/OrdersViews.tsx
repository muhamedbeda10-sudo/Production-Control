"use client";

import { Tabs } from "hadi-next";
import { ordersHref } from "@/components/flow/OrdersTabs";
import type { ProductLine } from "@/lib/domain/lines";
import { newHref } from "@/lib/domain/newPages";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

/** The views of the Orders page. By station and the delay record are made; the others open as they stand on today's page until theirs are. */
export function OrdersViews({ here = "station", d, line }: { here?: "station" | "delays"; d: PageDay; line: ProductLine }) {
  return (
    <Tabs label="Orders" value={here} tabs={[
      { value: "station", label: "By station", href: dayHref(newHref(ordersHref("orders", line)), d) },
      { value: "order", label: "By order", href: dayHref(ordersHref("orders", line), d) },
      { value: "week", label: "Weekly plan", href: dayHref(ordersHref("week", line), d) },
      { value: "delays", label: "Delay record", href: dayHref(newHref(ordersHref("delays", line)), d) },
    ]} />
  );
}
