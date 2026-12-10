// The production report as the assistant reads it (lib/server/ai/tools/productionReport.ts): pure, so the screen lock
// (screenLock.ts) pins it like the screens.
import { LINE_LOOK } from "./plans";
import { parseCell, viewRows } from "./views";
import type { Grid, TrackOutput } from "./engine";

export const PARTS = ["dashboard", "delayed", "machines", "departments"] as const;
export type Part = (typeof PARTS)[number];

/** A view's rows as the screen shows its cells (a link is its shown text), trailing blanks off, blank rows dropped. */
export function shownRows(rows: Grid): string[][] {
  return rows.flatMap((r) => {
    const c = r.map((v) => parseCell(v).text);
    while (c.length && c[c.length - 1] === "") c.pop();
    return c.length ? [c] : [];
  });
}

// the engine's plan lines (raw.lines), in its order (engine LN3): transformers, LV panels, meter boxes
const DASH_LINES = [LINE_LOOK.TX.plan, LINE_LOOK.LV.plan, LINE_LOOK.MB.plan];
type RawLine = { none?: boolean; req?: number; dn?: number; left?: number; ach?: number; del?: number; nMO?: number; open?: number; prog?: number; done?: number; mk?: number; tg?: number | "" };
type RawDash = { lines?: RawLine[]; mach?: string[]; logN?: number; logIss?: number; pcs?: Record<string, number>; pcsSh?: Record<string, [number, number]>; mtrQ?: number; att?: Record<string, [number, number]> };

/** The Dashboard from the engine's own numbers (not its laid-out tiles): per line the plan to date and the report day's
 *  complete units against the target, then the report day itself (pieces per stage, machines, log, supply, workers). */
export function dashboardOf(out: TrackOutput) {
  const raw = (out.dash?.raw ?? {}) as RawDash;
  const lines = (raw.lines ?? []).map((l, i) => l.none ? { line: DASH_LINES[i], orders: 0 } : {
    line: DASH_LINES[i], plannedUnits: l.req, doneUnits: l.dn, remainingUnits: l.left,
    achievement: l.req ? `${Math.round(((l.ach ?? l.dn ?? 0) / l.req) * 100)}%` : "0%",
    mos: l.nMO, openMos: l.open, delayedMos: l.del, notLateMos: l.prog, finishedMos: l.done,
    reportDay: { completeUnits: l.mk, targetPerDay: l.tg },
  });
  const stages = Object.fromEntries(Object.entries(raw.pcs ?? {}).map(([st, n]) => [st, { pieces: n, day: raw.pcsSh?.[st]?.[0], night: raw.pcsSh?.[st]?.[1] }]));
  return {
    title: out.dash?.top, lines,
    reportDay: { stages, machinesWorked: raw.mach?.length, logEntries: raw.logN, logEntriesWithIssues: raw.logIss, suppliedToArea2: raw.mtrQ, workersPresent: raw.att },
  };
}

/** The parts asked for, in PARTS order. */
export function reportParts(out: TrackOutput, want: ReadonlySet<Part>): Partial<Record<Part, unknown>> {
  const view = (id: "delayed" | "machines" | "daily") => { const v = viewRows(out, id); return { title: v.top || undefined, rows: shownRows(v.rows) }; };
  const read: Record<Part, () => unknown> = {
    dashboard: () => dashboardOf(out),
    delayed: () => ({ count: out.dl?.n ?? null, ...view("delayed") }),
    machines: () => view("machines"),
    departments: () => view("daily").rows,
  };
  return Object.fromEntries(PARTS.filter((p) => want.has(p)).map((p) => [p, read[p]()]));
}
