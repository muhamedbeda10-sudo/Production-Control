import "server-only";
import { streamedWorkbookBytes } from "@/lib/server/excel";
import { floorRequest } from "@/lib/domain/floorKpis";
import { outputByTypeRows } from "@/lib/domain/outputByType";
import { productionDayRows, productionRequest, productionSheetRows, productionShiftRows } from "@/lib/domain/productionDashboard";
import { loadProductionDashboard } from "@/lib/server/productionDashboard";
import { loadProductionAll } from "@/lib/server/dashboards";
import { prisma } from "@/lib/db";
import { hasPerm } from "@/lib/server/auth";
import { getCatalogue, getCurrentStandings } from "@/lib/server/consumableLimits";
import { getMonthlyReport } from "@/lib/server/consumableMonthly";
import { getConsumablesDashboard, getConsumablesData, getConsumablesDecisions } from "@/lib/server/consumables";
import { getDowntimeDay } from "@/lib/server/downtime";
import { ledgerItemWhere, withLine } from "@/lib/server/line";
import { getLvTrace } from "@/lib/server/lvTrace";
import { getLvTracker, getLvTrackerWithCloseout } from "@/lib/server/lvTracker";
import { getMasterTracker, getTrackerSheet } from "@/lib/server/masterTracker";
import { getMaterialData } from "@/lib/server/material";
import { EMPTY_MATERIAL_FILTERS, NO_PLAN_MONTH, filterMaterialLines, materialPlanMonthOptions, resolvePlanMonth } from "@/lib/domain/material";
import { getMaterialDashboard } from "@/lib/server/fabAnalytics";
import { getCloseoutDashboard, getCloseoutData } from "@/lib/server/closeout";
import { getPhysicalStock } from "@/lib/server/physicalStock";
import { getOpenSheetNeeds } from "@/lib/server/materialCoverage";
import { needByStock } from "@/lib/domain/materialCoverage";
import { getPowderReport } from "@/lib/server/powderScrap";
import { getShiftRoster } from "@/lib/server/shifts";
import { getSoiLookup } from "@/lib/server/soi";
import { getTrace } from "@/lib/server/trace";
import { getWeeklyPlanTracker } from "@/lib/server/weeklyPlanTracker";
import {
  consumableLimitRows, consumablesDecisionRows, consumablesLogRows, consumablesMonthlyRows, consumablesSummaryRows, dailyLogRows, downtimeRows,
  lvTraceRows, lvTrackerRows, masterTrackerRows, materialDashboardRows, materialRows, closeoutDailyRows, closeoutLogRows, physicalRows, powderRows, registryRows, rosterRows,
  traceRows, type SheetRow,
} from "@/lib/server/sheets";
import { blockedTableIn } from "@/lib/domain/ai";
import { aiClosedTables, closedTableText } from "@/lib/server/aiClosedTables";
import { AI_FILE_LIMITS } from "@/lib/domain/aiFiles";
import { defaultReviewMonth, pastMonthOf } from "@/lib/domain/consumableMonthly";
import { consumablesPeriod } from "@/lib/domain/consumables";
import { readDecisionFilters } from "@/lib/domain/consumablesDecisions";
import { filterLogRows, logRowsOf } from "@/lib/domain/dailyLogView";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryToday } from "@/lib/domain/dates";
import { MATERIAL_LINE, type ProductLine } from "@/lib/domain/lines";
import { canSeePath, seesAnyTracker, trackerPartsSeen } from "@/lib/domain/tabs";
import { aiFileHref, aiPdfHref } from "@/lib/domain/links";
import { parseCloseoutScope } from "@/lib/domain/closeout";
import { resolvePeriod } from "@/lib/domain/closeoutStats";
import { filterOrderRows, orderRowOf } from "@/lib/domain/registryView";
import { parseRosterFilter, rosterDepts, rosterLineMatches, type RosterFilter } from "@/lib/domain/roster";
import { filterLvTracker, filterMasterTracker, trackerStagesOf, type TrackerFilters } from "@/lib/domain/trackerSummary";
import { WEEKLY_STAGES, filterWeeklyDays, weeklyMetricOf, weeklyPlanRows, weeklyStagesOf } from "@/lib/domain/weeklyPlanView";
import { runAiRows } from "../reader";
import { fileHomeProblem, fileTablesFor, readableFile, roomProblem, sheetGrid, storeMadeWorkbook, type FileTableSpec } from "../files";
import { FILE_TABLES_SCHEMA } from "./sql";
import { lookOfFile } from "../look";
import { reportFor } from "../reports";
import { LOOK_LIMITS, lookNote, readLook, type SheetLook } from "@/lib/domain/sheetLook";
import { MAX_TABLE_CELL, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, MAX_TABLE_TONES, tableSheetRows, writtenTableProblem, writtenTableSheet, type WrittenGroup, type WrittenTone } from "@/lib/domain/tableExport";
import { AI_CELL_TONES, AI_TABLE_LIMITS } from "@/lib/domain/aiTableBlock";
import type { SheetDress } from "@/lib/domain/sheetBands";
import { MAX_FILE_SHEETS, MAX_SPLIT_SHEETS, columnsOf, isTotalRow, layoutSheets } from "@/lib/domain/sheetLayout";
import { MARK_COLORS, MARK_OPERATORS, NUMBER_FORMATS, SHEET_THEMES, type SheetStyleInput } from "@/lib/domain/sheetStyle";
import { TRACKER_FILTER_SCHEMA, trackerFiltersFor } from "./planning";
import { MATERIAL_SCOPE_PROPERTIES, materialScopeRequest, type MaterialScopeInput } from "./materialDashboard";
import type { ObjectSchema } from "@/lib/domain/aiInput";
import type { WorkbookSheet } from "@/lib/excel/workbook";
import type { ReadResult, ReadTool, ToolCtx } from "./types";

// The assistant's spreadsheets. The screens no longer carry an Export button
// (the Floor's worklists aside): the person asks, and the assistant builds
// the same sheet the button did — from the screen's own loader and filters,
// through the same row builder (lib/server/sheets.ts), with the screen's own
// headers — or, for anything no screen lists, from one SELECT; or from a
// sheet the person attached in the chat, with the columns they pick; or,
// for the file of a report the assistant writes, from the answer's own
// tables (`table`), so the file and the answer hold the same figures. The workbook
// is kept as the person's file in their chat, to download — as it is, or as a PDF report.

/** The most rows one sheet carries — far more than any screen lists. */
export const MAX_SHEET_ROWS = 50_000;
const MAX_ROWS_TEXT = MAX_SHEET_ROWS.toLocaleString("en-US");
/** The most cells one file carries — a formatted workbook past it is over the file size limit. */
const MAX_SHEET_CELLS = 600_000;

const STAGE_VALUES = WEEKLY_STAGES.map((o) => o.value);

/** The inputs every sheet takes: its file name and how its rows are laid out. */
const COMMON = ["sheet", "tab", "columns", "splitBy", "totals", "nonBlank"] as const;
type Param = Exclude<keyof Input, (typeof COMMON)[number]>;

/** Each sheet: the screen it comes from (its tab), whether it is the admin's,
 *  what it is, and the inputs it takes — any other is refused, never ignored. */
const SHEETS = {
  plan_tracker: { tab: "tracker", params: ["line", "filters"], about: "the monthly Plan Tracker (TR or LV), one row per order — filters as on the screen; deptStage narrows the TR columns" },
  weekly_plan: { tab: "tracker", params: ["plan", "q", "hideDone", "stages"], about: "a weekly delivery plan (transformers): a row per delivery day, project and component — plan number, search, hideDone, stages; the core frame (CF) is never painted, so its Paint reads blank and it is finished by its SHB" },
  daily_log: { tab: "handover", params: ["line", "from", "to", "q", "dept", "item"], about: "the Daily log (the ledger the tracker adds up): a row per entry, with the shift its pieces were made on — from/to (default the last 3 days), search on BOM, dept, item" },
  orders_registry: { tab: "orders", admin: true, params: ["line", "q", "urgent", "source"], about: "the Orders Registry (admins): a row per order of a line — search, urgent, source" },
  trace: { tab: "tracker", params: ["line", "mo", "bom"], about: "one order's (mo) or one code's (bom) trace: every ledger row behind it" },
  closeout_log: { tab: "closeout", params: ["from", "to"], about: "the close-out log (kept by hand), both lines, with the office sheet's headers — from/to, or every day" },
  closeout_daily: { tab: "closeout", params: ["from", "to", "basis"], about: "the Close-out dashboard by day: closed (or logged) quantity per product series — a Cancelled row is a void line and counts on neither, so its logged figures run below a raw count of the log by the cancelled rows — from/to (default the last 30 days), basis" },
  material: { tab: "material", params: ["planMonth"], about: "the Material (nesting) sheet — the transformers' only; the LV panels consume as their BOM says and keep none — with the workbook's own columns — its 'Actual Nesting for Job' is the nesting PLANNED, not what was used; with its 'Batch' (one MO × part nested in runs on different material, used in turn), the transformer's 'Parent MO' (the order the line's part MO was made under) — and the Plan month each line's order is in — planMonth narrows it to one monthly plan (\"October 2026\") or \"none\" for the lines no plan carries, as the screen's Plan month filter" },
  material_dashboard: { tab: "analytics", params: ["materialName", "thicknessMm", "sheetSize", "part", "mo", "soi"], about: "the Material dashboard's detail table (transformers only): a row per MO × part × sheet spec of the current sheet (Now) with units, BOM / actual sheets, the difference, sheet weight, utilization, coverage and rate source — filters materialName, thicknessMm, sheetSize, part, mo, soi" },
  physical_stock: { tab: "physical", params: [], about: "Physical Material: the store's count against the system's stock, code by code, with the sheets the open orders still need and the system's stock after them" },
  consumables_log: { tab: "consumables", params: ["from", "to"], about: "the consumables hand-out log — from/to (default today)" },
  consumables_limits: { tab: "consumables", params: [], about: "the consumables catalogue, its limits and where each stands now" },
  consumables_summary: { tab: "consumables", params: ["from", "to"], about: "what went out over a period, item by item — from/to" },
  consumables_dashboard: { tab: "consumables", params: ["address", "from", "to"], about: "the Consumables dashboard's detail table: a row per item and department against its limit at the period's end — address, the dashboard's address query as on the screen (from, to, dept, item, link, status); from/to given on their own replace the address's" },
  consumables_monthly: { tab: "consumables", params: ["month"], about: "the consumables monthly review: a row per item and per limit, with the trend — month" },
  powder_scrap: { tab: "consumables", params: ["month"], about: "a month of powder scrap: the sections' totals, then each weighing — month" },
  shift_attendance: { tab: "shifts", params: ["day", "section"], about: "a day's attendance as saved: a row per worker — day, section" },
  machine_stops: { tab: "shifts", params: ["day", "section"], about: "a day's machine stops (an open one counted up to now) — day, section" },
  production: { tab: "shifts", params: ["line", "from", "to", "dept"], about: "the dashboard's Production department table — each department's recorded days of the working days, person-days, booked hours, overtime, earned standard hours, efficiency and output in its unit, with the total row the tiles show — line (TR / LV; left out, the whole plant), from/to (default the last 7 days), dept" },
  production_days: { tab: "shifts", params: ["line", "from", "to", "dept"], about: "every unit-day behind the dashboard's Production figures (work centre or department, day by day): hours booked, earned, people, overtime, attendance rows, Not set, day / night hours and what each shift's records earned — same inputs as production" },
  production_shifts: { tab: "shifts", params: ["line", "from", "to", "dept"], about: "the dashboard's Production day against night: each department's day and night shift side by side — person-days, booked hours, the standard hours the shift's own records earned and its efficiency, the output that carries no shift, with the total row — same inputs as production" },
  output_by_type: { tab: "shifts", params: ["from", "to"], about: "the dashboard's Production What did we make, item by item?: each line's pieces per stage in the period by item and type (transformers by component and KVA class, panels by plan and panel type) against the month's plan — from/to (default the last 7 days)" },
  attached: { tab: null, params: ["file"], about: "a sheet attached in this chat, whole (its first sheet), a CSV or a workbook: file is its number (file #N). Ask which of its columns they want before you make it (all, or which), then name them in columns" },
  table: { tab: null, params: ["headers", "rows", "groups", "tones"], about: "a table of the report YOU WRITE in this answer, as you write it — headers (its column heads) and rows (each row's cells as text, in the heads' order), its tab the table's heading. A table block's sheet takes its groups too (the bands over its heads) and its tones (the cells it colours): the file then reads as the answer and its printout draw the table — the same coloured bands over the same heads, every value centred, the same cells in red or green, in the Excel and in its PDF. The file OF a written report, summary or analysis (\"send me a PDF of yesterday's report\", \"this as an Excel\"): one table sheet per table of the answer, in the answer's order, the same figures cell for cell — never a screen's sheet in its place, which holds other data than the person reads" },
  query: { tab: null, params: ["sql", "files"], about: "anything else: the rows of ONE read-only SELECT (sql), as query_database reads them — with files, the sheets attached in this chat are its tables too (file_N), so a big attached sheet comes back whole with the app's columns added to its rows (a LEFT JOIN on its key), filtered, compared with the app's data or summed, up to the file's row limit; select the file's own columns by name, in its order, then the added ones" },
} as const satisfies Record<string, { tab: string | null; admin?: true; params: readonly Param[]; about: string }>;
type SheetKind = keyof typeof SHEETS;

/** One sheet as it is asked for: its kind and its own inputs, laid out. */
export interface Input extends MaterialScopeInput {
  sheet: SheetKind;
  /** Its name in the file (a tab) — the screen's own when left out. */
  tab?: string;
  line?: ProductLine;
  filters?: TrackerFilters;
  plan?: number;
  q?: string;
  hideDone?: boolean;
  stages?: string;
  from?: string;
  to?: string;
  dept?: string;
  item?: string;
  urgent?: "yes" | "no";
  source?: string;
  mo?: string;
  bom?: string;

  month?: string;
  planMonth?: string;
  day?: string;
  section?: string;
  basis?: "closed" | "logged";
  address?: string;
  sql?: string;
  files?: FileTableSpec[];
  file?: number;
  headers?: string[];
  rows?: (string | null)[][];
  groups?: WrittenGroup[];
  tones?: WrittenTone[];
  columns?: string[];
  splitBy?: string;
  totals?: string[];
  nonBlank?: string[];
}

/** The file as it is asked for: one sheet's inputs at the top (the usual
 *  call), or several sheets in `sheets` — one file, a sheet each — with the
 *  file's name and style. */
export interface FileInput extends Partial<Input> {
  sheets?: Input[];
  name?: string;
  style?: SheetStyleInput;
  like?: LikeInput;
}

/** The model the file is made like: an attached workbook, or a saved report's kept look. */
export interface LikeInput {
  file?: number;
  sheet?: string;
  headerRow?: number;
  report?: string;
  reportId?: number;
}

/** make_excel's and save_report's `like`. */
export const LIKE_SCHEMA: ObjectSchema = {
  type: "object", additionalProperties: false,
  description: "Make the file LIKE a model: the look of an Excel workbook (.xlsx) the person attached (file), or the look kept with a saved report or a saved format (report by name, or reportId) — its title lines, the header's colours and fonts, each column's width, number format, borders and alignment, banded rows, frozen panes, filter, page direction. The data is still this call's own sheets. Read the model's headings first (read_attached_file) and give the sheet the same columns, named the same, in the same order (a query's AS \"Heading\", or columns) — a column takes the model's column of its heading, else of its place. The model's title lines are kept as written unless style.title (and subtitle) says otherwise — give the title the new file should carry. Only when the person asks for a file like theirs (\"make it like this\", \"same format\", \"زي الملف ده\", \"بنفس الشكل\").",
  properties: {
    file: { type: "integer", minimum: 1, description: "The attached model workbook's number (file #N) — an .xlsx of at most 2 MB." },
    sheet: { type: "string", minLength: 1, maxLength: 100, description: "file: the model's sheet by name — its first when left out." },
    headerRow: { type: "integer", minimum: 1, maximum: LOOK_LIMITS.headerRow, description: "file: the row the model's headings are on — found by itself when left out." },
    report: { type: "string", minLength: 1, maxLength: 80, description: "A saved report or format by name (list_reports), whose kept look is used." },
    reportId: { type: "integer", minimum: 1, description: "The same, by id." },
  },
};

/** The look a `like` names — read off the attached model, or kept with a saved report — or why not. */
export async function lookFor(like: LikeInput, ctx: ToolCtx): Promise<SheetLook | { error: string }> {
  if (like.file !== undefined) {
    if (like.report !== undefined || like.reportId !== undefined) return { error: "like takes a file or a saved report, not both." };
    const f = await readableFile(ctx, like.file);
    if ("error" in f) return f;
    return lookOfFile(f, { sheet: like.sheet, headerRow: like.headerRow });
  }
  if (like.report === undefined && like.reportId === undefined) return { error: "like needs the model: an attached workbook (file) or a saved report (report or reportId)." };
  const r = await reportFor(ctx.user.id, { id: like.reportId, name: like.report });
  const look = r ? readLook(r.spec.style?.look) : null;
  if (!r) return { error: `No saved report or format ${like.reportId ? `#${like.reportId}` : `"${like.report}"`} the person may use — list_reports has the ones there are.` };
  return look ?? { error: `The saved report "${r.name}" keeps no look — save one with save_report's like (an attached model workbook).` };
}

/** A sheet made: its rows and the file's name, or why there is none. */
type Made = { rows: SheetRow[]; name: string; sheet: string; scope: string; /** A table block's bands and tones. */ dress?: SheetDress } | { error: string };

const str = (maxLength: number, description: string) => ({ type: "string" as const, minLength: 1, maxLength, description });
/** A column of the sheet, as it heads it — every input that names one. */
const COLUMN = str(100, "A column, as the sheet heads it.");
const COLUMNS = (description: string, maxItems = 20) => ({ type: "array" as const, items: COLUMN, minItems: 1, maxItems, description });

/** How the file looks, past the house style every file already has. */
export const STYLE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  description: "How the file looks, past the house style every file has — only what the person asks for; the same on every sheet of the file.",
  properties: {
    title: str(120, "A title over the table on each sheet (\"HR sheets nested — October 2026\")."),
    subtitle: str(200, "A line under the title; the sheet's scope when left out."),
    theme: { type: "string", enum: Object.keys(SHEET_THEMES), description: "The header's colour (green is the company's, the default)." },
    banded: { type: "boolean", description: "Banded rows (default true)." },
    formats: {
      type: "array", maxItems: 30, description: `A column's number format: ${Object.entries(NUMBER_FORMATS).map(([k, v]) => `${k} ${v}`).join(", ")} — percent for a share kept as a fraction (0.85), percentNumber for a figure already in per cent (85).`,
      items: { type: "object", additionalProperties: false, required: ["column", "format"], properties: { column: COLUMN, format: { type: "string", enum: Object.keys(NUMBER_FORMATS) } } },
    },
    highlight: {
      type: "array", maxItems: 20, description: "Colour the cells (or, with row, the whole row) where a column's value meets a rule — a live Excel rule: gt/gte/lt/lte/between (value, value2) on numbers, eq/ne/contains on text or a number, blank/notBlank. The first rule that matches wins.",
      items: {
        type: "object", additionalProperties: false, required: ["column", "when", "color"],
        properties: {
          column: COLUMN,
          when: { type: "string", enum: [...MARK_OPERATORS] },
          value: { type: "number", description: "The number the column is compared with (gt, gte, lt, lte, between, eq, ne)." },
          value2: { type: "number", description: "between: the other end." },
          text: { type: "string", minLength: 1, maxLength: 100, description: "The text the column is compared with (eq, ne, contains)." },
          color: { type: "string", enum: Object.keys(MARK_COLORS) },
          row: { type: "boolean", description: "Colour the whole row, not just the cell." },
        },
      },
    },
    colorScale: {
      type: "array", maxItems: 10, description: "A red–yellow–green scale over a column of numbers; better says which end is green.",
      items: { type: "object", additionalProperties: false, required: ["column", "better"], properties: { column: COLUMN, better: { type: "string", enum: ["higher", "lower"] } } },
    },
    dataBars: COLUMNS("Columns of numbers drawn as bars in their cells."),
    bold: COLUMNS("Columns written in bold."),
    freezeColumns: { type: "integer", minimum: 0, maximum: 3, description: "How many first columns stay in view while scrolling sideways." },
  },
} as const;
const DAY = { type: "string" as const, format: "date" as const };

/** One sheet's own inputs — the file's name and style apart. */
const SHEET_PROPERTIES = {
  sheet: { type: "string", enum: Object.keys(SHEETS), description: "Which sheet — one of the screens' own, a query, or an attached file." },
  tab: str(31, "The sheet's name in the file (its tab); the screen's own when left out."),
  line: { type: "string", enum: ["TR", "LV"], description: "The product line, for plan_tracker, daily_log, orders_registry and trace (a code's) — defaults to the chat's line; for production / production_days / production_shifts left out means the whole plant." },
  filters: TRACKER_FILTER_SCHEMA,
  plan: { type: "integer", minimum: 1, description: "weekly_plan: the plan number; defaults to this week's (the plan of the week today falls in)." },
  q: str(160, "A search: weekly_plan (project, SOI, description), daily_log (BOM, MO), orders_registry (MO, BOM, SOI, FG code, KVA, product). The plan tracker's search is filters.q."),
  hideDone: { type: "boolean", description: "weekly_plan: leave out what the measured stage has finished — the rows it finished, and in the rows left the components it finished." },
  stages: str(60, `weekly_plan: the stage columns, comma-separated from ${STAGE_VALUES.join(",")}; all of them by default.`),
  dept: str(40, "daily_log: one department, as the ledger names it (Cut, Welding, Painting, ShotBlast, Delivered, or an LV stage). production / production_days / production_shifts: one of the dashboard's departments (Fabrication, Welding, ShotBlast, Painting, Punching, Bending, PaintingLV) — it names its line."),
  item: str(40, "daily_log: one component (TN, TC, CF, CB, …)."),
  urgent: { type: "string", enum: ["yes", "no"], description: "orders_registry: urgent orders only, or none of them." },
  source: str(80, "orders_registry: the import the order came from, exactly as listed."),
  // material_dashboard's own scope, as get_material_dashboard takes it
  ...MATERIAL_SCOPE_PROPERTIES,
  mo: str(80, "trace: the order's MO; material_dashboard: one MO."),
  from: { ...DAY, description: "The first day (YYYY-MM-DD) of daily_log, closeout_log, closeout_daily, consumables_log, consumables_summary, production, production_days, production_shifts; a period given by its first day alone runs to today." },
  to: { ...DAY, description: "The last day (YYYY-MM-DD), the same sheets." },
  bom: str(80, "trace: the code (BOM), when no MO is given."),
  month: { type: "string", pattern: "^\\d{4}-\\d{2}$", description: "powder_scrap, consumables_monthly: the month (YYYY-MM); powder_scrap defaults to this one, consumables_monthly to the last finished one (as the dashboard's review opens)." },
  planMonth: str(40, "material: one monthly plan, as the Plan Tracker labels it (\"October 2026\"), or \"none\" for the lines no plan carries; every line by default."),
  day: { ...DAY, description: "shift_attendance, machine_stops: the day; defaults to today." },
  section: str(40, "shift_attendance, machine_stops: line:TR, line:LV or a roster section, as the Shifts screen's filter."),
  basis: { type: "string", enum: ["closed", "logged"], description: "closeout_daily: count by the day closed (default) or the day logged." },
  address: { type: "string", maxLength: 600, description: "consumables_dashboard: the dashboard's address query, exactly as on the screen — e.g. \"from=2026-10-01&to=2026-10-26&dept=WeldingTX&status=over\" (dept, item c<id> or t:<typed name>, link linked|unlinked, status over|near|within|none); empty for today with no filter." },
  sql: str(20000, "query: one SELECT statement — no semicolons, no writes."),
  files: { ...FILE_TABLES_SCHEMA, description: `query: ${FILE_TABLES_SCHEMA.description}` },
  file: { type: "integer", minimum: 1, description: "attached: the file's number in this chat (file #N)." },
  headers: { type: "array", minItems: 1, maxItems: MAX_TABLE_COLUMNS, items: { type: "string", maxLength: 100 }, description: "table: the table's column heads, as the answer writes them." },
  rows: {
    type: "array", minItems: 1, maxItems: MAX_TABLE_ROWS,
    items: { type: "array", maxItems: MAX_TABLE_COLUMNS, items: { type: ["string", "null"], maxLength: MAX_TABLE_CELL } },
    description: `table: the table's rows as the answer writes them — each a list of its cells as text, in the heads' order (a figure as its digits, an empty cell as "" or the answer's own dash). Up to ${MAX_TABLE_ROWS} rows; a longer list is a screen's sheet or a query.`,
  },
  groups: {
    type: "array", minItems: 1, maxItems: MAX_TABLE_COLUMNS,
    description: "table: the bands over the heads, as the answer's table block groups its columns — left to right over EVERY head: each band {span, label, short, color} with span the number of heads under it and label, short and color as the block's group has them (color: a product, an item code, a tone or a slot 1–8); a stretch of ungrouped heads (BOM, Required) is an entry with its span alone. The spans add up to the number of heads. Under a band a head reads as you give it (FAB); the sheet's column is then named \"Band · Head\" (\"CF · FAB\") for columns, totals and style.",
    items: {
      type: "object", additionalProperties: false, required: ["span"],
      properties: {
        span: { type: "integer", minimum: 1, maximum: MAX_TABLE_COLUMNS, description: "How many heads it covers." },
        label: str(60, "The band's name (\"Core Frame\"); left out for heads under no band."),
        short: str(12, "Its short name, written in bold before the label (\"CF\")."),
        color: str(40, "Its colour, as the block's group names it."),
      },
    },
  },
  tones: {
    type: "array", minItems: 1, maxItems: MAX_TABLE_TONES,
    description: "table: the cells the answer's table block tones — each {row, column, tone}: the row's and the head's place counted from 1 (the heads' row apart), tone as the block's cell has it; column left out tones the whole row. Not with splitBy or nonBlank, which move the rows.",
    items: {
      type: "object", additionalProperties: false, required: ["row", "tone"],
      properties: {
        row: { type: "integer", minimum: 1, maximum: MAX_TABLE_ROWS },
        column: { type: "integer", minimum: 1, maximum: MAX_TABLE_COLUMNS },
        tone: { type: "string", enum: [...AI_CELL_TONES] },
      },
    },
  },
  columns: COLUMNS("Any sheet: only these columns, in this order — every column when left out (the person asked for all of them).", 200),
  splitBy: { ...COLUMN, description: "Any sheet: a column whose every value gets its own sheet in the file (\"Thickness mm\" → 2 mm, 3 mm, …), in order." },
  totals: COLUMNS("Any sheet: the columns a Total row at the end of each sheet adds up.", 30),
  nonBlank: COLUMNS("Any sheet: keep only the rows with these columns filled.", 10),
} as const satisfies ObjectSchema["properties"];

/** A sheet of a file of several — the same inputs, its kind required. */
export const SHEET_ENTRY_SCHEMA: ObjectSchema = { type: "object", additionalProperties: false, required: ["sheet"], properties: SHEET_PROPERTIES };

export const makeSheetTool: ReadTool<FileInput> = {
  kind: "read",
  name: "make_excel",
  title: "Making the Excel file",
  makesFiles: true,
  description:
    "Make an Excel file (.xlsx) for the person to download — and the same sheet as a PDF report (the company header, the table, ready to print or send) — the screens have no Export button any more, so this is how anyone gets a sheet of the app's data. Call it whenever they ask for an Excel, a sheet, an export, a download, a file, a PDF or a printout of a list. Each `sheet` builds EXACTLY the sheet the screen's old Export button made — its loader, its filters, its columns and headers, so the file drops back into the office's workbooks — and takes only its own inputs: " +
    Object.entries(SHEETS).map(([k, v]) => `${k}: ${v.about}`).join("; ") +
    `. A file or PDF OF what you write (a report, a summary, an analysis, a saved written report) is \`table\` sheets — the answer's own tables; a screen's sheet is for the screen's list. Use \`query\` only when no screen sheet fits (any columns, joins, totals): one SELECT, double-quoted names, the same read-only rules as query_database, up to ${MAX_ROWS_TEXT} rows. Any file holds at most ${MAX_SHEET_CELLS.toLocaleString("en-US")} cells (rows × columns) — ask for the columns that matter on a long sheet. The result gives the file's download link and its PDF link: ALWAYS put both in your answer as Markdown links, e.g. [Download plan-tracker.xlsx](${aiFileHref(12)}) · [PDF](${aiPdfHref(12)}), and say in one line what it holds (rows, scope). Never paste the rows into the answer — the file carries them. ` +
    `Any sheet can also be laid out: nonBlank keeps only the rows whose given columns are filled (\"what was actually nested\" → nonBlank ["Actual sheets"]); splitBy puts each value of a column on its own sheet of the same file (a sheet per thickness, up to ${MAX_SPLIT_SHEETS}); totals closes each sheet with a Total row summing the given columns (the quantities and the difference — never a thickness, a rate, a share, or a per-MO figure repeated on each of its lines such as Units or Closed qty). Name the columns exactly as the sheet heads them; a wrong name comes back with the sheet's columns. One file with all of it — never a file per sheet. ` +
    "Every file comes in the house style already (coloured frozen header with filters, fitted columns, number formats, banded rows, a bold Total row, print set up). When the person asks for it to look a certain way — a title, another colour, cells or rows coloured by a rule (over a limit red, done green), a colour scale, data bars, a number format, bold or frozen columns — add style; never invent styling they did not ask for beyond a title that says what the file holds.",
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      ...SHEET_PROPERTIES,
      sheets: {
        type: "array", minItems: 1, maxItems: MAX_FILE_SHEETS, items: SHEET_ENTRY_SCHEMA,
        description: `Several sheets in ONE file (a report pack: the plan, the daily log and the stops each on a sheet) — each with its own sheet, inputs and layout, and a tab naming it; then nothing of a sheet's at the top, only name and style. Up to ${MAX_FILE_SHEETS}.`,
      },
      name: str(100, "The file's name, without .xlsx — short and saying what it holds (\"late-orders-october\"). Defaults to the screen's own."),
      style: STYLE_SCHEMA,
      like: LIKE_SCHEMA,
    },
  },
  parse(raw) {
    const i = raw as unknown as FileInput;
    if (i.sheets) {
      const own = Object.keys(i).filter((k) => k !== "sheets" && k !== "name" && k !== "style" && k !== "like");
      if (own.length > 0) return `With sheets, each sheet's inputs go in its own entry — not ${own.join(", ")} at the top (only name and style go there).`;
      for (const [n, entry] of i.sheets.entries()) {
        const problem = sheetProblem(entry);
        if (problem) return `Sheet ${n + 1} (${entry.sheet}): ${problem}`;
      }
      return i;
    }
    if (!i.sheet) return "Say which sheet to make (sheet), or give several in sheets.";
    const { name: _name, style: _style, like: _like, ...one } = i;
    const problem = sheetProblem(one as Input);
    return problem ?? i;
  },
  status: (i) => `Making the Excel file — ${i.sheets ? i.sheets.map((s) => s.sheet.replace(/_/g, " ")).join(", ") : i.sheet!.replace(/_/g, " ")}`,
  run: makeWorkbook,
};

/** What is wrong with one sheet's inputs past its schema, or null. */
export function sheetProblem(i: Input): string | null {
  if (!(i.sheet in SHEETS)) return `There is no sheet "${i.sheet}" — the sheets are ${Object.keys(SHEETS).join(", ")}.`;
  const takes: readonly string[] = SHEETS[i.sheet].params;
  const foreign = Object.keys(i).filter((k) => !(COMMON as readonly string[]).includes(k) && !takes.includes(k));
  if (foreign.length > 0) return `${i.sheet} does not take ${foreign.join(", ")} — it takes ${takes.length ? takes.join(", ") : "nothing of its own"} (and ${COMMON.slice(1).join(", ")}; the file's name and style go at the top).`;
  if (i.sheet === "query" && !i.sql) return "A query sheet needs its SELECT (sql).";
  if (i.sheet === "table") {
    const problem = writtenTableProblem(i.headers, i.rows, i.groups, i.tones);
    if (problem) return problem;
    if (i.groups && i.groups.filter((g) => g.label?.trim()).length > AI_TABLE_LIMITS.groups) return `At most ${AI_TABLE_LIMITS.groups} bands over a table.`;
    if (i.tones && (i.splitBy || i.nonBlank)) return "tones go with the table as written — not with splitBy or nonBlank, which move its rows.";
  }
  if (i.sheet === "attached" && !i.file) return "An attached sheet needs the file's number (file).";
  if (i.sheet === "trace" && !i.mo && !i.bom) return "A trace needs the order's MO or the code (bom).";
  if (i.from && i.to && i.from > i.to) return "from must not be after to.";
  if (i.to && !i.from && (i.sheet === "closeout_log" || i.sheet === "closeout_daily")) return "Give the first day (from) too — a period with no start is every day.";
  if (i.stages?.split(",").some((s) => !(STAGE_VALUES as readonly string[]).includes(s.trim()))) return `Stages are ${STAGE_VALUES.join(", ")}.`;
  return null;
}

/** The inputs a sheet kind takes (its dated ones among them) — [] for an unknown kind. */
export function sheetTakes(kind: string): readonly string[] {
  return kind in SHEETS ? SHEETS[kind as SheetKind].params : [];
}

const SCREEN_CLOSED = "That screen is not opened for this person, so its sheet cannot be made for them.";

/** A Plan Tracker sheet of a line whose tracker is switched off for the person. */
const trackerLineClosed = (ctx: ToolCtx, line: ProductLine) => (canSeePath(ctx.hidden, "/tracker", line) ? null : { error: SCREEN_CLOSED });

/** The screen a sheet kind comes from (its tab, lib/domain/tabs.ts) and
 *  whether it is the admin's alone — null for an unknown kind. */
export function sheetScreen(kind: string): { tab: string | null; admin: boolean } | null {
  if (!(kind in SHEETS)) return null;
  const spec: { tab: string | null; admin?: true } = SHEETS[kind as SheetKind];
  return { tab: spec.tab, admin: spec.admin === true };
}

/** Why this person may not have a sheet, or null. */
function sheetClosed(kind: SheetKind, ctx: ToolCtx): string | null {
  const spec = sheetScreen(kind)!;
  // the Plan Tracker is a screen per line: its sheets ask about their own line as they are made (trackerLineClosed)
  if (spec.tab && (spec.tab === "tracker" ? !seesAnyTracker(ctx.hidden) : ctx.hidden.has(spec.tab))) return SCREEN_CLOSED;
  if (spec.admin && !ctx.user.isAdmin) return "That sheet is the admin's alone.";
  return null;
}

/** What the answer says of one sheet of the file. */
interface SheetSummary {
  scope: string;
  rows: number;
  columns: string[];
  /** The tabs it became (one, or one per split value), each with its Total row's sums. */
  tabs: { name: string; rows: number; totals?: Record<string, number> }[];
  left?: string;
  ownTotal?: string;
  notSummed?: string;
}

/** One sheet of the file, laid out: the workbook's sheets it becomes and
 *  what the answer says of it — or nothing (empty) or why not. */
type Laid = { sheets: WorkbookSheet[]; summary: SheetSummary; name: string; preview: readonly SheetRow[] };
type Empty = { tab: string; scope: string; left?: string; note: string };

const sumsOf = (t: SheetRow): Record<string, number> => Object.fromEntries(Object.entries(t).flatMap(([k, v]) => (typeof v === "number" ? [[k, v]] : [])));

function layOut(i: Input, made: Exclude<Made, { error: string }>, style: SheetStyleInput | undefined): Laid | { empty: Empty } | { error: string } {
  const tab = i.tab?.trim() || made.sheet;
  if (made.rows.length === 0) return { empty: { tab, scope: made.scope, note: "Nothing matches, so no file was made — say so, and offer a wider scope." } };
  if (made.rows.length > MAX_SHEET_ROWS) return { error: `That is ${made.rows.length.toLocaleString("en-US")} rows — at most ${MAX_ROWS_TEXT} in one file. Narrow it (a shorter period, a filter) or make it in parts.` };
  // only some columns keep the sheet's own Total row; a split, a filter or totals of their own do not
  const reshaped = Boolean(i.splitBy || i.totals || i.nonBlank);
  const laidOut = reshaped || Boolean(i.columns?.length);
  // a sheet's own closing Total row (the Production sheet's, a query's) is neither split nor added in again
  const ownTotal = isTotalRow(made.rows.at(-1));
  const data = ownTotal && reshaped ? made.rows.slice(0, -1) : made.rows;
  const laid = laidOut ? layoutSheets(data, tab, i) : { sheets: [{ name: tab, rows: made.rows }], columns: columnsOf(made.rows), dropped: 0, notNumbers: 0 };
  if ("error" in laid) return laid;
  const rows = laidOut ? laid.sheets.reduce((n, s) => n + s.rows.length, 0) : data.length;
  const left = laid.dropped ? `${laid.dropped} rows with a blank in ${i.nonBlank!.join(", ")} are not in the file` : undefined;
  if (rows === 0) return { empty: { tab, scope: made.scope, left, note: "Nothing is left once the blank rows are out, so no file was made — say so." } };
  // a title's subtitle is the sheet's scope unless one is given
  // (a model's own second line is not written over)
  const own = style?.title && !style.subtitle && !style.look ? { ...style, subtitle: made.scope } : style;
  return {
    // a table block's bands and tones go on every sheet it becomes: a band lies over the columns of it the sheet keeps
    sheets: laid.sheets.map((s) => ({ ...made.dress, name: s.name, rows: s.total ? [...s.rows, s.total] : s.rows, ...(own ? { style: own } : {}) })),
    name: made.name,
    preview: laid.sheets[0].rows.slice(0, 3),
    summary: {
      scope: made.scope, rows, columns: laid.columns,
      tabs: laid.sheets.map((s) => ({ name: s.name, rows: s.rows.length, ...(s.total ? { totals: sumsOf(s.total) } : {}) })),
      left,
      ownTotal: reshaped && ownTotal ? "The sheet's own Total row is left out of the laid-out file" : undefined,
      notSummed: laid.notNumbers ? `${laid.notNumbers} cells in the totals columns are text, not numbers — not in the totals; say so` : undefined,
    },
  };
}

/** Sheets read at once — a report pack's loaders are read-only, and a few
 *  at a time keep the database's connections for everyone else. */
const READ_AT_ONCE = 4;

/** The file made and kept: one sheet, or each of `sheets` on its own tab —
 *  and what goes back to the model (make_excel's result; run_report's too). */
/** The sheets of a file read and laid out — with the style they are made in
 *  (a model's look read in) — or why not. Nothing is stored. The screens
 *  the sheets read are checked by the caller (closedSheet). */
async function laySheets(i: FileInput, asked: readonly Input[], ctx: ToolCtx): Promise<{ laid: Laid[]; empty: Empty[]; style: SheetStyleInput | undefined } | { error: string }> {
  // made like a model: its look goes with the style — read off the file now, or as a saved report keeps it
  let style = i.style;
  if (i.like) {
    const look = await lookFor(i.like, ctx);
    if ("error" in look) return { error: look.error };
    style = { ...style, look };
  } else if (style?.look) {
    const look = readLook(style.look);
    const { look: _kept, ...rest } = style;
    style = look ? { ...rest, look } : rest;
  }
  const at = (a: Input) => (asked.length > 1 ? `${a.tab ?? a.sheet}: ` : "");
  const laid: Laid[] = [];
  const empty: Empty[] = [];
  for (let k = 0; k < asked.length; k += READ_AT_ONCE) {
    const batch = asked.slice(k, k + READ_AT_ONCE);
    const made = await Promise.all(batch.map((a) => rowsOf(a, ctx)));
    for (const [n, a] of batch.entries()) {
      const m = made[n];
      if ("error" in m) return { error: at(a) + m.error };
      const l = layOut(a, m, style);
      if ("error" in l) return { error: at(a) + l.error };
      if ("empty" in l) empty.push(l.empty);
      else laid.push(l);
    }
  }
  // past this a file is over its size limit anyway — refused before it is written, not after
  const cells = laid.reduce((n, l) => n + l.summary.rows * l.summary.columns.length, 0);
  if (cells > MAX_SHEET_CELLS) return { error: `That is ${cells.toLocaleString("en-US")} cells — at most ${MAX_SHEET_CELLS.toLocaleString("en-US")} in one file. Narrow it (a shorter period, fewer columns, a filter) or make it in parts.` };
  return { laid, empty, style };
}

/** The first screen a file's sheets read that is closed to the person — what to say — or null. */
function closedSheet(asked: readonly Input[], ctx: ToolCtx): string | null {
  for (const a of asked) {
    const closed = sheetClosed(a.sheet, ctx);
    if (closed) return closed;
  }
  return null;
}

/** A file made as make_excel makes it, its bytes alone — to be looked at,
 *  never kept (the Reports pane draws a saved report's file with it). An
 *  empty file says why; a sheet the person may not open is refused. */
export async function workbookBytes(i: FileInput, ctx: ToolCtx): Promise<{ data: Uint8Array<ArrayBuffer> } | { empty: string } | { error: string }> {
  const asked: Input[] = i.sheets ?? [i as Input];
  const closed = closedSheet(asked, ctx);
  if (closed) return { error: closed };
  const made = await laySheets(i, asked, ctx);
  if ("error" in made) return made;
  if (made.laid.length === 0) return { empty: made.empty.map((e) => `${e.tab}: ${e.scope} — nothing to show`).join("; ") || "Nothing to show." };
  const written = await streamedWorkbookBytes(made.laid.flatMap((l) => l.sheets), made.style);
  return written.ok ? { data: written.data } : { error: written.error };
}

export async function makeWorkbook(i: FileInput, ctx: ToolCtx): Promise<ReadResult> {
  // nowhere to keep a file: refused before anything is read
  const nowhere = fileHomeProblem(ctx);
  if (nowhere) return { ok: false, text: nowhere };
  const asked: Input[] = i.sheets ?? [i as Input];
  const closed = closedSheet(asked, ctx);
  if (closed) return { ok: false, text: closed };
  // the room first: a sheet is not read to be refused
  const full = await roomProblem(ctx.user.id, 0, ctx.now);
  if (full) return { ok: false, text: full };
  const several = asked.length > 1;
  const made = await laySheets(i, asked, ctx);
  if ("error" in made) return { ok: false, text: made.error };
  const { laid, empty, style } = made;
  if (laid.length === 0) {
    const first = empty[0];
    return { ok: true, text: JSON.stringify(several ? { rows: 0, sheets: empty, note: "No sheet has a row, so no file was made — say so, and offer a wider scope." } : { rows: 0, scope: first.scope, left: first.left, note: first.note }) };
  }
  const sheets = laid.flatMap((l) => l.sheets);
  const stored = await storeMadeWorkbook(ctx, i.name ?? (several ? "report" : laid[0].name), sheets, style);
  if (!stored.ok) return { ok: false, text: stored.error };
  const download = aiFileHref(stored.file.id);
  const pdf = aiPdfHref(stored.file.id);
  const rows = laid.reduce((n, l) => n + l.summary.rows, 0);
  // the tabs as the file names them (sheetNamesOf), in order
  let named = 0;
  const summaries = laid.map((l) => ({ ...l.summary, tabs: l.summary.tabs.map((t) => ({ ...t, name: stored.sheets[named++] })) }));
  const madeLike = style?.look ? { like: `Made in ${lookNote(style.look)}.${style.look.titles.length > 0 ? ` Its title lines read: ${titleTexts(style)} — say so if they are the model's own and may not fit this file.` : ""}` } : {};
  const links = { ...madeLike, download, pdf, note: `Put both links in your answer: [Download ${stored.file.name}](${download}) · [PDF](${pdf}). The PDF is the same sheet as a report under the company header — there is no print page. The file is kept for the person for ${AI_FILE_LIMITS.keepDays} days.` };
  const text = several
    ? { file: stored.file.name, rows, sheets: summaries, emptySheets: empty.length ? empty.map((e) => `${e.tab}: ${e.note}`) : undefined, ...links }
    : { file: stored.file.name, ...summaries[0], preview: laid[0].preview, ...links };
  return {
    ok: true,
    text: JSON.stringify(text),
    links: [{ label: `Download ${stored.file.name}`, href: download }, { label: "PDF", href: pdf }],
    fileId: stored.file.id,
  };
}

/** The title lines a file made like a model carries: the model's, the asked-for title and subtitle in place of its first two. */
function titleTexts(style: SheetStyleInput): string {
  return style.look!.titles.map((t, n) => `"${(n === 0 ? style.title : n === 1 ? style.subtitle : undefined) ?? t.text}"`).join(", ");
}

function viewerOf(ctx: ToolCtx) {
  return { id: ctx.user.id, isAdmin: ctx.user.isAdmin, canRecord: hasPerm(ctx.user, "consumables.edit") };
}

/** The month asked for — `fallback` (this one) by default, never one still to come. */
function monthOf(i: Input, ctx: ToolCtx, fallback = ctx.todayISO.slice(0, 7)): string | { error: string } {
  if (i.month === undefined) return fallback;
  return pastMonthOf(i.month, ctx.todayISO) ?? { error: `${i.month} is not a month already begun.` };
}

/** The Shifts screen's day and section — today and every section by default. */
function shiftScope(i: Input, today: string): { day: string; filter: RosterFilter } | { error: string } {
  const day = i.day ?? today;
  if (day > today) return { error: "That day has not come yet." };
  const filter = parseRosterFilter(i.section);
  return i.section && !filter ? { error: `${i.section} is not a section of the Shifts screen.` } : { day, filter };
}

const stamp = (from: string, to: string) => (from === to ? from : `${from}_to_${to}`);

async function rowsOf(i: Input, ctx: ToolCtx): Promise<Made> {
  const line: ProductLine = i.line ?? ctx.line ?? "TR";
  const today = ctx.todayISO;
  if (i.from && i.from > today) return { error: "That period has not started." };
  switch (i.sheet) {
    case "plan_tracker": {
      const closed = trackerLineClosed(ctx, line);
      if (closed) return closed;
      const f = trackerFiltersFor(line, i.filters ?? {});
      if (typeof f === "string") return { error: f };
      // the Close-out column, as the screen shows it — for whoever sees it
      const closeout = trackerPartsSeen(ctx.hidden, line).closeout;
      if (line === "LV") {
        const rows = filterLvTracker(await withLine("LV", () => (closeout ? getLvTrackerWithCloseout() : getLvTracker())), f);
        return { rows: lvTrackerRows(rows), name: "lv-plan-tracker", sheet: "Plan Tracker", scope: `LV Plan Tracker, ${rows.length} orders` };
      }
      const stages = trackerStagesOf(f.deptStage);
      const rows = filterMasterTracker(await withLine("TR", () => (closeout ? getTrackerSheet() : getMasterTracker())), f);
      return { rows: masterTrackerRows(rows, stages), name: `plan-tracker${stages.length ? `-${stages.join("-").toLowerCase()}` : ""}`, sheet: "Plan Tracker", scope: `Transformer Plan Tracker, ${rows.length} orders` };
    }
    case "weekly_plan": {
      // the weekly plan is the transformers'
      const closed = trackerLineClosed(ctx, "TR");
      if (closed) return closed;
      const data = await withLine("TR", () => getWeeklyPlanTracker(i.plan ?? null, { closeout: trackerPartsSeen(ctx.hidden, "TR").closeout }));
      if (data.planNo === null) return { error: "There is no weekly plan yet." };
      if (i.plan && data.planNo !== i.plan) return { error: `There is no weekly plan ${i.plan}. The plans: ${data.planNos.join(", ")}.` };
      const stages = weeklyStagesOf((i.stages ?? "").replace(/\s+/g, ""));
      const metric = weeklyMetricOf(stages, !!i.stages);
      const days = filterWeeklyDays(data.days, { q: i.q, hideDone: i.hideDone }, metric);
      return { rows: weeklyPlanRows(days, stages, metric), name: `weekly-plan-${data.planNo}`, sheet: `Plan ${data.planNo}`, scope: `Weekly plan ${data.planNo}` };
    }
    case "daily_log": {
      const to = i.to ?? today;
      const from = i.from ?? addDaysISO(to, -2);
      const [entries, soi] = await Promise.all([
        prisma.handoverEntry.findMany({
          where: { ...ledgerItemWhere(line), date: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) } },
          orderBy: [{ date: "desc" }, { id: "desc" }],
          take: MAX_SHEET_ROWS + 1,
        }),
        getSoiLookup(),
      ]);
      // the whole period or nothing: the filters below need every entry of it,
      // so a period past the limit is refused, not cut
      if (entries.length > MAX_SHEET_ROWS) return { error: `The Daily log holds more than ${MAX_ROWS_TEXT} entries from ${from} to ${to} — take a shorter period.` };
      const rows = filterLogRows(logRowsOf(entries), { q: i.q, dept: i.dept, item: i.item, from, to });
      return { rows: dailyLogRows(rows, soi), name: `daily-log-${line === "LV" ? "lv-" : ""}${stamp(from, to)}`, sheet: "Daily log", scope: `${line === "LV" ? "LV" : "Transformer"} Daily log ${from} – ${to}` };
    }
    case "orders_registry": {
      const orders = await prisma.masterOrder.findMany({ where: { line }, orderBy: [{ createdAt: "desc" }, { mo: "asc" }] });
      const rows = filterOrderRows(orders.map(orderRowOf), { q: i.q, urgent: i.urgent, source: i.source });
      return { rows: registryRows(rows, line), name: `orders-${line.toLowerCase()}`, sheet: "Orders", scope: `${line} Orders Registry, ${rows.length} orders` };
    }
    case "trace": {
      // an order traces on its own line, whatever the chat is on
      const own = i.mo ? (await prisma.masterOrder.findUnique({ where: { mo: i.mo }, select: { line: true } }))?.line : null;
      const at: ProductLine = own === "LV" || own === "TR" ? own : line;
      const closed = trackerLineClosed(ctx, at);
      if (closed) return closed;
      const key = (i.mo ?? i.bom)!;
      const scope = { mo: i.mo, bom: i.mo ? undefined : i.bom };
      if (at === "LV") {
        const t = await withLine("LV", () => getLvTrace(scope));
        if (!t.exists) return { error: `No LV panel order or log row carries ${key}.` };
        return { rows: lvTraceRows(t), name: `trace-${key}`, sheet: "Trace", scope: `Trace of ${t.key}` };
      }
      const t = await withLine("TR", () => getTrace(scope, { closeout: false }));
      if (!t.exists) return { error: `No order or log row carries ${key}.` };
      return { rows: traceRows(t), name: `trace-${key}`, sheet: "Trace", scope: `Trace of ${t.key}` };
    }
    case "closeout_log": {
      // from a day on its own runs to today, as the other sheets read it
      const raw = i.from ? `${i.from}..${i.to ?? today}` : "all";
      const { entries } = await getCloseoutData(parseCloseoutScope(raw, today));
      return { rows: closeoutLogRows(entries), name: `closeout-${raw.replace("..", "_to_")}`, sheet: "Sheet1", scope: raw === "all" ? "Close-out log, every day" : `Close-out log ${raw.replace("..", " – ")}` };
    }
    case "closeout_daily": {
      const period = resolvePeriod(i.from ? { range: "custom", from: i.from, to: i.to ?? today } : {}, factoryToday(ctx.now));
      const basis = i.basis ?? "closed";
      // no comparison: the sheet carries the period's own days
      const d = await getCloseoutDashboard(period, basis, null, "none");
      return { rows: closeoutDailyRows(d), name: `closeout-by-day-${period.fromISO ?? "all"}-${period.toISO}`, sheet: "By day", scope: `Close-out by ${basis} day, ${period.fromISO ?? "the start"} – ${period.toISO}` };
    }
    case "material": {
      // the transformers' sheet: the LV panels keep none
      const all = (await getMaterialData("")).lines;
      // the month as the lines carry it, whatever case it was asked in
      const months = materialPlanMonthOptions(all);
      const planMonth = resolvePlanMonth(i.planMonth ?? "", months);
      if (planMonth === null) return { error: `No line of the Material sheet is in the plan month "${i.planMonth}". The plan months on it: ${months.join(", ") || "none"}.` };
      const lines = filterMaterialLines(all, { ...EMPTY_MATERIAL_FILTERS, planMonth });
      const monthName = planMonth === NO_PLAN_MONTH ? "not in a plan" : planMonth;
      const monthSlug = monthName ? `-${monthName.toLowerCase().replace(/\s+/g, "-")}` : "";
      return { rows: materialRows(lines), name: `material-sheet${monthSlug}`, sheet: "Material", scope: `Material sheet${monthName ? `, plan month ${monthName} (${lines.length} of ${all.length} lines)` : ""}` };
    }
    case "material_dashboard": {
      const d = await getMaterialDashboard(materialScopeRequest(i), MATERIAL_LINE, { maxRows: MAX_SHEET_ROWS + 1 });
      return {
        rows: materialDashboardRows(d.rows),
        name: `material-dashboard-tr-${today}`,
        sheet: "Nesting",
        scope: `Material dashboard, the current sheet (Now), ${d.rowsTotal} lines`,
      };
    }
    case "physical_stock": {
      // the open orders' need comes off the nesting — only for whoever may see the Material screen
      const [{ items }, needs] = await Promise.all([getPhysicalStock(), ctx.hidden.has("material") ? null : getOpenSheetNeeds()]);
      return { rows: physicalRows(items, needs ? needByStock(needs, items) : null), name: `physical-material-${today}`, sheet: "Physical", scope: needs ? "Physical Material, with the open orders' need" : "Physical Material" };
    }
    case "consumables_log": {
      const p = consumablesPeriod({ from: i.from, to: i.to }, today);
      const data = await getConsumablesData(p.from, p.to);
      return { rows: consumablesLogRows(data.entries), name: `consumables-${p.stamp}`, sheet: "Consumables", scope: `Consumables log ${p.label}` };
    }
    case "consumables_limits": {
      const [items, standings] = await Promise.all([getCatalogue(), getCurrentStandings(today)]);
      return { rows: consumableLimitRows(items, standings), name: `consumables-limits-${today}`, sheet: "Limits", scope: "Consumables catalogue and limits, as they stand now" };
    }
    case "consumables_summary": {
      const p = consumablesPeriod({ from: i.from, to: i.to }, today);
      return { rows: consumablesSummaryRows(await getConsumablesDashboard(p.from, p.to)), name: `consumables-summary-${p.stamp}`, sheet: "Items", scope: `Consumables by item ${p.label}` };
    }
    case "consumables_dashboard": {
      // the screen's own address, read by the screen's own rules — a period given on its own over it
      const sp = { ...Object.fromEntries(new URLSearchParams(i.address ?? "")), ...(i.from ? { from: i.from } : {}), ...(i.to ? { to: i.to } : {}) };
      const p = consumablesPeriod({ from: sp.from, to: sp.to }, today);
      const d = await getConsumablesDecisions(p.from, p.to, today, readDecisionFilters(sp));
      return { rows: consumablesDecisionRows(d.rows), name: `consumables-dashboard-${p.stamp}`, sheet: "By item and department", scope: `Consumables by item and department ${p.label}` };
    }
    case "consumables_monthly": {
      // the month the dashboard's review opens on: the last finished one
      const month = monthOf(i, ctx, defaultReviewMonth(ctx.todayISO, ctx.todayISO));
      if (typeof month !== "string") return month;
      return { rows: consumablesMonthlyRows(await getMonthlyReport(month, ctx.todayISO)), name: `consumables-monthly-${month}`, sheet: month, scope: `Consumables monthly review ${month}` };
    }
    case "powder_scrap": {
      const month = monthOf(i, ctx);
      if (typeof month !== "string") return month;
      return { rows: powderRows(await getPowderReport(month, viewerOf(ctx)), month), name: `powder-scrap-${month}`, sheet: month, scope: `Powder scrap ${month}` };
    }
    case "shift_attendance": {
      const at = shiftScope(i, today);
      if ("error" in at) return at;
      const data = await getShiftRoster(at.day);
      return { rows: rosterRows({ ...data, lines: data.lines.filter((l) => rosterLineMatches(l, at.filter)) }), name: `attendance-${at.day}`, sheet: "Attendance", scope: `Attendance ${at.day}` };
    }
    case "machine_stops": {
      const at = shiftScope(i, today);
      if ("error" in at) return at;
      const depts: readonly string[] = rosterDepts(at.filter);
      const data = await getDowntimeDay(at.day);
      return { rows: downtimeRows({ ...data, rows: data.rows.filter((r) => depts.includes(r.dept)) }, ctx.now), name: `machine-stops-${at.day}`, sheet: "Stops", scope: `Machine stops ${at.day}` };
    }
    case "production":
    case "production_shifts":
    case "production_days": {
      // the page's own reading of the request and its one loader, so the file holds the page's numbers
      const req = productionRequest({ from: i.from, to: i.to, scope: i.line ?? "all", dept: i.dept }, today);
      const d = await loadProductionDashboard(req, ctx.now);
      if (d.failed.length > 0) return { error: "The shift log's figures could not load — try again shortly." };
      const what = `${d.view.scopeName}, ${req.fromISO} – ${req.toISO}`;
      if (i.sheet === "production_shifts") return { rows: productionShiftRows(d.view), name: `production-shifts-${req.fromISO}_${req.toISO}`, sheet: "Day and night", scope: `Production by shift: ${what}` };
      return i.sheet === "production"
        ? { rows: productionSheetRows(d.view), name: `production-${req.fromISO}_${req.toISO}`, sheet: "Departments", scope: `Production by department: ${what}` }
        : { rows: productionDayRows(d.view), name: `production-days-${req.fromISO}_${req.toISO}`, sheet: "Unit-days", scope: `Production day by day: ${what}` };
    }
    case "output_by_type": {
      // the dashboard's own period rule and loaders: every department, both lines
      const req = floorRequest({ from: i.from, to: i.to }, today);
      const { tr, lv } = await loadProductionAll(req, "all", ctx.now);
      return { rows: outputByTypeRows(tr.byType, lv.byType), name: `output-by-type-${tr.fromISO}_${tr.toISO}`, sheet: "By item", scope: `Output by item and type, ${tr.fromISO} – ${tr.toISO}` };
    }
    case "attached": {
      const f = await readableFile(ctx, i.file!);
      if ("error" in f) return f;
      const grid = sheetGrid(f);
      if ("error" in grid) return grid;
      if (grid.length - 1 > MAX_SHEET_ROWS) return { error: `The file holds ${(grid.length - 1).toLocaleString("en-US")} rows — at most ${MAX_ROWS_TEXT} in one file.` };
      const t = tableSheetRows(grid);
      if ("error" in t) return t;
      return { rows: t.rows, name: f.name, sheet: "Table", scope: `"${f.name}", ${t.rows.length} rows as sent` };
    }
    case "table": {
      const t = writtenTableSheet(i.headers!, i.rows!, i.groups, i.tones);
      if ("error" in t) return t;
      const { rows, bands, heads, marks, centered } = t;
      return { rows, name: "report", sheet: "Table", scope: `${rows.length} rows, as the answer writes them`, dress: { bands, heads, marks, centered } };
    }
    case "query": {
      const closed = blockedTableIn(i.sql!, aiClosedTables(ctx.user, ctx.hidden));
      if (closed) return { error: closedTableText(closed) };
      const tables = await fileTablesFor(ctx, i.files);
      if ("error" in tables) return tables;
      const r = await runAiRows(i.sql!, MAX_SHEET_ROWS, tables);
      if (!r.ok) return { error: r.error };
      if (r.truncated) return { error: `The query returns more than ${MAX_ROWS_TEXT} rows — narrow it.` };
      const over = tables.length > 0 ? ` over ${tables.map((t) => `file #${t.name.slice(5)} (${t.rows.length.toLocaleString("en-US")} rows)`).join(", ")}` : "";
      return { rows: r.rows.map(cellsOf), name: "query", sheet: "Sheet1", scope: `${r.rows.length} rows of a query${over}` };
    }
  }
}

/** A row as the reader hands it (already JSON-safe) as sheet cells: a number
 *  stays a number, a yes/no reads so, anything else is text. */
function cellsOf(row: Record<string, unknown>): SheetRow {
  const cell = (v: unknown): string | number => {
    if (typeof v === "number" || typeof v === "string") return v;
    if (typeof v === "boolean") return v ? "yes" : "no";
    return v === null ? "" : JSON.stringify(v);
  };
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, cell(v)]));
}
