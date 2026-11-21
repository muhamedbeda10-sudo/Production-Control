// The PLAN IMPORT read by the AI (on the Orders Registry): an Excel file is handed to Claude
// with a digest of its sheets and what the app's own parsers find in each; it
// answers which plan the file is (the transformers' monthly plan, the LV
// panels', the meter boxes', or the transformers' weekly delivery schedule),
// the sheet, and the month — or the weekly plan's number and real start day —
// and asks the person whatever it cannot tell. The person answers in plain
// words; the conversation goes back to it until nothing is open. Nothing here
// writes: the import itself runs the app's own importers, first as a dry run
// the person checks, then for real on a click (lib/server/planImport.ts).
// Pure — the arithmetic and the checks are tested without a model.

import { LINE_LABEL, type ProductLine } from "./lines";
import { LV_FAMILY_LABEL, type LvFamily } from "./lv";
import { linePermKey } from "./permissions";
import { monthLabelFromInput } from "./dates";

export const PLAN_IMPORT_MODEL = "claude-opus-5-5";

/** The largest file read — the assistant's file limit. */
export const PLAN_IMPORT_MAX_BYTES = 4 * 1024 * 1024;
/** How many turns a conversation keeps (the first read included). */
export const PLAN_IMPORT_MAX_TURNS = 16;
/** One answer at most. */
export const PLAN_IMPORT_MAX_ANSWER = 1500;

export const PLAN_KINDS = ["monthly_tr", "monthly_lv_panels", "monthly_lv_mb", "weekly_tr"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export const isPlanKind = (x: unknown): x is PlanKind => typeof x === "string" && (PLAN_KINDS as readonly string[]).includes(x);

export const PLAN_KIND_LABEL: Record<PlanKind, string> = {
  monthly_tr: `Monthly plan — ${LINE_LABEL.TR}`,
  monthly_lv_panels: `Monthly plan — ${LV_FAMILY_LABEL[""]}`,
  monthly_lv_mb: `Monthly plan — ${LV_FAMILY_LABEL.MB}`,
  weekly_tr: `Weekly delivery schedule — ${LINE_LABEL.TR}`,
};

/** The product line a kind of plan is filed under, and the LV plan it is. */
export function planKindLine(kind: PlanKind): { line: ProductLine; family: LvFamily } {
  if (kind === "monthly_lv_panels") return { line: "LV", family: "" };
  if (kind === "monthly_lv_mb") return { line: "LV", family: "MB" };
  return { line: "TR", family: "" };
}

/** The right a kind of plan is imported under: a line's monthly plan under its import key, the weekly plan under plans.import. */
export function planKindPerm(kind: PlanKind): string {
  return kind === "weekly_tr" ? "plans.import" : linePermKey(planKindLine(kind).line, "import");
}

/** What an import needs, once known. */
export type PlanImportParams =
  | { kind: "monthly_tr" | "monthly_lv_panels" | "monthly_lv_mb"; sheet: string; month: string }
  | { kind: "weekly_tr"; sheet: string; planNo: number; startDate: string };

// ------------------------------------------------------------ the digest

/** What the app's own parsers make of one sheet — the strongest hint the model gets. */
export interface SheetSignals {
  /** Order rows the monthly parser reads, as a transformers' sheet and as an LV one. */
  monthlyTrRows: number;
  monthlyLvRows: number;
  /** Order rows the weekly parser reads. */
  weeklyRows: number;
}

export interface SheetDigestIn {
  name: string;
  /** The sheet's cells from A1, as read (dates already as YYYY-MM-DD). */
  grid: unknown[][];
  signals: SheetSignals;
}

const ROWS_PER_SHEET = 30;
const COLS_PER_ROW = 34;
const CELL_CHARS = 40;
const MAX_SHEETS = 12;
const DIGEST_CHARS = 60_000;

const cellText = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  const s = String(v).replace(/[\t\r\n]+/g, " ").trim();
  return s.length > CELL_CHARS ? `${s.slice(0, CELL_CHARS)}…` : s;
};

/** The column letters of a 0-based index: 0 → A, 27 → AB. */
function colLetters(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** The workbook as the model reads it: per sheet its name, size, what the parsers found, and its first rows with
 *  their cells addressed (row number, then "C:value" for each non-empty cell). Capped in sheets, rows, columns,
 *  cell length and total length; what is left out is said. */
export function workbookDigest(fileName: string, sheets: readonly SheetDigestIn[]): string {
  const out: string[] = [`File name: ${cellText(fileName) || "(none)"}`, `Sheets (${sheets.length}): ${sheets.map((s) => JSON.stringify(s.name)).join(", ")}`];
  for (const s of sheets.slice(0, MAX_SHEETS)) {
    const rows = s.grid.length;
    out.push("", `=== Sheet ${JSON.stringify(s.name)} — ${rows} rows`);
    out.push(`Parsers: monthly (transformers) ${s.signals.monthlyTrRows} order rows · monthly (LV) ${s.signals.monthlyLvRows} · weekly schedule ${s.signals.weeklyRows}`);
    for (let r = 0; r < Math.min(ROWS_PER_SHEET, rows); r++) {
      const cells = (s.grid[r] ?? []).slice(0, COLS_PER_ROW).flatMap((v, c) => {
        const t = cellText(v);
        return t ? [`${colLetters(c)}:${t}`] : [];
      });
      if (cells.length) out.push(`${r + 1}\t${cells.join(" | ")}`);
    }
    if (rows > ROWS_PER_SHEET) out.push(`… ${rows - ROWS_PER_SHEET} more rows`);
  }
  if (sheets.length > MAX_SHEETS) out.push("", `… ${sheets.length - MAX_SHEETS} more sheets, not shown`);
  const text = out.join("\n");
  return text.length > DIGEST_CHARS ? `${text.slice(0, DIGEST_CHARS)}\n… (cut here)` : text;
}

// ------------------------------------------------------------ the prompt

export interface PlanImportContext {
  todayISO: string;
  /** The weekly plans already imported, newest first: number and first (oven) day. */
  weeklyPlans: { planNo: number; startISO: string }[];
  /** The months each line's registry already holds, newest first ("November 2026"). */
  months: Record<ProductLine, string[]>;
}

/** The system prompt: what the plans look like, what must be known, and how to ask. */
export function planImportPrompt(ctx: PlanImportContext): string {
  const weekly = ctx.weeklyPlans.slice(0, 6).map((p) => `plan ${p.planNo} from ${p.startISO}`).join("; ") || "none yet";
  return `You read an Excel file a production planner uploads to a transformer and LV-panel factory's app and say which plan it is, so the app can import it.

The plans the app imports:
- monthly_tr — the transformers' monthly plan (the Orders Registry): a header row with "MO." and "BoM Ref." (or "BOM"), usually KVA / Rating, Plan Qty (or QTY), and section groups (Laser Cutting, Welding, Paint, OSP) with component sub-headers (Core, Top Cover, Tank, Cable Box). Imported for a MONTH.
- monthly_lv_panels — the LV panels' monthly plan: MO and BOM / FG Code headers with LV columns such as Product, Planned Qty, OSP Encloser, Materials Remarks; no KVA or component sections. Imported for a MONTH.
- monthly_lv_mb — the LV meter boxes' monthly plan: like the panels' but with no BOM column (FG Code stands in), an "OSP" column, products that are meter boxes (MB, meter box, عداد). Imported for a MONTH.
- weekly_tr — the transformers' weekly delivery schedule: a sheet often named "week-<number>", BOM (merged) / SOI / MO / Description / Required in the first columns, then 6 days × 4 components (CF, TC, TN, CB) and Remarks; order rows from row 6. Imported with its PLAN NUMBER and the REAL first day of its week (the first oven day).

The digest gives each sheet's first rows (row number, then column:value) and how many order rows the app's own parsers read from it as each kind — a kind whose parser reads 0 rows from the sheet will not import; prefer the kind and sheet whose parser reads rows.

What must be known before the import:
- kind and sheet (the exact sheet name from the list);
- for a monthly plan: month, as YYYY-MM;
- for the weekly plan: planNo (a whole number) and startDate (YYYY-MM-DD, the real first day of that week's plan).
Take a value only when the file states it plainly (its name, a sheet's name, a title cell — "Plan 28", "week-28", "خطة 28", "November 2026", "Rev 3 Nov-26") or the person has said it in this conversation. Never guess a month, a plan number or a start day from today's date or from the plans already imported: when it is not stated, ask — you may offer the likely value in the question for the person to confirm (e.g. "is it plan 29, starting Saturday 2026-11-28?"). A first day the file gives only as a weekday or a day without a month is not stated: ask.
Ask only what is open or contradictory — one short question each, at most three — in Egyptian Arabic. When the person's answer settles it, ask nothing more. When the file is not one of these plans, say so in "understood", leave kind empty and ask what it is.

Today (the factory's day, Cairo): ${ctx.todayISO}.
Weekly plans already imported: ${weekly}.
Months already in the transformers' registry: ${ctx.months.TR.slice(0, 4).join(", ") || "none"}; in the LV registry: ${ctx.months.LV.slice(0, 4).join(", ") || "none"}.
A plan number or month already imported is fine: importing it again applies the revision (a weekly plan is replaced). Mention it in "understood".

Answer in the JSON format given: "understood" — one or two sentences in Egyptian Arabic saying what the file is and what you took from where; "questions" — empty when nothing is open. Leave a field you do not know empty ("" or 0).`;
}

/** The JSON the model answers in (structured outputs, `output_config.format`). */
export const PLAN_IMPORT_FORMAT = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: [...PLAN_KINDS, ""], description: "Which plan the file is; empty when not known." },
      sheet: { type: "string", description: "The sheet to import, exactly as named; empty when not known." },
      month: { type: "string", description: "A monthly plan's month, YYYY-MM; empty otherwise." },
      planNo: { type: "integer", description: "The weekly plan's number; 0 otherwise." },
      startDate: { type: "string", description: "The weekly plan's real first day, YYYY-MM-DD; empty otherwise." },
      understood: { type: "string", description: "What the file is and what was taken from where — Egyptian Arabic, one or two sentences." },
      questions: { type: "array", items: { type: "string" }, description: "What the person must answer — Egyptian Arabic; empty when nothing is open." },
    },
    required: ["kind", "sheet", "month", "planNo", "startDate", "understood", "questions"],
    additionalProperties: false,
  },
};

/** The model's read, as it answered. */
export interface PlanRead {
  kind: string;
  sheet: string;
  month: string;
  planNo: number;
  startDate: string;
  understood: string;
  questions: string[];
}

/** The read in a reply: the JSON of its text, or null when there is none to trust (refused, cut off, not JSON). */
export function planReadOutput(res: { stop_reason: string | null; content: readonly { type: string; text?: string }[] }): PlanRead | null {
  if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return null;
  const text = res.content.flatMap((b) => (b.type === "text" && typeof b.text === "string" ? [b.text] : [])).join("");
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    return {
      kind: typeof v.kind === "string" ? v.kind : "",
      sheet: typeof v.sheet === "string" ? v.sheet : "",
      month: typeof v.month === "string" ? v.month.trim() : "",
      planNo: typeof v.planNo === "number" && Number.isFinite(v.planNo) ? v.planNo : 0,
      startDate: typeof v.startDate === "string" ? v.startDate.trim() : "",
      understood: typeof v.understood === "string" ? v.understood.trim().slice(0, 600) : "",
      questions: Array.isArray(v.questions) ? v.questions.filter((q): q is string => typeof q === "string" && q.trim() !== "").map((q) => q.trim().slice(0, 300)).slice(0, 3) : [],
    };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ the checks

const isRealDay = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** How far from today a weekly plan's first day may be. */
export const WEEK_START_BACK_DAYS = 60;
export const WEEK_START_AHEAD_DAYS = 90;

/** The import's parameters checked on their own — what the server holds any request to, whoever sent it.
 *  `sheets`: the workbook's sheet names. Returns the parameters, or what is wrong in plain words. */
export function checkPlanParams(p: { kind?: unknown; sheet?: unknown; month?: unknown; planNo?: unknown; startDate?: unknown }, sheets: readonly string[], todayISO: string): { params: PlanImportParams } | { problems: string[] } {
  const problems: string[] = [];
  if (!isPlanKind(p.kind)) return { problems: ["مش واضح الملف ده أنهي خطة: شهرية محولات، شهرية لوحات LV، شهرية عدادات (MB)، ولا الخطة الأسبوعية للمحولات؟"] };
  const sheet = typeof p.sheet === "string" ? sheets.find((s) => s.trim().toLowerCase() === p.sheet!.toString().trim().toLowerCase()) : undefined;
  const pickedSheet = sheet ?? (sheets.length === 1 ? sheets[0] : undefined);
  if (!pickedSheet) problems.push(`أنهي شيت فيهم أستورده؟ (${sheets.join("، ")})`);
  if (p.kind === "weekly_tr") {
    const planNo = Number(p.planNo);
    if (!Number.isInteger(planNo) || planNo <= 0 || planNo > 99_999) problems.push("رقم الخطة الأسبوعية كام؟");
    const start = typeof p.startDate === "string" ? p.startDate : "";
    if (!isRealDay(start)) problems.push("الخطة دي بتبدأ يوم كام بالظبط (أول يوم فرن)؟");
    else if (dayDiff(start, todayISO) < -WEEK_START_BACK_DAYS || dayDiff(start, todayISO) > WEEK_START_AHEAD_DAYS) problems.push(`تاريخ البداية ${start} بعيد قوي عن النهارده (${todayISO}) — متأكد منه؟ اكتبه تاني لو صح.`);
    if (problems.length) return { problems };
    return { params: { kind: "weekly_tr", sheet: pickedSheet!, planNo, startDate: start } };
  }
  const month = typeof p.month === "string" ? p.month : "";
  if (!monthLabelFromInput(month)) problems.push("الخطة دي لشهر إيه (السنة والشهر)؟");
  if (problems.length) return { problems };
  return { params: { kind: p.kind, sheet: pickedSheet!, month } };
}

/** One turn's outcome: the model's read held to the checks. Ready only when the model asks nothing and the
 *  parameters hold; otherwise the questions to put to the person (the model's, then the checks'). */
export function resolvePlanRead(read: PlanRead, sheets: readonly string[], todayISO: string): { params: PlanImportParams | null; questions: string[] } {
  // the model's own questions first: what the checks would ask is asked again on the next turn if still open
  if (read.questions.length > 0) return { params: null, questions: read.questions };
  const checked = checkPlanParams(read, sheets, todayISO);
  if ("problems" in checked) return { params: null, questions: checked.problems };
  return { params: checked.params, questions: [] };
}

/** A line of the conversation as the page keeps it and sends back. */
export interface PlanTurn {
  role: "user" | "assistant";
  text: string;
}

/** The conversation as the page sent it, held to its shape: alternating, an answer each time the model asked,
 *  capped in turns and length. The first turn (the digest) is the server's, so the history starts with the
 *  model's first read. Null when it is not a conversation this page could have sent. */
export function checkPlanTurns(raw: unknown): PlanTurn[] | null {
  if (raw === undefined || raw === null || raw === "") return [];
  if (!Array.isArray(raw) || raw.length > PLAN_IMPORT_MAX_TURNS) return null;
  const turns: PlanTurn[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i] as { role?: unknown; text?: unknown };
    const role = i % 2 === 0 ? "assistant" : "user";
    if (t?.role !== role || typeof t.text !== "string") return null;
    const text = t.text.trim();
    const cap = role === "user" ? PLAN_IMPORT_MAX_ANSWER : 4000;
    if (!text || text.length > cap) return null;
    turns.push({ role, text });
  }
  // the history ends on the person's answer: the model is asked again
  if (turns.length > 0 && turns[turns.length - 1].role !== "user") return null;
  return turns;
}

/** What the page shows of a read: the params in words. */
export function planParamsWords(p: PlanImportParams): string {
  if (p.kind === "weekly_tr") return `${PLAN_KIND_LABEL[p.kind]} · plan ${p.planNo} · from ${p.startDate} · sheet “${p.sheet}”`;
  return `${PLAN_KIND_LABEL[p.kind]} · ${monthLabelFromInput(p.month)} · sheet “${p.sheet}”`;
}

/** A failed call to the AI in words — a refused request is not "try again". */
export function planReadFailure(status: number | undefined, message: string): string {
  if (status === 401 || status === 403) return "The server's Claude API key was refused — the owner checks ANTHROPIC_API_KEY.";
  if (status === 413) return "The file is too large for the AI — send a smaller workbook.";
  if (status === 429 || status === 529 || (status !== undefined && status >= 500)) return "The AI is busy just now — try again in a moment.";
  if (status === 400) {
    const said = /"message"\s*:\s*"([^"]+)"/.exec(message)?.[1] ?? message;
    return `The AI refused the request (${said.slice(0, 160)}) — send this to the admin.`;
  }
  if (status === undefined) return "The AI could not be reached — check the connection and try again.";
  return `The AI could not read the file (error ${status}) — try again in a moment.`;
}
