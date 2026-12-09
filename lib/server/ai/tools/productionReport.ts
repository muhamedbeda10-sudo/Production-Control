import "server-only";
import { reportFor } from "@/lib/server/tracking";
import { isoOf, serialOf, SHIFTS } from "@/lib/tracking/views";
import { type ReadTool } from "./types";

// The production report for the assistant (Beda 09-12 card: "the chat reads the new report"): the numbers the tracking
// engine computes from the recorded papers (TrackRow) — the Dashboard, the Delayed MOs, the machine logs and the
// departments' table of the Daily report — for one recorded day and shift, as the app's screens show them. Read-only,
// from the screens' own cached run (lib/server/tracking.ts reportFor): never a run of the engine per question.

const PARTS = ["dashboard", "delayed", "machines", "departments"] as const;
type Part = (typeof PARTS)[number];
const SHIFT_IDS = SHIFTS.map((s) => s.id);

interface ReportInput {
  date?: string;
  shift?: (typeof SHIFTS)[number]["id"];
  parts?: Part[];
}

/** A sheet link's shown text ('=HYPERLINK("#gid…", "21 units")' -> '21 units'); every other value as it is. */
export function shown(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const m = /^=HYPERLINK\(".*?",\s*"(.*)"\)$/.exec(v);
  return m ? m[1].replace(/""/g, '"') : v;
}

/** A view's rows: links to their text, the trailing blanks of each row off, blank rows dropped. */
export function cleanRows(rows: unknown[][] | undefined, max: number): unknown[][] {
  const out: unknown[][] = [];
  for (const r of rows ?? []) {
    const c = r.map(shown);
    while (c.length && (c[c.length - 1] === "" || c[c.length - 1] == null)) c.pop();
    if (c.length) out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

// The Dashboard's plan tiles: one row of five per line from row 5, four rows apart, in the engine's line order (Engine.gs
// LN3 / buildDash): transformers, LV panels, meter boxes.
const TILE_LINES = ["Transformers (TX)", "LV panels (USS / PSS)", "Meter boxes (MB)"];

/** The Dashboard: each line's plan tiles by name (planned, done, remaining, achievement, delayed MOs, with their hints),
 *  then every other block's grid, its blanks dropped. */
export function dashboardOf(dash: { top?: unknown; blocks?: [number, number, unknown[][]][] } | undefined) {
  if (!dash) return null;
  const lines: Record<string, unknown>[] = [], blocks: unknown[][][] = [];
  for (const [row, col, grid] of dash.blocks ?? []) {
    const k = (row - 5) / 4;
    if (col === 3 && Number.isInteger(k) && TILE_LINES[k] && grid[0]?.[0] === "Planned") {
      const [labels, values, hints] = grid.map((r) => r.filter((v) => v !== ""));
      lines.push({ line: TILE_LINES[k], ...Object.fromEntries(labels.map((l, j) => [String(l), { value: shown(values?.[j]), hint: hints?.[j] }])) });
      continue;
    }
    const g = cleanRows(grid, 60).map((r) => r.filter((v) => v !== ""));
    if (g.length) blocks.push(g);
  }
  return { title: dash.top, lines, blocks };
}

const ROWS = { delayed: 120, machines: 250, departments: 80 };

export const getProductionReport: ReadTool<ReportInput> = {
  kind: "read",
  name: "get_production_report",
  cacheable: true,
  title: "Reading the production report",
  description:
    "The production report the app computes from the recorded papers (the tracking engine; recording is in the app since 09 Dec 2026, Read papers): for one recorded day and shift — dashboard (per line — transformers, LV panels, meter boxes — planned / done / remaining / achievement / delayed MOs, and the report day's pieces cut, bent, welded, painted, supplied and workers present), delayed (every delayed MO: planned, done, left, due, days late, why late, what is still open, expected delivery, delay reason and action), machines (the machine logs: per machine and shift the FG / BOM, component, parts and pieces, day / night / total) and departments (the Daily report's department × component table with target and achieved %, and the attendance beside it). Rows are the screen's rows: the first cell is the row's kind (S section, H header, D / P / Q / R record, M total). With no date: the newest recorded day. These numbers are what the Plan Tracker, the Daily log and Shifts show now; use this before query_database for production, delays and output.",
  schema: {
    type: "object",
    properties: {
      date: { type: "string", format: "date", description: "The report day (YYYY-MM-DD); the newest recorded day when left out or not recorded." },
      shift: { type: "string", enum: SHIFT_IDS, description: "full = day + night (default), day or night." },
      parts: { type: "array", items: { type: "string", enum: [...PARTS] }, minItems: 1, maxItems: PARTS.length, description: "What to read; all four when left out." },
    },
    additionalProperties: false,
  },
  // the Daily log shows these numbers now (D208); the report's own screens may be hidden too
  tabs: ["handover", "report.production"],
  status: (i) => `Reading the production report${i.date ? ` of ${i.date}` : ""}`,
  async run(i) {
    const rep = await reportFor(i.date ?? null, i.shift ?? null);
    if (!rep) return { ok: true, text: "No production is recorded in the app yet." };
    const want = new Set<Part>(i.parts ?? PARTS);
    const out = rep.out as Record<string, { rows?: unknown[][]; body?: unknown[][]; top?: unknown; n?: number; blocks?: [number, number, unknown[][]][] }>;
    const day = typeof rep.rd === "number" ? isoOf(rep.rd) : null;
    const recorded = rep.days.slice(0, 14).map(isoOf);
    return {
      ok: true,
      text: JSON.stringify({
        day, shift: rep.shift.id, asked: i.date ?? null, ...(i.date && serialOf(i.date) !== rep.rd ? { note: `${i.date} is not a recorded day: this is the newest recorded day` } : {}),
        recordedDays: recorded,
        ...(want.has("dashboard") ? { dashboard: dashboardOf(out.dash) } : {}),
        ...(want.has("delayed") ? { delayed: { count: out.dl?.n ?? null, rows: cleanRows(out.dl?.rows, ROWS.delayed) } } : {}),
        ...(want.has("machines") ? { machines: { title: out.mc?.top, rows: cleanRows(out.mc?.rows, ROWS.machines) } } : {}),
        ...(want.has("departments") ? { departments: cleanRows(out.dr?.body, ROWS.departments) } : {}),
      }),
    };
  },
};

export const PRODUCTION_REPORT_TOOLS = [getProductionReport] as const;
