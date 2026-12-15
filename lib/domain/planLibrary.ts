// The planning library's tables (ADR 0043, #418): the transformer models (BoMs), their cut parts and gaps, and the fin
// machine's rate by kVA, kept in the app's database. The parts maps link and seed from the cut parts, the papers' words
// read the BoMs, Capacity reads the fin rates. The cutting planner is a separate application with its own copy (ADR 0110):
// nothing here is sent to it. Beside them the factory's settings the engine reads (ADR 0083, #629: once the sheet's Lists
// tab): departments and the papers they send, paper machine names, line targets, components, MTR items, paper BoM
// corrections, routing (#762). One editor, review and Change history for both groups (`groupOf`).
// Each table is described once here: its columns in order, the field each is kept in, and how a cell reads and is
// written. The checks and the screen read these specs.
import { RECORD_STAGES, ROUTING_LINES } from "./rules/routing";
import { SHOP_LINES } from "./lines";

/** How a cell is kept and written back:
 *  - `text`: as typed;
 *  - `int`: a whole number;
 *  - `float`: a number written as pandas writes a float column (a whole number keeps ".0": 3 -> "3.0");
 *  - `num`: a number written as short as it reads (3 -> "3", 0.25 -> "0.25"), the hand-written files' way;
 *  - `bool`: yes / no (a factory setting's tick). */
export type LibCellKind = "text" | "int" | "float" | "num" | "bool";

export interface LibColumn {
  /** The column's header, as the screen and the API name it (the library file's, ADR 0043). */
  header: string;
  /** The field in the app's table ("<relation>.name" for a `ref` cell). */
  field: string;
  kind: LibCellKind;
  /** A cell that must be filled. */
  required?: boolean;
  /** The smallest value a number may take. */
  min?: number;
  /** The only texts the cell may hold (any other is refused). */
  oneOf?: readonly string[];
  /** A blank cell kept as this text (a column that holds no null), not as null. */
  blank?: string;
  /** The cell names a row of another table by its name (`field` = "<relation>.name"): kept as that row's id, in
   *  "<relation>Id". */
  ref?: LibTableId;
}

export type LibTableId = "models" | "parts" | "gaps" | "finRates"
  | "depts" | "deptPapers" | "paperMachines" | "lineTargets" | "components" | "mtrItems" | "bomRoutes" | "routing";

/** The two groups of tables: the BoM tables, and the factory's settings the engine reads (ADR 0083). */
export type LibGroup = "bom" | "settings";

export interface LibTableSpec {
  id: LibTableId;
  title: string;
  /** The BoM tables, or a factory setting the engine reads (`groupOf`). */
  group: LibGroup;
  /** The Prisma model. */
  model: "LibModel" | "LibCutPart" | "LibGap" | "LibFinRate"
    | "PlantDept" | "PlantDeptPaper" | "PaperMachine" | "LineTarget" | "LibComponent" | "LibMtrItem" | "LibBomRoute" | "LibRouting";
  /** The field that keeps the rows' order, a new row last (null: the order they were added in). */
  order: "ord" | "sortOrder" | null;
  /** The field that names a row (null: a row is its place in the file). */
  key: string | null;
  /** The fields that together name a row when no one field does: two rows may not hold the same values in them. */
  unique?: readonly string[];
  /** Read one model (BoM) at a time on the screen: its rows name one (`modelId`). */
  byModel?: boolean;
  /** The field of a `oneOf` column the screen picks the rows by (Routing: its plan line). */
  pickBy?: string;
  columns: readonly LibColumn[];
}

/** A cut part's plan group: the assembly it is cut with (the planner's `parts_source.PLAN_GROUPS`, ADR 0053). */
export const PLAN_GROUPS = ["TN", "TC", "CF", "CB"] as const;

/** The plan lines the factory's settings name (the engine's words: a transformer plan, a meter box plan, the LV
 *  panels' two). */
export const SETTING_LINES = ["TX", "MB", "USS", "PSS"] as const;
/** An MTR item's pair parts (ADR 0108): an HV and an LV cable box make one Cable Box. */
export const MTR_PAIR_PARTS = ["HV", "LV"] as const;
/** A yes / no cell (`bool`), as it is written. */
export const BOOL_CELLS = ["yes", "no"] as const;

const t = (header: string, field: string, required = false): LibColumn => ({ header, field, kind: "text", required });
const yes = (header: string, field: string): LibColumn => ({ header, field, kind: "bool", required: true, oneOf: BOOL_CELLS });
const n = (header: string, field: string, kind: "int" | "float" | "num", required = false, min = 0): LibColumn => ({ header, field, kind, required, min });

export const LIB_TABLES: readonly LibTableSpec[] = [
  {
    // the three columns the build reads (#774): the BoM, its kVA (the fin machine's rate band), its status (the plan's BOM status, release item 7)
    id: "models", title: "Models (BOM)", group: "bom", model: "LibModel", key: "modelId", order: "ord",
    columns: [t("model_id", "modelId", true), n("kva", "kva", "float"), t("status", "status")],
  },
  {
    id: "parts", title: "Cut parts", group: "bom", model: "LibCutPart", order: "ord", key: "partId", byModel: true,
    columns: [
      t("part_id", "partId", true), t("model_id", "modelId", true), { ...t("plan_group", "planGroup", true), oneOf: PLAN_GROUPS }, t("design_code", "designCode"),
      t("assembly", "assembly"), t("part_name", "partName", true), t("size_text", "sizeText"), n("thk_mm", "thkMm", "float"),
      n("L_mm", "lMm", "float"), n("W_mm", "wMm", "float"), n("area_mm2", "areaMm2", "float"), t("material", "material"),
      n("qty_per_assy", "qtyPerAssy", "float", true), n("qty_per_unit", "qtyPerUnit", "float", true), t("kind", "kind"),
      t("machine", "machine"), t("in_cut_set", "inCutSet"), t("source", "source"), t("drawing", "drawing"), t("confidence", "confidence"),
    ],
  },
  {
    id: "gaps", title: "Gaps", group: "bom", model: "LibGap", order: "ord", key: null, byModel: true,
    columns: [
      t("BOM (model)", "modelId", true), t("fb", "fb"), t("assembly", "assembly"), t("issue", "issue", true), t("need", "need"),
      n("sheets_in_ERP", "sheetsInErp", "float"),
    ],
  },
  {
    id: "finRates", title: "Fin machine capacity", group: "bom", model: "LibFinRate", order: "ord", key: "bandId",
    columns: [
      t("band_id", "bandId", true), n("kva_min", "kvaMin", "int", true), n("kva_max_excl", "kvaMaxExcl", "int"),
      { ...n("units_per_day", "unitsPerDay", "int", true), min: 1 }, t("unit", "unit"), t("source", "source"),
      t("confidence", "confidence"), t("notes", "notes"),
    ],
  },
  // the factory's settings the engine reads (ADR 0083)
  {
    id: "depts", title: "Departments", group: "settings", model: "PlantDept", key: null, unique: ["name"], order: "sortOrder",
    columns: [t("Department", "name", true), { ...t("Attendance area", "area"), oneOf: SHOP_LINES, blank: "" }],
  },
  {
    id: "deptPapers", title: "Expected papers", group: "settings", model: "PlantDeptPaper", key: null, unique: ["deptId", "line"], order: "sortOrder",
    columns: [
      { ...t("Department", "dept.name", true), ref: "depts" },
      { ...t("Plan line", "line", true), oneOf: SETTING_LINES }, yes("Day paper", "dayPaper"), yes("Night paper", "nightPaper"),
    ],
  },
  {
    id: "paperMachines", title: "Paper machine names", group: "settings", model: "PaperMachine", key: null, unique: ["name"], order: "sortOrder",
    columns: [t("Machine as papers write it", "name", true)],
  },
  {
    id: "lineTargets", title: "Line targets", group: "settings", model: "LineTarget", key: "line", order: "sortOrder",
    columns: [{ ...t("Plan line", "line", true), oneOf: SETTING_LINES }, n("Units a day", "perDay", "num")],
  },
  {
    id: "components", title: "Components", group: "settings", model: "LibComponent", key: null, unique: ["line", "name"], order: "sortOrder",
    columns: [{ ...t("Plan line", "line", true), oneOf: SETTING_LINES }, t("Component", "name", true), n("Pieces per unit", "perUnit", "num")],
  },
  {
    id: "mtrItems", title: "MTR items", group: "settings", model: "LibMtrItem", key: null, unique: ["item"], order: "sortOrder",
    // ADR 0108: 'Accessory' = no plan component (kept apart from the names not mapped); a pair part (HV, LV …) = the
    // items of one component that make a unit together (an HV + an LV cable box = one Cable Box)
    columns: [t("MTR item", "item", true), t("Component (Accessory = none)", "component", true), { ...t("Pair part (blank = whole)", "setPart"), oneOf: MTR_PAIR_PARTS, blank: "" }],
  },
  {
    id: "bomRoutes", title: "Paper BoM corrections", group: "settings", model: "LibBomRoute", key: null, unique: ["bom", "component", "mo"], order: null,
    columns: [t("BoM on the paper", "bom", true), t("Component", "component", true), t("MO", "mo", true), { ...t("Decided", "decided"), blank: "" }],
  },
  {
    // Routing (#762): the engine reads each component's stages, its finishing stage and its press from here; a paper
    // off its part's route is flagged (lib/domain/rules/routing.ts)
    id: "routing", title: "Routing", group: "settings", model: "LibRouting", key: null, unique: ["line", "component", "partNo", "step"], order: null, pickBy: "line",
    columns: [
      { ...t("Plan line", "line", true), oneOf: ROUTING_LINES }, t("Component", "component", true), n("Parts # (0 = the whole component)", "partNo", "int", true, 0),
      n("Step", "step", "int", true, 1), { ...t("Stage", "stage", true), oneOf: RECORD_STAGES }, { ...t("Machines (as papers write them)", "machines"), blank: "" },
      yes("Finished here (TR)", "finish"), { ...t("Note", "note"), blank: "" },
    ],
  },
];

export const libTable = (id: string): LibTableSpec | undefined => LIB_TABLES.find((s) => s.id === id);

/** A table's group: a BoM table, or a factory setting the engine reads. */
export const groupOf = (s: LibTableSpec): LibGroup => s.group;
/** The relation a `ref` cell is read through ("dept" of "dept.name"). */
export const relOf = (c: LibColumn): string => c.field.split(".")[0];

/** A row as the app keeps it: a field's value (a number, a text or null for a blank cell). */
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
  if (col.kind === "text") return col.oneOf && !col.oneOf.includes(raw) ? { error: `${col.header}: "${raw}" is not one of ${col.oneOf.join(", ")}` } : { value: raw };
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

/** The table's fields as the database keeps them: `ord`, then each column's field (a `ref` cell under its relation). */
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
