// The planning library's tables (ADR 0043, #418): transformer models, their cut parts and gaps, the sheet cut
// minutes by thickness, each laser's cut parameters (#493, ADR 0057) and the fin machine's rate by kVA. They live in the app's database. The planner reads them
// back as its library CSVs (`GET /api/planning/library`), cell for cell as the files were, so its engine is untouched.
// Beside them the factory's settings the engine reads (ADR 0083, #629: once the sheet's Lists tab): departments and the
// papers they send, paper machine names, line targets, components, MTR items, paper BoM corrections, routing (#762). No planner file
// (`file` null), the same editor, review and Change history.
// Each table is described once here: the file, its columns in the file's order, the field each is kept in, and how a
// cell reads and is written. Import, export, the checks and the screen all read these specs.
import { csvCell, parseCsv } from "./csv";
import { SHOP_LINES } from "./lines";
import { AT_CELL, HOLES_CELL, OUTLINE_CELL, SHAPE_FRAMES, SHAPE_PLANES } from "./drawnShape";
import { RECORD_STAGES, ROUTING_LINES } from "./rules/routing";

export { parseCsv };

/** How a cell is kept and written back:
 *  - `text`: as typed;
 *  - `int`: a whole number;
 *  - `float`: a number written as pandas writes a float column (a whole number keeps ".0": 3 -> "3.0");
 *  - `num`: a number written as short as it reads (3 -> "3", 0.25 -> "0.25"), the hand-written files' way;
 *  - `bool`: yes / no (a factory setting's tick). */
export type LibCellKind = "text" | "int" | "float" | "num" | "bool";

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
  /** The only texts the cell may hold (the planner reads them as written and would drop a row with any other). */
  oneOf?: readonly string[];
  /** The form a text cell must take ("x y z"), and how the refusal says it. */
  pattern?: { re: RegExp; says: string };
  /** A blank cell kept as this text (a column that holds no null), not as null. */
  blank?: string;
  /** The cell names a row of another table by its name (`field` = "<relation>.name"): kept as that row's id, in
   *  "<relation>Id". */
  ref?: LibTableId;
}

export type LibTableId = "models" | "parts" | "shapes" | "gaps" | "cutTimes" | "laserParams" | "finRates"
  | "depts" | "deptPapers" | "paperMachines" | "lineTargets" | "components" | "mtrItems" | "bomRoutes" | "routing";

/** The two groups of tables: the planner's files, and the factory's settings the engine reads (ADR 0083). */
export type LibGroup = "planner" | "settings";

export interface LibTableSpec {
  id: LibTableId;
  title: string;
  /** The planner's file, under its library root; null: a factory setting the engine reads, no file (`groupOf`). */
  file: string | null;
  /** The group it is shown in when that is not its file's (a planner table the planner does not read: 3D shapes). */
  group?: LibGroup;
  /** The Prisma model. */
  model: "LibModel" | "LibCutPart" | "LibShape3d" | "LibGap" | "LibSheetCutTime" | "LibLaserCutParam" | "LibFinRate"
    | "PlantDept" | "PlantDeptPaper" | "PaperMachine" | "LineTarget" | "LibComponent" | "LibMtrItem" | "LibBomRoute" | "LibRouting";
  /** The field that keeps the rows' order, a new row last (null: the order they were added in). */
  order: "ord" | "sortOrder" | null;
  /** The field that names a row (null: a row is its place in the file). */
  key: string | null;
  /** The fields that together name a row when no one field does: two rows may not hold the same values in them. */
  unique?: readonly string[];
  /** The field that holds a machine's plan code (Plant setup): a row naming none is warned of. */
  machineField?: string;
  /** Read one model (BoM) at a time on the screen: its rows name one (`modelId`). */
  byModel?: boolean;
  /** The field of a `oneOf` column the screen picks the rows by (Routing: its plan line). */
  pickBy?: string;
  columns: readonly LibColumn[];
}

/** The models' sheets per unit by thickness (1220x2440 equivalents): one column a thickness in the file, one map here. */
export const MODEL_THICKNESSES = ["1mm", "1.5mm", "2mm", "3mm", "4mm", "5mm", "6mm", "8mm", "10mm", "16mm", "20mm"] as const;

/** A cut part's plan group: the assembly it is cut with (the planner's `parts_source.PLAN_GROUPS`, ADR 0053). */
export const PLAN_GROUPS = ["TN", "TC", "CF", "CB"] as const;

/** The plan lines the factory's settings name (the engine's words: a transformer plan, a meter box plan, the LV
 *  panels' two). */
export const SETTING_LINES = ["TX", "MB", "USS", "PSS"] as const;
/** A yes / no cell (`bool`), as it is written. */
export const BOOL_CELLS = ["yes", "no"] as const;

/** The material classes a laser's parameters are kept by (the planner's `cut_time.py`): stainless has its own rows,
 *  every other material reads the carbon steel ones (Beda 12-12). */
export const LASER_MATERIALS = ["Carbon", "Stainless"] as const;

const t = (header: string, field: string, required = false): LibColumn => ({ header, field, kind: "text", required });
const yes = (header: string, field: string): LibColumn => ({ header, field, kind: "bool", required: true, oneOf: BOOL_CELLS });
const n = (header: string, field: string, kind: "int" | "float" | "num", required = false, min = 0): LibColumn => ({ header, field, kind, required, min });

export const LIB_TABLES: readonly LibTableSpec[] = [
  {
    id: "models", title: "Models (BOM)", file: "10_TX_Library/tx_models.csv", model: "LibModel", key: "modelId", order: "ord",
    columns: [
      t("model_id", "modelId", true), n("kva", "kva", "float"), n("dec_2026_qty", "decQty", "int"), t("in_w48", "inW48"),
      t("assemblies", "assemblies"), n("bodor_sheets_per_unit_eq", "bodorSheetsPerUnit", "float"),
      ...MODEL_THICKNESSES.map((h) => n(h, `sheetsByThk.${h}`, "float")),
      n("bodor_part_lines", "bodorPartLines", "int"), n("profile_part_lines", "profilePartLines", "int"), t("has_fins", "hasFins"),
      t("status", "status"), n("gap_count", "gapCount", "int"), t("family", "family"), t("rev", "rev"),
    ],
  },
  {
    id: "parts", title: "Cut parts", file: "10_TX_Library/tx_cut_parts.csv", model: "LibCutPart", order: "ord", key: "partId", byModel: true,
    columns: [
      t("part_id", "partId", true), t("model_id", "modelId", true), { ...t("plan_group", "planGroup", true), oneOf: PLAN_GROUPS }, t("design_code", "designCode"),
      t("assembly", "assembly"), t("part_name", "partName", true), t("size_text", "sizeText"), n("thk_mm", "thkMm", "float"),
      n("L_mm", "lMm", "float"), n("W_mm", "wMm", "float"), n("area_mm2", "areaMm2", "float"), t("material", "material"),
      n("qty_per_assy", "qtyPerAssy", "float", true), n("qty_per_unit", "qtyPerUnit", "float", true), t("kind", "kind"),
      t("machine", "machine"), t("in_cut_set", "inCutSet"), t("source", "source"), t("drawing", "drawing"), t("confidence", "confidence"),
    ],
  },
  {
    // the cut parts drawn as their drawings show them (#758): read by the TR 3D view, not by the planner (no file)
    id: "shapes", title: "3D shapes", file: null, group: "planner", model: "LibShape3d", order: "ord", key: null, byModel: true,
    unique: ["modelId", "partId", "piece", "plate"],
    columns: [
      t("model_id", "modelId", true), t("part_id", "partId", true), { ...n("piece", "piece", "int", true), min: 1 }, { ...n("plate", "plate", "int", true), min: 1 },
      { ...t("frame", "frame", true), oneOf: SHAPE_FRAMES }, { ...t("plane", "plane", true), oneOf: SHAPE_PLANES },
      { ...t("at (x y z)", "at", true), pattern: AT_CELL }, { ...t("outline (a b; …)", "outline", true), pattern: OUTLINE_CELL },
      { ...t("holes (a b d; …)", "holes"), pattern: HOLES_CELL }, { ...n("thk_mm", "thkMm", "num", true), min: 0.1 }, t("source", "source"),
    ],
  },
  {
    id: "gaps", title: "Gaps", file: "10_TX_Library/tx_gaps.csv", model: "LibGap", order: "ord", key: null, byModel: true,
    columns: [
      t("BOM (model)", "modelId", true), t("fb", "fb"), t("assembly", "assembly"), t("issue", "issue", true), t("need", "need"),
      n("sheets_in_ERP", "sheetsInErp", "float"),
    ],
  },
  {
    id: "cutTimes", title: "Sheet cut times", file: "02_Machines/sheet_cut_times.csv", model: "LibSheetCutTime", order: "ord", key: "thkMm",
    columns: [
      { ...n("thk_mm", "thkMm", "num", true), min: 0.1 }, n("cut_speed_m_min", "cutSpeedMMin", "num", true),
      n("pierce_s", "pierceS", "num", true), n("min_per_sheet_1220x2440", "minPerSheet", "num", true), t("source", "source"),
      t("confidence", "confidence"),
    ],
  },
  {
    id: "laserParams", title: "Laser cut parameters", file: "02_Machines/laser_cut_params.csv", model: "LibLaserCutParam", order: "ord", key: null,
    unique: ["machineCode", "material", "thkMm"], machineField: "machineCode",
    columns: [
      t("machine_id", "machineCode", true), { ...t("material", "material", true), oneOf: LASER_MATERIALS }, { ...n("thk_mm", "thkMm", "num", true), min: 0.1 },
      { ...n("cut_speed_mm_s", "cutSpeedMmS", "num", true), min: 0.1 }, n("pierce_s", "pierceS", "num"), t("source", "source"),
      t("confidence", "confidence"),
    ],
  },
  {
    id: "finRates", title: "Fin machine capacity", file: "02_Machines/fin_capacity.csv", model: "LibFinRate", order: "ord", key: "bandId",
    columns: [
      t("band_id", "bandId", true), n("kva_min", "kvaMin", "int", true), n("kva_max_excl", "kvaMaxExcl", "int"),
      { ...n("units_per_day", "unitsPerDay", "int", true), min: 1 }, t("unit", "unit"), t("source", "source"),
      t("confidence", "confidence"), t("notes", "notes"),
    ],
  },
  // the factory's settings the engine reads (ADR 0083): no planner file
  {
    id: "depts", title: "Departments", file: null, model: "PlantDept", key: null, unique: ["name"], order: "sortOrder",
    columns: [t("Department", "name", true), { ...t("Attendance area", "area"), oneOf: SHOP_LINES, blank: "" }],
  },
  {
    id: "deptPapers", title: "Expected papers", file: null, model: "PlantDeptPaper", key: null, unique: ["deptId", "line"], order: "sortOrder",
    columns: [
      { ...t("Department", "dept.name", true), ref: "depts" },
      { ...t("Plan line", "line", true), oneOf: SETTING_LINES }, yes("Day paper", "dayPaper"), yes("Night paper", "nightPaper"),
    ],
  },
  {
    id: "paperMachines", title: "Paper machine names", file: null, model: "PaperMachine", key: null, unique: ["name"], order: "sortOrder",
    columns: [t("Machine as papers write it", "name", true)],
  },
  {
    id: "lineTargets", title: "Line targets", file: null, model: "LineTarget", key: "line", order: "sortOrder",
    columns: [{ ...t("Plan line", "line", true), oneOf: SETTING_LINES }, n("Units a day", "perDay", "num")],
  },
  {
    id: "components", title: "Components", file: null, model: "LibComponent", key: null, unique: ["line", "name"], order: "sortOrder",
    columns: [{ ...t("Plan line", "line", true), oneOf: SETTING_LINES }, t("Component", "name", true), n("Pieces per unit", "perUnit", "num")],
  },
  {
    id: "mtrItems", title: "MTR items", file: null, model: "LibMtrItem", key: null, unique: ["item"], order: "sortOrder",
    columns: [t("MTR item", "item", true), t("Component", "component", true)],
  },
  {
    id: "bomRoutes", title: "Paper BoM corrections", file: null, model: "LibBomRoute", key: null, unique: ["bom", "component", "mo"], order: null,
    columns: [t("BoM on the paper", "bom", true), t("Component", "component", true), t("MO", "mo", true), { ...t("Decided", "decided"), blank: "" }],
  },
  {
    // Routing (#762): the engine reads each component's stages, its finishing stage and its press from here; a paper
    // off its part's route is flagged (lib/domain/rules/routing.ts)
    id: "routing", title: "Routing", file: null, model: "LibRouting", key: null, unique: ["line", "component", "partNo", "step"], order: null, pickBy: "line",
    columns: [
      { ...t("Plan line", "line", true), oneOf: ROUTING_LINES }, t("Component", "component", true), n("Parts # (0 = the whole component)", "partNo", "int", true, 0),
      n("Step", "step", "int", true, 1), { ...t("Stage", "stage", true), oneOf: RECORD_STAGES }, { ...t("Machines (as papers write them)", "machines"), blank: "" },
      yes("Finished here (TR)", "finish"), { ...t("Note", "note"), blank: "" },
    ],
  },
];

export const libTable = (id: string): LibTableSpec | undefined => LIB_TABLES.find((s) => s.id === id);

/** A table's group: a planner file, or a factory setting the engine reads (no file). */
export const groupOf = (s: LibTableSpec): LibGroup => s.group ?? (s.file ? "planner" : "settings");
/** The relation a `ref` cell is read through ("dept" of "dept.name"). */
export const relOf = (c: LibColumn): string => c.field.split(".")[0];

/** The tables the planner reads as its library files (GET /api/planning/library). */
export const PLANNER_FILES = LIB_TABLES.filter((s): s is LibTableSpec & { file: string } => s.file !== null);

/** A row as the app keeps it: a field's value (a number, a text or null for a blank cell). The models' thicknesses sit
 *  in `sheetsByThk` (header -> number). */
export type LibRow = Record<string, unknown>;

const DECIMAL = /^-?\d+(\.\d+)?$/;
const NUM = { int: /^-?\d+$/, float: DECIMAL, num: DECIMAL } as const;

/** One cell of the file as the app keeps it; a cell that is not of its kind is an error, never guessed. */
export function readCell(col: LibColumn, raw: string): { value: string | number | boolean | null } | { error: string } {
  if (raw === "") return col.required ? { error: `${col.header} is empty` } : { value: col.blank ?? null };
  if (col.kind === "bool") {
    const v = raw.trim().toLowerCase();
    return v === BOOL_CELLS[0] ? { value: true } : v === BOOL_CELLS[1] ? { value: false } : { error: `${col.header}: "${raw}" is not ${BOOL_CELLS.join(" or ")}` };
  }
  if (col.kind === "text") {
    if (col.oneOf && !col.oneOf.includes(raw)) return { error: `${col.header}: "${raw}" is not one of ${col.oneOf.join(", ")}` };
    return col.pattern && !col.pattern.re.test(raw.trim()) ? { error: `${col.header}: "${raw}" is not ${col.pattern.says}` } : { value: raw };
  }
  if (!NUM[col.kind].test(raw.trim())) return { error: `${col.header}: "${raw}" is not ${col.kind === "int" ? "a whole number" : "a number"}` };
  const v = Number(raw);
  if (col.min !== undefined && v < col.min) return { error: `${col.header}: ${raw} is below ${col.min}` };
  return { value: v };
}

/** A value written back as the file writes it (see `LibCellKind`). A number is written by its own digits (a Decimal
 *  from the database as kept, never through a double), a whole one of a float column with ".0". */
export function writeCell(col: LibColumn, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (col.kind === "bool") return v ? BOOL_CELLS[0] : BOOL_CELLS[1];
  if (col.kind === "text") return String(v);
  const s = String(v);
  if (col.kind === "int") return String(Math.trunc(Number(s)));
  return col.kind === "float" && /^-?\d+$/.test(s) ? `${s}.0` : s;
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

/** A row's cells as the file writes them, in the columns' order (what the screen shows and edits). */
export const cellsOf = (spec: LibTableSpec, row: LibRow): string[] => spec.columns.map((c) => writeCell(c, get(row, c.field)));

/** A row's key as text (null for a table whose rows are their place: its id). */
export const keyOf = (spec: LibTableSpec, row: LibRow): string => String(spec.key ? get(row, spec.key) : row.id);

/** Typed cells read back into a row (the fields the database keeps), or the cells' issues by header. */
export function rowOfCells(spec: LibTableSpec, cells: readonly string[]): { row: LibRow } | { issues: Record<string, string> } {
  const row: LibRow = {}, issues: Record<string, string> = {};
  spec.columns.forEach((c, i) => {
    const got = readCell(c, (cells[i] ?? "").trim());
    if ("error" in got) issues[c.header] = got.error;
    else put(row, c.field, got.value);
  });
  return Object.keys(issues).length ? { issues } : { row };
}

/** The table's rows as the planner's file: the header line, then a line a row, each ending in "\n". */
export function toCsv(spec: LibTableSpec, rows: readonly LibRow[]): string {
  const lines = [spec.columns.map((c) => csvCell(c.header)).join(",")];
  for (const r of rows) lines.push(spec.columns.map((c) => csvCell(writeCell(c, get(r, c.field)))).join(","));
  return lines.join("\n") + "\n";
}

export interface LibIssue { row: number; message: string }

/** The text two rows share when they hold the same values in these fields (a number by its value: 5 and 5.0 are one). */
const sameRowKey = (fields: readonly string[], row: LibRow): string =>
  fields.map((f) => (typeof row[f] === "string" ? row[f] : String(Number(row[f])))).join("\u0000");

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
    const named = spec.key ? [spec.key] : spec.unique;
    if (named) {
      const k = sameRowKey(named, r);
      if (keys.has(k)) issues.push({ row: rowNo, message: `${named.join(" + ")} ${named.map((f) => r[f]).join(" ")} is repeated` });
      keys.add(k);
    }
    rows.push(r);
  });
  return { rows, issues };
}

/** The table's fields as the database keeps them: `ord`, then each column's field (a thickness under `sheetsByThk`). */
export const dbFields = (spec: LibTableSpec): string[] => [...new Set(["ord", ...spec.columns.map((c) => c.field.split(".")[0])])];

/** Rows that point at a model the library does not list (a part or a gap of an unknown BOM; "ALL" names every model). */
export function unknownModels(models: Iterable<string>, rows: readonly LibRow[]): string[] {
  const known = new Set(models);
  return [...new Set(rows.map((r) => String(r.modelId)).filter((m) => m !== "ALL" && !known.has(m)))].sort();
}

/** A BoM's cut parts with their part ids: a part that names one keeps it, a blank one is numbered as the library numbers
 *  them, `<model>-<plan_group>-NNN`, after the highest number its group holds already (`taken`, the ids in use). */
export function numberParts(model: string, parts: readonly { partId: string; planGroup: string }[], taken: Iterable<string>): string[] {
  const used = new Set([...taken, ...parts.map((p) => p.partId).filter(Boolean)]);
  const next = new Map<string, number>();
  for (const id of used) {
    const m = /^(.*)-(\d+)$/.exec(id);
    if (m && m[1].startsWith(`${model}-`)) next.set(m[1], Math.max(next.get(m[1]) ?? 0, Number(m[2])));
  }
  return parts.map((p) => {
    if (p.partId) return p.partId;
    const head = `${model}-${p.planGroup}`;
    let n = next.get(head) ?? 0;
    do n += 1; while (used.has(`${head}-${String(n).padStart(3, "0")}`));
    next.set(head, n);
    const id = `${head}-${String(n).padStart(3, "0")}`;
    used.add(id);
    return id;
  });
}
