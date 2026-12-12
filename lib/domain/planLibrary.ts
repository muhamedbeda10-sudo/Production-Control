// The planning library's tables (ADR 0043, #418): transformer models, their cut parts and gaps, the sheet cut
// minutes by thickness and the fin machine's rate by kVA. They live in the app's database. The planner reads them
// back as its library CSVs (`GET /api/planning/library`), cell for cell as the files were, so its engine is untouched.
// Each table is described once here: the file, its columns in the file's order, the field each is kept in, and how a
// cell reads and is written. Import, export, the checks and the screen all read these specs.

/** How a cell is kept and written back:
 *  - `text`: as typed;
 *  - `int`: a whole number;
 *  - `float`: a number written as pandas writes a float column (a whole number keeps ".0": 3 -> "3.0");
 *  - `num`: a number written as short as it reads (3 -> "3", 0.25 -> "0.25"), the hand-written files' way. */
export type LibCellKind = "text" | "int" | "float" | "num";

export interface LibColumn {
  /** The header in the planner's file. */
  header: string;
  /** The field in the app's table (a thickness of the models' sheets is kept in `sheetsByThk` under its header). */
  field: string;
  kind: LibCellKind;
  /** A cell that must be filled. */
  required?: boolean;
  /** The smallest value a number may take. */
  min?: number;
}

export type LibTableId = "models" | "parts" | "gaps" | "cutTimes" | "finRates";

export interface LibTableSpec {
  id: LibTableId;
  title: string;
  /** The planner's file, under its library root. */
  file: string;
  /** The Prisma model. */
  model: "LibModel" | "LibCutPart" | "LibGap" | "LibSheetCutTime" | "LibFinRate";
  /** The field that names a row (null: a row is its place in the file). */
  key: string | null;
  columns: readonly LibColumn[];
}

/** The models' sheets per unit by thickness (1220x2440 equivalents): one column a thickness in the file, one map here. */
export const MODEL_THICKNESSES = ["1mm", "1.5mm", "2mm", "3mm", "4mm", "5mm", "6mm", "8mm", "10mm", "16mm", "20mm"] as const;

const t = (header: string, field: string, required = false): LibColumn => ({ header, field, kind: "text", required });
const n = (header: string, field: string, kind: "int" | "float" | "num", required = false, min = 0): LibColumn => ({ header, field, kind, required, min });

export const LIB_TABLES: readonly LibTableSpec[] = [
  {
    id: "models", title: "Models (BOM)", file: "10_TX_Library/tx_models.csv", model: "LibModel", key: "modelId",
    columns: [
      t("model_id", "modelId", true), n("kva", "kva", "float"), n("dec_2026_qty", "decQty", "int"), t("in_w48", "inW48"),
      t("assemblies", "assemblies"), n("bodor_sheets_per_unit_eq", "bodorSheetsPerUnit", "float"),
      ...MODEL_THICKNESSES.map((h) => n(h, `sheetsByThk.${h}`, "float")),
      n("bodor_part_lines", "bodorPartLines", "int"), n("profile_part_lines", "profilePartLines", "int"), t("has_fins", "hasFins"),
      t("status", "status"), n("gap_count", "gapCount", "int"), t("family", "family"), t("rev", "rev"),
    ],
  },
  {
    id: "parts", title: "Cut parts", file: "10_TX_Library/tx_cut_parts.csv", model: "LibCutPart", key: "partId",
    columns: [
      t("part_id", "partId", true), t("model_id", "modelId", true), t("plan_group", "planGroup", true), t("design_code", "designCode"),
      t("assembly", "assembly"), t("part_name", "partName", true), t("size_text", "sizeText"), n("thk_mm", "thkMm", "float"),
      n("L_mm", "lMm", "float"), n("W_mm", "wMm", "float"), n("area_mm2", "areaMm2", "float"), t("material", "material"),
      n("qty_per_assy", "qtyPerAssy", "float", true), n("qty_per_unit", "qtyPerUnit", "float", true), t("kind", "kind"),
      t("machine", "machine"), t("in_cut_set", "inCutSet"), t("source", "source"), t("drawing", "drawing"), t("confidence", "confidence"),
    ],
  },
  {
    id: "gaps", title: "Gaps", file: "10_TX_Library/tx_gaps.csv", model: "LibGap", key: null,
    columns: [
      t("BOM (model)", "modelId", true), t("fb", "fb"), t("assembly", "assembly"), t("issue", "issue", true), t("need", "need"),
      n("sheets_in_ERP", "sheetsInErp", "float"),
    ],
  },
  {
    id: "cutTimes", title: "Sheet cut times", file: "02_Machines/sheet_cut_times.csv", model: "LibSheetCutTime", key: "thkMm",
    columns: [
      { ...n("thk_mm", "thkMm", "num", true), min: 0.1 }, n("cut_speed_m_min", "cutSpeedMMin", "num", true),
      n("pierce_s", "pierceS", "num", true), n("min_per_sheet_1220x2440", "minPerSheet", "num", true), t("source", "source"),
      t("confidence", "confidence"),
    ],
  },
  {
    id: "finRates", title: "Fin machine capacity", file: "02_Machines/fin_capacity.csv", model: "LibFinRate", key: "bandId",
    columns: [
      t("band_id", "bandId", true), n("kva_min", "kvaMin", "int", true), n("kva_max_excl", "kvaMaxExcl", "int"),
      { ...n("units_per_day", "unitsPerDay", "int", true), min: 1 }, t("unit", "unit"), t("source", "source"),
      t("confidence", "confidence"), t("notes", "notes"),
    ],
  },
];

export const libTable = (id: string): LibTableSpec | undefined => LIB_TABLES.find((s) => s.id === id);

/** A row as the app keeps it: a field's value (a number, a text or null for a blank cell). The models' thicknesses sit
 *  in `sheetsByThk` (header -> number). */
export type LibRow = Record<string, unknown>;

const NUM = { int: /^-?\d+$/, float: /^-?\d+(\.\d+)?$/, num: /^-?\d+(\.\d+)?$/ } as const;

/** One cell of the file as the app keeps it; a cell that is not of its kind is an error, never guessed. */
export function readCell(col: LibColumn, raw: string): { value: string | number | null } | { error: string } {
  if (raw === "") return col.required ? { error: `${col.header} is empty` } : { value: null };
  if (col.kind === "text") return { value: raw };
  if (!NUM[col.kind].test(raw.trim())) return { error: `${col.header}: "${raw}" is not ${col.kind === "int" ? "a whole number" : "a number"}` };
  const v = Number(raw);
  if (col.min !== undefined && v < col.min) return { error: `${col.header}: ${raw} is below ${col.min}` };
  return { value: v };
}

/** A value written back as the file writes it (see `LibCellKind`). */
export function writeCell(col: LibColumn, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (col.kind === "text") return String(v);
  const x = Number(v);
  if (col.kind === "int") return String(Math.trunc(x));
  if (col.kind === "float" && Number.isInteger(x)) return `${x}.0`;
  return String(x);
}

const get = (row: LibRow, field: string): unknown => {
  const dot = field.indexOf(".");
  if (dot < 0) return row[field];
  const sub = row[field.slice(0, dot)] as Record<string, unknown> | null | undefined;
  return sub?.[field.slice(dot + 1)];
};

const put = (row: LibRow, field: string, v: unknown) => {
  const dot = field.indexOf(".");
  if (dot < 0) { row[field] = v; return; }
  const k = field.slice(0, dot);
  const sub = (row[k] ??= {}) as Record<string, unknown>;
  if (v !== null) sub[field.slice(dot + 1)] = v;
};

/** A CSV cell as pandas / the csv module writes it: quoted only when it holds a comma, a quote or a line break. */
const csvCell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** The table's rows as the planner's file: the header line, then a line a row, each ending in "\n". */
export function toCsv(spec: LibTableSpec, rows: readonly LibRow[]): string {
  const lines = [spec.columns.map((c) => csvCell(c.header)).join(",")];
  for (const r of rows) lines.push(spec.columns.map((c) => csvCell(writeCell(c, get(r, c.field)))).join(","));
  return lines.join("\n") + "\n";
}

/** Split CSV text into rows of cells (RFC 4180: quoted cells may hold commas, quotes and line breaks). */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); out.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); out.push(row); }
  return out;
}

export interface LibIssue { row: number; message: string }

/** The file's rows as the app keeps them, each checked; `ord` keeps the file's order. A header that is not the table's,
 *  a cell not of its kind, a missing required cell or a repeated key is an issue (the import refuses then). */
export function fromCsv(spec: LibTableSpec, text: string): { rows: LibRow[]; issues: LibIssue[] } {
  const [head, ...body] = parseCsv(text);
  const issues: LibIssue[] = [];
  const want = spec.columns.map((c) => c.header);
  if (!head || head.join(",") !== want.join(",")) {
    return { rows: [], issues: [{ row: 0, message: `the header is not ${spec.file}'s: expected ${want.join(", ")}` }] };
  }
  const rows: LibRow[] = [];
  const keys = new Set<string>();
  body.forEach((cells, i) => {
    const rowNo = i + 2;
    if (cells.length !== want.length) { issues.push({ row: rowNo, message: `${cells.length} cells, the header has ${want.length}` }); return; }
    const r: LibRow = { ord: i + 1 };
    spec.columns.forEach((c, j) => {
      const got = readCell(c, cells[j]);
      if ("error" in got) issues.push({ row: rowNo, message: got.error });
      else put(r, c.field, got.value);
    });
    if (spec.key) {
      const k = String(r[spec.key]);
      if (keys.has(k)) issues.push({ row: rowNo, message: `${spec.key} ${k} is repeated` });
      keys.add(k);
    }
    rows.push(r);
  });
  return { rows, issues };
}

/** Rows that point at a model the library does not list (a part or a gap of an unknown BOM; "ALL" names every model). */
export function unknownModels(models: Iterable<string>, rows: readonly LibRow[]): string[] {
  const known = new Set(models);
  return [...new Set(rows.map((r) => String(r.modelId)).filter((m) => m !== "ALL" && !known.has(m)))].sort();
}
