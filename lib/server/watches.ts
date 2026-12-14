import "server-only";
import { formatDayShort } from "@/lib/domain/format";
import { canSee } from "@/lib/domain/access";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { deliveryRiskMarkdown, type DeliveryRisk } from "@/lib/tracking/deliveryRisk";
import { stuckWorkMarkdown, type StuckWork } from "@/lib/tracking/stuckWork";
import { notSuppliedMarkdown, type NotSupplied } from "@/lib/tracking/notSupplied";
import type { ByLine } from "@/lib/tracking/watchList";
import { engineDeliveryRisk, engineNotSupplied, engineStuckWork } from "./tracking";

// The watches (#509, the assistant's ideas list): what the engine judges needs attention, each read once and listed per
// line. The assistant's tools (lib/server/ai/tools/watch.ts) and the morning alert (watchAlerts.ts) both go over this
// list, so the next watch is one entry here.

/** An order a watch lists: its line, MO and Plan Tracker link. */
export interface WatchOrder { line: ProductLine; mo: string; href: string }

export interface Watch<D = unknown> {
  /** The push's tag (one per watch: a new one replaces the day before's). */
  tag: string;
  /** The inbox title of a factory day's alert. */
  title: (day: string) => string;
  /** The engine's judgement now; null when nothing is recorded yet. */
  read: (now: Date) => Promise<D | null>;
  byLine: (d: D) => ByLine<WatchOrder>;
  /** The alert's words for the lines the person sees. */
  markdown: (d: D, lines: readonly ProductLine[]) => string;
  /** The push's one line: n orders on these lines. */
  push: (n: number, lines: readonly ProductLine[]) => string;
}

/** The lines asked (one, or all) that a person's Plan Tracker sight opens: what a watch shows them. */
export const linesSeen = (hidden: ReadonlySet<string>, line?: ProductLine) => PRODUCT_LINES.filter((l) => (!line || l === line) && canSee(hidden, "tracker.read", l));

const orders = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

export const RISK_WATCH: Watch<DeliveryRisk> = {
  tag: "delivery-risk",
  title: (day) => `Orders at risk of missing their due day · ${formatDayShort(day)}`,
  read: (now) => engineDeliveryRisk(now),
  byLine: (r) => r.byLine,
  markdown: deliveryRiskMarkdown,
  push: (n, lines) => `${orders(n, "order")} (${lines.join(", ")}) will miss the due day at the line's pace.`,
};

export const STUCK_WATCH: Watch<StuckWork> = {
  tag: "stuck-work",
  title: (day) => `Work that stopped · ${formatDayShort(day)}`,
  read: (now) => engineStuckWork(now),
  byLine: (s) => s.byLine,
  markdown: stuckWorkMarkdown,
  push: (n, lines) => `${orders(n, "started order")} (${lines.join(", ")}) had no paper on the last recorded days.`,
};

export const NOT_SUPPLIED_WATCH: Watch<NotSupplied> = {
  tag: "not-supplied",
  title: (day) => `Finished, not on the MTR · ${formatDayShort(day)}`,
  read: (now) => engineNotSupplied(now),
  byLine: (n) => n.byLine,
  markdown: (n, lines) => notSuppliedMarkdown(n, lines),
  push: (n) => `${orders(n, "transformer order")} finished in full, not all supplied on the MTR.`,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each watch is called only with its own read's data
export const WATCHES: readonly Watch<any>[] = [RISK_WATCH, STUCK_WATCH, NOT_SUPPLIED_WATCH];
