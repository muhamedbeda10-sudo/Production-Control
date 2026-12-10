// The AI's column map for a plan file whose layout changed (#248, Beda 10-12; ADR 0028): each plan has a fixed reader
// (lib/tracking/planUpload.ts, lib/tracking/boxPlanUpload.ts) that finds its columns where the planning department's
// file keeps them; when a file is refused for its layout, the AI is shown the top rows and says which column holds
// each field. The CODE then reads every figure with that map, the person sees the map before the review, and the
// server checks it again — no number passes through the model. Pure: the prompt, the answer's format and the checks.

export type PlanColumnsKind = "TX" | "LV" | "MB";

export const PLAN_COLUMNS_MODEL = "claude-sonnet-5-5";
/** The rows the AI sees: the headers and the first orders. */
export const PLAN_COLUMNS_ROWS = 12;
const MAX_COLS = 40;
const CELL_CHARS = 30;

export interface PlanField { key: string; label: string; what: string; required: boolean }

/** The fields each plan's reader takes, in the file's usual order. */
export const PLAN_FIELDS: Record<PlanColumnsKind, readonly PlanField[]> = {
  TX: [
    { key: "soi", label: "SOI", what: "the sales order item, like S01370-1", required: true },
    { key: "urgent", label: "URGENT", what: "the urgency number or Yes", required: false },
    { key: "cust", label: "Customer", what: "the customer, like PRI or SEC", required: false },
    { key: "fg", label: "FG Code", what: "the finished-good code, like FG-10004", required: true },
    { key: "mo", label: "MO", what: "the manufacturing order, like PF01/MO/45280", required: true },
    { key: "bom", label: "BoM Ref.", what: "the transformer's BoM, like 10004E13M14", required: true },
    { key: "kva", label: "KVA", what: "the rating in kVA, a number", required: true },
    { key: "kv", label: "KV", what: "the voltages, like 13.8/0.4", required: false },
    { key: "type", label: "Type", what: "'-' or Dry", required: false },
    { key: "pt", label: "PT", what: "the PT mark, often '-'", required: false },
    { key: "sec", label: "SEC Item", what: "the SEC item number", required: false },
    { key: "qty", label: "QTY", what: "the planned quantity of units, a whole number", required: true },
    { key: "fins", label: "OSP Fins", what: "the first OSP column: Fins bought outside", required: false },
    { key: "tank", label: "OSP Tank", what: "the OSP column for the Tank", required: false },
    { key: "core", label: "OSP Core", what: "the OSP column for the Core", required: false },
    { key: "rem", label: "REMARKS", what: "the planning remarks (not the material remarks)", required: false },
  ],
  LV: [
    { key: "soi", label: "SOI", what: "the sales order item", required: true },
    { key: "product", label: "Product", what: "USS or PSS", required: true },
    { key: "fg", label: "FG Code", what: "the finished-good code, like FG-SUSA-8567022", required: true },
    { key: "mo", label: "MO", what: "the manufacturing order, like SF01/MO/18692", required: true },
    { key: "bom", label: "BoM", what: "the panel's BoM (often the same as the FG code)", required: true },
    { key: "sec", label: "SEC Item", what: "the SEC item number", required: true },
    { key: "qty", label: "Planned Qty", what: "the planned quantity, a whole number", required: true },
    { key: "osp", label: "OSP Encloser", what: "the enclosure bought outside, else '-'", required: false },
  ],
  MB: [
    { key: "soi", label: "SOI", what: "the sales order item", required: true },
    { key: "product", label: "Product", what: "the meter box model, like SMB GI V2.3 or CT MB", required: true },
    { key: "fg", label: "FG Code", what: "the finished-good code", required: true },
    { key: "mo", label: "MO", what: "the manufacturing order, like SF01/MO/16637", required: true },
    { key: "sec", label: "SEC Item", what: "the SEC item number", required: true },
    { key: "qty", label: "Planned Qty", what: "the planned quantity, a whole number", required: true },
    { key: "osp", label: "OSP", what: "the quantity bought outside, else '-'", required: false },
  ],
};

const PLAN_NAME: Record<PlanColumnsKind, string> = { TX: "Transformers Production Plan", LV: "Sub-Station (LV panels) Production Plan", MB: "Meter Box Production Plan" };

/** A 0-based column's letters (0 -> A). */
export const colLetter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : colLetter(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
const colIndex = (s: string): number | null => (/^[A-Z]{1,2}$/.test(s) ? [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : null);

const cellText = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, CELL_CHARS));

/** The top of the sheet as the AI sees it: one line per row, "A: … | B: …", blank cells left out. */
export function sheetTop(grid: readonly (readonly unknown[])[]): string {
  return grid.slice(0, PLAN_COLUMNS_ROWS).map((r, i) => {
    const cells = (r ?? []).slice(0, MAX_COLS).map((v, c) => [colLetter(c), cellText(v)] as const).filter(([, t]) => t);
    return `row ${i + 1}: ${cells.map(([c, t]) => `${c}: ${t}`).join(" | ") || "(blank)"}`;
  }).join("\n");
}

/** What the AI is asked. */
export function planColumnsPrompt(kind: PlanColumnsKind, sheet: string, grid: readonly (readonly unknown[])[]): string {
  const fields = PLAN_FIELDS[kind].map((f) => `- ${f.key}: ${f.label} — ${f.what}${f.required ? "" : " (may be missing: null)"}`).join("\n");
  return [
    `This is the top of the sheet "${sheet}" of a factory's ${PLAN_NAME[kind]}. Its layout changed, so the app's reader cannot find its columns.`,
    "Say which column letter holds each field below, and on which row (1-based) the orders start (the first row with an MO under the headers).",
    "Use null for a field the sheet does not have. Never give two fields the same column. Read only the headers and the first rows; do not copy any figure.",
    `Fields:\n${fields}`,
    `Sheet:\n${sheetTop(grid)}`,
  ].join("\n\n");
}

/** The answer's JSON (output_config.format: the model may not be forced to call a tool). */
export function planColumnsFormat(kind: PlanColumnsKind) {
  const props = Object.fromEntries(PLAN_FIELDS[kind].map((f) => [f.key, { anyOf: [{ type: "string" }, { type: "null" }], description: `${f.label}: a column letter, or null` }]));
  return {
    type: "json_schema" as const,
    schema: {
      type: "object",
      properties: {
        columns: { type: "object", properties: props, required: PLAN_FIELDS[kind].map((f) => f.key), additionalProperties: false },
        firstRow: { type: "integer", description: "the 1-based row of the first order" },
        note: { type: "string", description: "one short line on anything unusual, else empty" },
      },
      required: ["columns", "firstRow", "note"],
      additionalProperties: false,
    },
  };
}

/** The part of the sheet the AI is shown (sheetTop): a map may point only inside it. */
export const shownOf = (grid: readonly (readonly unknown[])[]) => ({
  width: Math.min(MAX_COLS, grid.slice(0, PLAN_COLUMNS_ROWS).reduce((w, r) => Math.max(w, r?.length ?? 0), 0)),
  rows: Math.min(PLAN_COLUMNS_ROWS, grid.length),
});

/** A checked column map: each field's 0-based column, and the 0-based row the orders start on. */
export interface ColumnMap { cols: Record<string, number>; first: number }

/** The AI's answer (or the map the page sends back) checked against the part of the sheet the AI was shown
 *  (`shownOf`): every required field on a column of its own (a letter), the orders starting under row 1 on a row it
 *  saw — else what is wrong. */
export function checkColumnMap(kind: PlanColumnsKind, raw: unknown, shown: { width: number; rows: number }): { map: ColumnMap } | { problems: string[] } {
  const { width, rows } = shown;
  const problems: string[] = [];
  const o = (raw && typeof raw === "object" ? raw : {}) as { columns?: Record<string, unknown>; firstRow?: unknown };
  const given = o.columns && typeof o.columns === "object" ? o.columns : {};
  const cols: Record<string, number> = {}, used = new Map<number, string>();
  for (const f of PLAN_FIELDS[kind]) {
    const v = given[f.key];
    const i = typeof v === "string" ? colIndex(v.trim().toUpperCase()) : null;
    if (i === null || i < 0 || i >= Math.max(width, 1)) { if (f.required) problems.push(`no column for ${f.label}`); continue; }
    if (used.has(i)) { problems.push(`${f.label} and ${used.get(i)} are both column ${colLetter(i)}`); continue; }
    used.set(i, f.label);
    cols[f.key] = i;
  }
  const first = Number(o.firstRow);
  if (!Number.isInteger(first) || first < 2 || first > Math.max(rows, 2)) problems.push("the row the orders start on is not in the sheet");
  return problems.length ? { problems } : { map: { cols, first: first - 1 } };
}

/** The map as the page shows it: each field, its column and that column's header (the header row = the row above the
 *  orders with the most text cells: a title or totals row above or below it is passed over). */
export function columnMapView(kind: PlanColumnsKind, map: ColumnMap, grid: readonly (readonly unknown[])[]): { field: string; column: string | null; header: string }[] {
  const texts = (r: readonly unknown[] = []) => r.filter((v) => typeof v === "string" && v.trim() && !Number.isFinite(Number(v))).length;
  const head = grid.slice(0, map.first).reduce<readonly unknown[]>((best, r) => (texts(r ?? []) > texts(best) ? r ?? [] : best), []);
  return PLAN_FIELDS[kind].map((f) => {
    const i = map.cols[f.key];
    return { field: f.label, column: i === undefined ? null : colLetter(i), header: i === undefined ? "" : cellText(head[i]) };
  });
}

export interface PlanColumnsAnswer { columns: Record<string, string | null>; firstRow: number; note: string }
/** The AI's JSON answer, or null (declined, cut short or not JSON). */
export function planColumnsAnswer(res: { stop_reason: string | null; content: readonly { type: string; text?: string }[] }): PlanColumnsAnswer | null {
  if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return null;
  const text = res.content.flatMap((b) => (b.type === "text" && typeof b.text === "string" ? [b.text] : [])).join("");
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (!v || typeof v !== "object" || !v.columns || typeof v.columns !== "object" || Array.isArray(v.columns)) return null;
    const columns = Object.fromEntries(Object.entries(v.columns as Record<string, unknown>).map(([k, c]) => [k, typeof c === "string" && c.trim() ? c.trim().toUpperCase() : null]));
    return { columns, firstRow: Number(v.firstRow), note: typeof v.note === "string" ? v.note.slice(0, 300) : "" };
  } catch {
    return null;
  }
}

/** How each plan's MO reads: a map that puts another column (or another plan's file) under MO is caught here. */
const MO_SHAPE: Record<PlanColumnsKind, RegExp> = { TX: /^PF\d+\/MO\//, LV: /^SF\d+\/MO\//, MB: /^SF\d+\/MO\// };
const MO_EXAMPLE: Record<PlanColumnsKind, string> = { TX: "PF01/MO/…", LV: "SF01/MO/…", MB: "SF01/MO/…" };
/** The MOs read with a map that are not the plan's MOs. */
export function oddMos(kind: PlanColumnsKind, mos: readonly string[]): string[] {
  const odd = mos.filter((m) => !MO_SHAPE[kind].test(m));
  return odd.length ? [`${odd.length} MO${odd.length === 1 ? "" : "s"} not like ${MO_EXAMPLE[kind]} (${odd.slice(0, 3).join(", ")}): is the MO column right, and is this the right plan?`] : [];
}
