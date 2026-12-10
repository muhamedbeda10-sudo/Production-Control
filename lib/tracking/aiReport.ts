// The production report as the assistant reads it (lib/server/ai/tools/productionReport.ts): pure, so the screen lock
// (screenLock.ts) pins it like the screens.
import { shownText } from "./days";
import { delayedExtras } from "./paperChecks";
import type { Grid, TrackOutput } from "./engine";

/** Each plan's name, as the assistant names it. */
const PLAN_NAME = { TX: "Transformers", LV: "LV panels (USS / PSS)", MB: "Meter boxes" } as const;

export const PARTS = ["dashboard", "delayed", "machines", "departments"] as const;
export type Part = (typeof PARTS)[number];

/** A view's rows as the screen shows its cells (a link is its shown text), trailing blanks off, blank rows dropped. */
export function shownRows(rows: Grid): string[][] {
  return rows.flatMap((r) => {
    const c = r.map(shownText);
    while (c.length && c[c.length - 1] === "") c.pop();
    return c.length ? [c] : [];
  });
}

/** The Dashboard from the engine's own numbers (not its laid-out tiles): per line the plan to date and the report day's
 *  complete units against the target, then the report day itself (pieces per stage, machines, log, supply, workers). */
export function dashboardOf(out: TrackOutput) {
  const { day, today } = out.result.dashboard;
  const lines = (["TX", "LV", "MB"] as const).map((key) => {
    const l = day.lines[key], line = PLAN_NAME[key];
    return l.none ? { line, orders: 0 } : {
      line, plannedUnits: l.req, doneUnits: l.dn, remainingUnits: l.left,
      achievement: l.req ? `${Math.round(((l.ach ?? l.dn ?? 0) / l.req) * 100)}%` : "0%",
      mos: l.nMO, openMos: l.open, delayedMos: l.del, notLateMos: l.prog, finishedMos: l.done,
      reportDay: { completeUnits: l.mk, targetPerDay: l.tg },
    };
  });
  const stages = Object.fromEntries(Object.entries(today.pcs).map(([st, n]) => [st, { pieces: n, day: today.pcsByShift[st]?.[0], night: today.pcsByShift[st]?.[1] }]));
  return {
    title: out.dash?.top, lines,
    reportDay: { stages, machinesWorked: today.machines, logEntries: today.entries, logEntriesWithIssues: today.issues, suppliedToArea2: today.supplied, workersPresent: today.att },
  };
}

/** The parts asked for, in PARTS order. */
export function reportParts(out: TrackOutput, want: ReadonlySet<Part>): Partial<Record<Part, unknown>> {
  const view = (rows: Grid, top: unknown) => ({ title: (typeof top === "string" && top) || undefined, rows: shownRows(rows) });
  const read: Record<Part, () => unknown> = {
    dashboard: () => dashboardOf(out),
    // the Delayed MOs tab + what Paper gaps lists (D208)
    delayed: () => ({ count: out.dl?.n ?? null, ...view([...(out.dl?.rows ?? []), ...delayedExtras(out)], out.dl?.top) }),
    machines: () => view(out.mc?.rows ?? [], out.mc?.top),
    departments: () => shownRows(out.dr?.body ?? []),
  };
  return Object.fromEntries(PARTS.filter((p) => want.has(p)).map((p) => [p, read[p]()]));
}
