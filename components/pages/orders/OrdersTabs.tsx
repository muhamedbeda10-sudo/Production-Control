"use client";

import { useSearchParams } from "next/navigation";
import { useCanSee } from "@/components/TabAccess";
import { ViewTabs } from "@/components/pages/ViewTabs";
import { LINE_PARAM, lineParam } from "@/lib/domain/lines";
import { handoverHref, ordersHref, ordersNowHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

export type OrdersTab = "push" | "now" | "asked" | "finished" | "order" | "station" | "delays" | "handover";

/** The views of Orders, the same row of them on each. A line picked goes along; so do the BoMs, on the views that
 *  narrow by them; a type goes between the views that hold the lines together. */
export function OrdersTabs({ here, d }: { /** None on one order's own page. */ here?: OrdersTab; d: PageDay }) {
  const sp = useSearchParams(), sees = useCanSee(), line = lineParam(sp.get(here === "handover" ? "lineOf" : LINE_PARAM)), type = sp.get("type"), boms = sp.get("boms");
  const together = (href: string) => {
    const [path, query] = href.split("?"), q = new URLSearchParams(query);
    if (line && here && ["push", "now", "asked", "finished", "delays", "handover"].includes(here)) q.set(LINE_PARAM, line);
    if (type) q.set("type", type);
    if (boms) q.set("boms", boms);
    return dayHref(q.size ? `${path}?${q}` : path, d);
  };
  const one = (view: "order" | "station") => dayHref(`${line ? ordersHref(view, line) : `/orders?view=${view}`}${boms ? `&boms=${encodeURIComponent(boms)}` : ""}`, d);
  return (
    <ViewTabs label="Orders" value={here ?? ""} tabs={[
      { value: "push", label: "To push", href: together("/orders") },
      { value: "now", label: "Working now", href: together(ordersNowHref("now")) },
      { value: "asked", label: "Asked for", href: together(ordersNowHref("asked")) },
      { value: "finished", label: "Finished", href: together(ordersNowHref("finished")) },
      { value: "order", label: "All orders", href: one("order") },
      { value: "station", label: "By station", href: one("station") },
      ...(sees("/orders/delays") ? [{ value: "delays", label: "Delay record", href: dayHref(line ? ordersHref("delays", line) : "/orders?view=delays", d) }] : []),
      ...(sees("/handover") ? [{ value: "handover", label: "Handover", href: dayHref(`${handoverHref()}${line && here && here !== "order" && here !== "station" ? `&lineOf=${line}` : ""}`, d) }] : []),
    ]} />
  );
}
