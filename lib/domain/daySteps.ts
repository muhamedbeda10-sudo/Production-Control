// The day's four steps in words (Today): papers in, rows to look at, the report, what to give to Area 2. The counts are
// the pages' own (lib/server/today.ts, lib/server/handoverPage.ts). Pure.
import { formatFigure } from "./format";
import type { DaySteps } from "@/lib/server/today";

export interface DayStep { label: string; figure: string; detail: string; done: boolean; href: string; link: string }
const s = (n: number) => (n === 1 ? "" : "s");

/** What is missing, a department once with its shifts: "Bending day, Painting day and night". */
export function missingWords(missing: readonly { dept: string; shift: string }[]): string {
  const by = new Map<string, Set<string>>();
  for (const m of missing) by.set(m.dept, (by.get(m.dept) ?? new Set()).add(m.shift.toLowerCase()));
  return [...by].map(([dept, shifts]) => `${dept} ${[...shifts].join(" and ")}`).join(", ");
}

export function daySteps(x: DaySteps, painted: { orders: number; pieces: number } | null): DayStep[] {
  const { status, blocked, warnings } = x.report, { look, total, kinds } = x.rows;
  return [
    { label: "Papers", done: !!x.papers && x.papers.missing.length === 0, href: "/records?view=papers", link: "See the papers",
      figure: x.papers ? `${formatFigure(x.papers.received)} of ${formatFigure(x.papers.expected)} in` : "Not known", detail: !x.papers ? "The day's papers could not be counted" : x.papers.missing.length ? `Missing: ${missingWords(x.papers.missing)}` : "Every paper is in" },
    { label: "Rows to look at", done: look === 0, href: "/records", link: look ? "Start with the first paper" : "Open the records",
      figure: `${formatFigure(look)} of ${formatFigure(total)}`, detail: look === 0 ? "Nothing needs a look" : kinds.slice(0, 2).map((k) => `${formatFigure(k.count)} ${k.kind.toLowerCase()}`).join(", ") },
    { label: "Report", done: !blocked && !warnings, href: "/reports", link: "Look at it and export",
      figure: blocked ? `Blocked, ${formatFigure(blocked)} to fix` : warnings ? `Ready, ${formatFigure(warnings)} warning${s(warnings)}` : status, detail: blocked ? "Fix what blocks it before sending" : "Nothing blocks sending it" },
    { label: "Handover", done: painted?.orders === 0, href: "/handover", link: painted?.orders ? "Ask Area 2 to receive them" : "Open the handover",
      figure: !painted ? "Not known" : painted.orders ? `${formatFigure(painted.orders)} order${s(painted.orders)}` : "Nothing to give", detail: !painted ? "It shows once the plans and papers are in" : painted.orders ? `${formatFigure(painted.pieces)} component${s(painted.pieces)} painted, not on the MTR` : "Every painted component is on the MTR" },
  ];
}
