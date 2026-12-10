import "server-only";
import { reportFor } from "@/lib/server/tracking";
import { LINE_LOOK } from "@/lib/tracking/plans";
import { isoOf, parseCell, serialOf, SHIFTS, viewRows } from "@/lib/tracking/views";
import type { Grid, TrackOutput } from "@/lib/tracking/engine";
import { guarded, json } from "./result";
import { type ReadTool } from "./types";

// The production report for the assistant (Beda 09-12 card: "the chat reads the new report"): the numbers the tracking
// engine computes from the recorded papers (TrackRow) — the Dashboard's plan figures per line, the Delayed MOs, the
// machine logs and the departments' table of the Daily report — for one recorded day and shift, the rows the app's own
// views give (lib/tracking/views.ts viewRows). Read-only, from the screens' cached run (lib/server/tracking.ts reportFor):
// never a run of the engine per question.

const PARTS = ["dashboard", "delayed", "machines", "departments"] as const;
type Part = (typeof PARTS)[number];

interface ReportInput {
  date?: string;
  shift?: (typeof SHIFTS)[number]["id"];
  parts?: Part[];
}

/** A view's rows as the screen shows its cells (a link is its shown text), trailing blanks off, blank rows dropped. */
export function shownRows(rows: Grid): string[][] {
  return rows.flatMap((r) => {
    const c = r.map((v) => parseCell(v).text);
    while (c.length && c[c.length - 1] === "") c.pop();
    return c.length ? [c] : [];
  });
}

/** The Daily report's rows without the attendance beside them (cells 13-20, VIEWS "daily"): for someone whose Shifts
 *  screen is hidden — attendance is that screen's data. A row left with nothing but its kind goes. */
export function withoutAttendance(rows: Grid): Grid {
  return rows.map((r) => r.slice(0, 13)).filter((r) => r.slice(1).some((c) => c !== "" && c !== null && c !== undefined));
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

export const getProductionReport: ReadTool<ReportInput> = {
  kind: "read",
  name: "get_production_report",
  cacheable: true,
  title: "Reading the production report",
  description:
    "The production report the app computes from the recorded papers (the tracking engine): for one recorded day and shift. dashboard (default) = per line — transformers, LV panels, meter boxes — planned, done and remaining units to date, achievement, MOs open / delayed / not late / finished, and the report day's headline (pieces per stage, workers). delayed = the Delayed MOs list (planned, done, left, due, days late, why late, what is still open, expected delivery, delay reason and action, and the missing papers). machines = the machine logs (per machine: FG / BOM, component, parts, day / night / total pieces). departments = the Daily report's department × component table with target and achieved %, the attendance beside it (and the workers on the dashboard) for someone who sees Shifts. Rows are the screen's rows: the first cell is the row's kind (S section, H header, the rest records and totals). With no date: the newest recorded day. These are the numbers the Plan Tracker and Shifts show; use this before query_database for production, output and delays.",
  schema: {
    type: "object",
    properties: {
      date: { type: "string", format: "date", description: "The report day (YYYY-MM-DD); the newest recorded day when left out or not recorded." },
      shift: { type: "string", enum: SHIFTS.map((s) => s.id), description: "full = day + night (default), day or night." },
      parts: { type: "array", items: { type: "string", enum: [...PARTS] }, minItems: 1, maxItems: PARTS.length, description: "What to read; dashboard alone when left out." },
    },
    additionalProperties: false,
  },
  // the numbers of the Plan Tracker of both lines and of Shifts (the Daily log left the app, D210): open to every chat,
  // the attendance in it only to whom sees Shifts
  tabs: [],
  status: (i) => `Reading the production report${i.date ? ` of ${i.date}` : ""}`,
  run: guarded(async (i, ctx) => {
    const attendance = !ctx.hidden.has("shifts");
    const rep = await reportFor(i.date ?? null, i.shift ?? null);
    if (!rep) return { ok: true, text: "No production is recorded in the app yet." };
    const want = new Set<Part>(i.parts ?? ["dashboard"]);
    const day = rep.rd !== null ? isoOf(rep.rd) : null;
    // the Delayed MOs carry the missing papers, which only a whole-day run has (as the Dashboard)
    const whole = want.has("delayed") && rep.out.gaps?.off && day ? await reportFor(day, SHIFTS[0].id) : null;
    const out: TrackOutput = whole ? { ...rep.out, gaps: whole.out.gaps } : rep.out;
    const view = (id: "delayed" | "machines" | "daily") => { const v = viewRows(out, id); return { title: v.top || undefined, rows: shownRows(v.rows) }; };
    const read: Record<Part, () => unknown> = {
      dashboard: () => {
        const d = dashboardOf(out);
        if (attendance) return d;
        const reportDay: Partial<typeof d.reportDay> = { ...d.reportDay };
        delete reportDay.workersPresent;
        return { ...d, reportDay };
      },
      delayed: () => ({ count: out.dl?.n ?? null, ...view("delayed") }),
      machines: () => view("machines"),
      departments: () => attendance ? view("daily").rows : shownRows(withoutAttendance(viewRows(out, "daily").rows)),
    };
    return json({
      day, shift: rep.shift.id,
      ...(i.date && serialOf(i.date) !== rep.rd ? { note: `${i.date} is not a recorded day: this is the newest recorded day` } : {}),
      recordedDays: rep.days.slice(0, 14).map(isoOf),
      ...Object.fromEntries(PARTS.filter((p) => want.has(p)).map((p) => [p, read[p]()])),
    });
  }, "read the production report"),
};

export const PRODUCTION_REPORT_TOOLS = [getProductionReport] as const;
