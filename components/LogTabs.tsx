"use client";

import { carryPaper, useShownPaper } from "@/components/PaperPanel";
import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { NAV_ICON } from "@/components/NavBits";
import { Segmented, type SegOption } from "@/components/primitives";
import { overlayOpen } from "@/components/RowPick";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import type { MissingPaper } from "@/lib/tracking/papersNudge";
import type { logTabCounts } from "@/lib/server/tracking";

/** The Log's tabs (#1003, Beda 16-12): the records that come from the papers, one tab each. */
export type LogTab = "prod" | "att" | "stops";
export type LogTabCounts = Awaited<ReturnType<typeof logTabCounts>>;

const TABS: readonly { tab: LogTab; word: string; icon: keyof typeof NAV_ICON; title: string }[] = [
  { tab: "prod", word: "Production", icon: "log", title: "The production rows and the extra work, with the paper each came from" },
  { tab: "att", word: "Attendance", icon: "attendance", title: "Each paper's attendance rows of the day" },
  { tab: "stops", word: "Stops", icon: "stops", title: "The day's machine stops, each with its paper" },
];
const CARRY = ["q", "lineOf", "shift"] as const;
// the other tabs' pages fetched whole once the tab row shows (kept per next.config staleTimes): a tab opens at once
const FULL = { kind: "full" } as unknown as Parameters<ReturnType<typeof useRouter>["prefetch"]>[1];
const typing = (t: EventTarget | null) => t instanceof Element && !!t.closest("input, select, textarea, [contenteditable]");

/** One row of tabs over the Log's three pages (Production = /log, Attendance and Stops = /shifts): each with its count,
 *  a paper's own when one is open (an empty one too: what the reader missed is added there); the day, the search, the line, the shift and the open paper go
 *  along. Ctrl + ← → moves between the tabs, Shift + ← → to the day before / after. Under it, the papers the day still
 *  misses (one day shown), a click filters that shift. */
export function LogTabs({ here, day, counts, missing = [], records = false }: { /** On the Records page (#1257): its tabs are its own ?view=. */ records?: boolean; here: LogTab; /** the one day Attendance and Stops open */ day: string; counts: LogTabCounts; missing?: readonly MissingPaper[] }) {
  const sp = useSearchParams(), router = useRouter(), path = usePathname();
  // the paper open beside the rows: the panel's own (the address's ?paper= lags behind it)
  const paper = useShownPaper();
  const shown = paper !== null ? counts.byPaper[paper] ?? { prod: 0, att: 0, stops: 0 } : counts;
  const carried = () => {
    const q = new URLSearchParams();
    for (const k of CARRY) { const v = sp.get(k); if (v) q.set(k, v); }
    return q;
  };
  const hrefOf = (tab: LogTab, d = day) => {
    if (tab === here && d === day) { const q = new URLSearchParams(sp); q.delete("paper"); return `${path}?${q}`; }
    const q = carried();
    if (tab === "prod") { q.set("day", d); return `/${records ? "records" : "log"}?${q}`; }
    q.set("view", tab === "att" ? "attendance" : "downtime"); q.set("day", d);
    const sec = sp.get("sec");
    if (sec && here !== "prod") q.set("sec", sec);
    return `/${records ? "records" : "shifts"}?${q}`;
  };
  // the other two tabs fetched whole for this day once (no paper in their address): a click opens them at once
  const others = TABS.filter((t) => t.tab !== here).map((t) => hrefOf(t.tab)).join(" ");
  useEffect(() => { for (const h of others.split(" ")) router.prefetch(h, FULL); }, [others, router]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e.target) || overlayOpen() || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      const dir = e.key === "ArrowRight" ? 1 : -1;
      if (e.ctrlKey || e.metaKey) {
        const next = TABS[TABS.findIndex((t) => t.tab === here) + dir];
        if (next) { e.preventDefault(); carryPaper(paper); router.push(hrefOf(next.tab)); }
      } else if (e.shiftKey && !e.altKey) { e.preventDefault(); router.push(hrefOf(here, addDaysISO(day, dir))); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  const options: SegOption<LogTab>[] = TABS.map((t) => {
    const Icon = NAV_ICON[t.icon], n = shown[t.tab];
    return {
      value: t.tab, word: t.word, label: t.word, icon: records ? undefined : <Icon size={15} aria-hidden />, count: n, href: hrefOf(t.tab),
      title: `${t.title}${paper !== null ? ` (the paper open: ${n})` : ""} · Ctrl + ← → between the tabs, Shift + ← → the day before / after`,
    };
  });
  const shiftHref = (shift: string) => { const q = new URLSearchParams(sp); q.set("shift", shift); return `${path}?${q}`; };
  return (
    <div className="space-y-2" onClickCapture={(e) => { if ((e.target as Element).closest(".seg a")) carryPaper(paper); }}>
      <Segmented tabs={!records} label={records ? "Records" : "Log"} value={here} scroll={false} options={options} />
      {missing.length > 0 && (
        <p role="status" className="log-missing">
          <b>No paper yet:</b>
          {missing.map((m) => (
            here === "prod"
              ? <a key={`${m.dept}|${m.shift}`} href={shiftHref(m.shift)} onClick={(e) => { e.preventDefault(); router.replace(shiftHref(m.shift), { scroll: false }); }} title={`${m.dept} (${m.line}) handed in no paper for the ${m.shift.toLowerCase()} shift: show that shift's rows`}>{m.dept} · {m.shift}</a>
              : <span key={`${m.dept}|${m.shift}`} title={`${m.dept} (${m.line}) handed in no paper for the ${m.shift.toLowerCase()} shift`}>{m.dept} · {m.shift}</span>
          ))}
        </p>
      )}
    </div>
  );
}
