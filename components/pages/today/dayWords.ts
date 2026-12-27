import { formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import type { TodayPage as Feed } from "@/lib/server/todayPage";
import type { DeptDayRow } from "@/lib/tracking/dayDepts";
import type { Amount, DayMachine, MachineState } from "@/lib/tracking/dayMachines";

// The words of Today's two tables, for the page and for its Excel file.

export const STATE: Record<MachineState, { word: string; tone?: "danger" | "info" | "warning" }> = {
  little: { word: "Little", tone: "danger" }, much: { word: "Much", tone: "info" }, stood: { word: "Stopped long", tone: "warning" }, over: { word: "Over the orders", tone: "warning" },
  usual: { word: "As usual" }, few: { word: "Too few days" }, none: { word: "Nothing written" },
};

export const mostWords = (xs: readonly Amount[], n = 2) => xs.slice(0, n).map((x, i) => `${i ? x.what.toLowerCase() : x.what} ${formatFigure(x.n)}`).join(", ");
export function outsideWords(m: DayMachine): string {
  const kinds = [...new Set(m.other.map((o) => `${o.kind}|${o.sheets}`))].map((k) => { const of = m.other.filter((o) => `${o.kind}|${o.sheets}` === k); return `${formatFigure(of.reduce((n, o) => n + o.n, 0))} ${of[0].sheets ? "sheets" : "pieces"}, ${of[0].kind.toLowerCase()}`; });
  return [m.beyond.length && `${mostWords(m.beyond)} over the orders`, ...kinds].filter(Boolean).join("; ");
}

/** The last row: the whole units each line finished, against its target. */
export const FINISHED: DeptDayRow = { key: "finished", label: "Finished units", cells: { TR: [], LV: [], MB: [] }, held: "Press a figure for the seven days before" };
export const finishedWords = (l: Feed["lines"][number]) => (l.made === null ? "No paper" : `${formatFigure(l.made)}${l.target === null ? "" : ` of ${formatFigure(l.target)}`}`);
export const shareWords = (x: DeptDayRow, line: ProductLine) => x.cells[line].map((c) => `${c.state === "nopaper" ? (x.key === "deliver" ? "No MTR row" : "No paper") : c.share === null ? "–" : `${c.share}%`}${c.word && ` ${c.word}`}`).join(", ") || "–";
