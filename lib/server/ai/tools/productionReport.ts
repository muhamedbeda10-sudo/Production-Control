import "server-only";
import { reportFor } from "@/lib/server/tracking";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { SHIFTS } from "@/lib/tracking/days";
import type { TrackOutput } from "@/lib/tracking/engine";
import { PARTS, reportParts, type Part, type SeesLine } from "@/lib/tracking/aiReport";
import { canSee } from "@/lib/domain/access";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { guarded, json } from "./result";
import { type ReadTool } from "./types";

// The production report for the assistant (Beda 09-12 card: "the chat reads the new report"): the numbers the tracking
// engine computes from the recorded papers (TrackRow) — the Dashboard's plan figures per line, the Delayed MOs, the
// machine logs and the departments' table of the Daily report — for one recorded day and shift, the rows the app's own
// views give (lib/tracking/aiReport.ts reportParts). Read-only, from the screens' cached run (lib/server/tracking.ts reportFor):
// never a run of the engine per question.

interface ReportInput {
  date?: string;
  shift?: (typeof SHIFTS)[number]["id"];
  parts?: Part[];
}

export const getProductionReport: ReadTool<ReportInput> = {
  kind: "read",
  name: "get_production_report",
  cacheable: true,
  title: "Reading the production report",
  description:
    "The production report the app computes from the recorded papers (the tracking engine): for one recorded day and shift. dashboard (default) = per line — transformers, LV panels, meter boxes — planned, done and remaining units to date, achievement, MOs open / delayed / not late / finished, and the report day's headline (pieces per stage, workers). delayed = the Delayed MOs list (planned, done, left, due, days late, why late, what is still open, expected delivery, delay reason and action, and the missing papers). machines = the machine logs (per machine: FG / BOM, component, parts, day / night / total pieces). departments = the Daily report's department × component table with target and achieved %, the attendance beside it (and the workers on the dashboard) for someone who sees Shifts. Rows are the screen's rows: the first cell is the row's kind (S section, H header, the rest records and totals). With no date: the newest recorded day. These are the numbers the Plan Tracker and Shifts show; use this before query_database for production, output and delays. A line whose Plan Tracker is not opened for the person is left out of the lines, the Delayed MOs, the machine logs and the departments, and the dashboard's reportDay (every line's at once) with it.",
  schema: {
    type: "object",
    properties: {
      date: { type: "string", format: "date", description: "The report day (YYYY-MM-DD); the newest recorded day when left out or not recorded." },
      shift: { type: "string", enum: SHIFTS.map((s) => s.id), description: "full = day + night (default), day or night." },
      parts: { type: "array", items: { type: "string", enum: [...PARTS] }, minItems: 1, maxItems: PARTS.length, description: "What to read; dashboard alone when left out." },
    },
    additionalProperties: false,
  },
  // the Dashboard's numbers (audit SCR-3): closed to whom does not see the Dashboard; a line's figures, Delayed MOs and
  // machine and department rows only to whom sees that line's Plan Tracker; the attendance in it only to whom sees Shifts
  access: "report.read",
  status: (i) => `Reading the production report${i.date ? ` of ${i.date}` : ""}`,
  run: guarded(async (i, ctx) => {
    const attendance = !ctx.hidden.has("shifts");
    const seen = new Set(PRODUCT_LINES.filter((line) => canSee(ctx.hidden, "tracker.read", line)));
    const seesLine: SeesLine = (line) => seen.has(line);
    const rep = await reportFor(i.date ?? null, i.shift ?? null);
    if (!rep) return { ok: true, text: "No production is recorded in the app yet." };
    const want = new Set<Part>(i.parts ?? ["dashboard"]);
    const day = rep.rd !== null ? isoOf(rep.rd) : null;
    // the Delayed MOs carry the missing papers, which only a whole-day run has (as the Dashboard)
    const whole = want.has("delayed") && rep.out.gaps?.off && day ? await reportFor(day, SHIFTS[0].id) : null;
    const out: TrackOutput = whole ? { ...rep.out, result: { ...rep.out.result, papers: whole.out.result.papers } } : rep.out;
    return json({
      day, shift: rep.shift.id,
      ...(i.date && serialOf(i.date) !== rep.rd ? { note: `${i.date} is not a recorded day: this is the newest recorded day` } : {}),
      recordedDays: rep.days.slice(0, 14).map(isoOf),
      ...reportParts(out, want, { attendance, seesLine }),
    });
  }, "read the production report"),
};

export const PRODUCTION_REPORT_TOOLS = [getProductionReport] as const;
