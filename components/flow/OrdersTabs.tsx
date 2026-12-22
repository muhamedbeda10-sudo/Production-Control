import { Segmented } from "@/components/primitives";
import { DEFAULT_LINE, type ProductLine } from "@/lib/domain/lines";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

export type OrdersTab = "orders" | "weekly" | "delays" | "boms";
const TABS: readonly { tab: OrdersTab; word: string; href: string; title: string }[] = [
  { tab: "orders", word: "Orders", href: "/orders", title: "Every open order by the station it waits at" },
  { tab: "weekly", word: "Weekly plan", href: "/orders/weekly", title: "One week's promises day by day (transformers: the other lines' plans carry no week)" },
  { tab: "delays", word: "Delay notes", href: "/orders/delays", title: "Every delay noted: why, the day expected and how late the MO ran" },
  { tab: "boms", word: "BoMs", href: "/trace", title: "The line's active BoMs, every MO of each summed" },
];

/** The Orders page's four faces, each with its own address. `line`: the one on screen. The weekly plan and the delay
 *  notes read no line: they carry it as `?on=` and hand it back here, so Orders opens on the line it was left on. */
export function OrdersTabs({ here, d, line }: { here: OrdersTab; d?: PageDay; line?: ProductLine | null }) {
  return <Segmented label="Orders" value={here} scroll={false} options={TABS.map((t) => {
    const reads = t.tab !== "weekly" && t.tab !== "delays";
    const href = line && (reads || line !== DEFAULT_LINE) ? `${t.href}?${reads ? "line" : "on"}=${line}` : t.href;
    return { value: t.tab, label: t.word, word: t.word, title: t.title, href: d ? dayHref(href, d) : href };
  })} />;
}
