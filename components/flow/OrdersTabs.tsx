import { Segmented } from "@/components/primitives";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

export type OrdersTab = "orders" | "weekly" | "delays" | "boms";
const TABS: readonly { tab: OrdersTab; word: string; href: string; title: string }[] = [
  { tab: "orders", word: "Orders", href: "/orders", title: "Every open order by the station it waits at" },
  { tab: "weekly", word: "Weekly plan", href: "/orders/weekly", title: "One week's promises day by day (transformers: the other lines' plans carry no week)" },
  { tab: "delays", word: "Delay notes", href: "/orders/delays", title: "Every delay noted: why, the day expected and how late the MO ran" },
  { tab: "boms", word: "BoMs", href: "/trace", title: "The line's active BoMs, every MO of each summed" },
];

/** The Orders page's four faces, each with its own address. `line`: the one on screen, kept where the face reads one. */
export function OrdersTabs({ here, d, line }: { here: OrdersTab; d?: PageDay; line?: string }) {
  return <Segmented label="Orders" value={here} scroll={false} options={TABS.map((t) => {
    const href = line && t.tab !== "weekly" && t.tab !== "delays" ? `${t.href}?line=${line}` : t.href;
    return { value: t.tab, label: t.word, word: t.word, title: t.title, href: d ? dayHref(href, d) : href };
  })} />;
}
