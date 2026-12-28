// The planning library's tables (ADR 0043, #418): the gaps the BoMs still have (the temporary parts maps among them),
// kept in the app's database. The models and their cut parts left the app 15-12 (#848: the parts maps are the one
// parts list; the cutting planner keeps its own copy, ADR 0110). Beside them the factory's settings the engine reads (ADR 0083, #629: once the sheet's Lists
// tab): departments and the papers they send, the machines (the one list, ADR 0114), dated targets (ADR 0123), components, MTR items, paper BoM
// corrections, routing (#762). One editor, review and Change history for both groups (`groupOf`).
// Each table is described once here: its columns in order, the field each is kept in, and how a cell reads and is
// written. The checks and the screen read these specs.
import { LV_PANELS, RECORD_STAGES, ROUTING_LINES } from "./rules/routing";
import { SHOP_LINES } from "./lines";
import { LIB_GROUP, type LibGroup, type LibTableId } from "./libGroups";
import { ROSTER_DEPTS } from "./shifts";

/** How a cell is kept and written back:
 *  - `text`: as typed;
 *  - `int`: a whole number;
 *  - `float`: a number written as pandas writes a float column (a whole number keeps ".0": 3 -> "3.0");
 *  - `num`: a number written as short as it reads (3 -> "3", 0.25 -> "0.25"), the hand-written files' way;
 *  - `bool`: yes / no (a factory setting's tick);
 *  - `date`: a day, kept as "YYYY-MM-DD" (typed so, or as dd-mm-yyyy / dd/mm/yyyy). */
export type LibCellKind = "text" | "int" | "float" | "num" | "bool" | "date";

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

export type { LibGroup, LibTableId } from "./libGroups";

export interface LibTableSpec {
  id: LibTableId;
  title: string;
  /** The Prisma model. */
  model: "LibGap"
    | "PlantDept" | "PlantDeptPaper" | "Machine" | "Target" | "LibComponent" | "LibMtrItem" | "LibBomRoute" | "LibRouting" | "CutProgram"
    | "PaperForm" | "PaperFormCode";
  /** The field that keeps the rows' order, a new row last (null: the order they were added in). */
  order: "ord" | "sortOrder" | null;
  /** The field that names a row (null: a row is its place in the file). */
  key: string | null;
  /** The fields that together name a row when no one field does: two rows may not hold the same values in them. */
  unique?: readonly string[];
  /** Read one model (BoM) at a time on the screen: its rows name one (`modelId`). */
  byModel?: boolean;
  /** The field of a column the screen picks the rows by (Routing: its plan line; Form codes: the form). */
  pickBy?: string;
  /** The fields holding kept files ({ url, sha256, name, size } in the papers' store), each opened from the screen by its
   *  label (a form's PDF and its Excel copy). */
  files?: readonly { field: string; label: string }[];
  /** The columns the table's list shows (by field; the rest in the row's panel, Setup › Forms, Beda 16-12); absent: all. */
  shown?: readonly string[];
  /** Another table whose rows are this row's content, shown and edited in the row's panel (a form's codes), picked by
   *  that table's column `by` = this row's first cell. */
  content?: { table: LibTableId; by: string };
  /** The fields a kept file is named by when opened or downloaded (a form: its name and rev, "MB painting rev 3.xlsx"). */
  fileName?: readonly string[];
  columns: readonly LibColumn[];
}

/** The plan lines the factory's settings name (the engine's words: a transformer plan, a meter box plan, the LV
 *  panels' two). */
export const SETTING_LINES = ["TX", "MB", ...LV_PANELS] as const;
/** An MTR item's pair parts (ADR 0108): an HV and an LV cable box make one Cable Box. */
export const MTR_PAIR_PARTS = ["HV", "LV"] as const;
/** A Cut machine's work centre, as the shift log counts its stops (`machineWorkCentre`). */
export const MACHINE_CENTRES = ["Cutting", "Bending", "Fins"] as const;
/** A paper form's line: the app's three product lines (TR, LV, MB). */
export const FORM_LINES = ["TR", "LV", "MB", "All"] as const;
/** A yes / no cell (`bool`), as it is written. */
export const BOOL_CELLS = ["yes", "no"] as const;

const t = (header: string, field: string, required = false): LibColumn => ({ header, field, kind: "text", required });
const d = (header: string, field: string): LibColumn => ({ header, field, kind: "date" });
const yes = (header: string, field: string): LibColumn => ({ header, field, kind: "bool", required: true, oneOf: BOOL_CELLS });
const n = (header: string, field: string, kind: "int" | "float" | "num", required = false, min = 0): LibColumn => ({ header, field, kind, required, min });

export const LIB_TABLES: readonly LibTableSpec[] = [
  {
    id: "gaps", title: "Gaps", model: "LibGap", order: "ord", key: null, byModel: true,
    columns: [
      t("BOM (model)", "modelId", true), t("fb", "fb"), t("assembly", "assembly"), t("issue", "issue", true), t("need", "need"),
      n("sheets_in_ERP", "sheetsInErp", "float"),
    ],
  },
  // the factory's settings the engine reads (ADR 0083)
  {
    id: "depts", title: "Departments", model: "PlantDept", key: null, unique: ["name"], order: "sortOrder",
    columns: [t("Department", "name", true), { ...t("Attendance area", "area"), oneOf: SHOP_LINES, blank: "" }],
  },
  {
    id: "deptPapers", title: "Expected papers", model: "PlantDeptPaper", key: null, unique: ["deptId", "line"], order: "sortOrder",
    columns: [
      { ...t("Department", "dept.name", true), ref: "depts" },
      { ...t("Plan line", "line", true), oneOf: SETTING_LINES }, yes("Day paper", "dayPaper"), yes("Night paper", "nightPaper"),
    ],
  },
  {
    // the plant's one machine list (ADR 0114, #850): the name papers write is the name stops are recorded on; a row with
    // stops is switched off (Active = no), not deleted
    id: "machines", title: "Machines", model: "Machine", key: null, unique: ["name"], order: "sortOrder",
    columns: [
      t("Machine as papers write it", "name", true), t("Asset code", "code"),
      { ...t("Department (stops)", "dept", true), oneOf: ROSTER_DEPTS }, { ...t("Work centre (a Cut machine)", "center"), oneOf: MACHINE_CENTRES, blank: "" },
      yes("Active", "active"),
    ],
  },
  {
    // targets a day (#1011, ADR 0123): a line's, or a stage's / component's / machine's own (blank = any), valid from a
    // day to a day (blank = no bound); the most specific row valid on a day judges it (lib/domain/rules/targets.ts)
    id: "targets", title: "Targets", model: "Target", key: null, unique: ["line", "stage", "component", "machine", "fromDay"], order: "sortOrder",
    columns: [
      { ...t("Plan line", "line", true), oneOf: SETTING_LINES }, { ...t("Stage (blank = any)", "stage"), oneOf: RECORD_STAGES, blank: "" },
      { ...t("Component (blank = any)", "component"), blank: "" }, { ...t("Machine (blank = any)", "machine"), blank: "" },
      n("Target a day", "perDay", "num"), { ...d("From (blank = always)", "fromDay"), blank: "" }, { ...d("To (blank = open)", "toDay"), blank: "" },
      { ...t("Note", "note"), blank: "" },
    ],
  },
  {
    id: "components", title: "Components", model: "LibComponent", key: null, unique: ["line", "name"], order: "sortOrder",
    columns: [{ ...t("Plan line", "line", true), oneOf: SETTING_LINES }, t("Component", "name", true), n("Pieces per unit", "perUnit", "num")],
  },
  {
    id: "mtrItems", title: "MTR items", model: "LibMtrItem", key: null, unique: ["item"], order: "sortOrder",
    // ADR 0108: 'Accessory' = no plan component (kept apart from the names not mapped); a pair part (HV, LV …) = the
    // items of one component that make a unit together (an HV + an LV cable box = one Cable Box)
    columns: [t("MTR item", "item", true), t("Component (Accessory = none)", "component", true), { ...t("Pair part (blank = whole)", "setPart"), oneOf: MTR_PAIR_PARTS, blank: "" }],
  },
  {
    id: "bomRoutes", title: "Paper BoM corrections", model: "LibBomRoute", key: null, unique: ["bom", "component", "mo"], order: null,
    columns: [t("BoM on the paper", "bom", true), t("Component", "component", true), t("MO", "mo", true), { ...t("Decided", "decided"), blank: "" }],
  },
  {
    // Routing (#762): the engine reads each component's stages, its finishing stage and its press from here; a paper
    // off its part's route is flagged (lib/domain/rules/routing.ts)
    id: "routing", title: "Routing", model: "LibRouting", key: null, unique: ["line", "component", "partNo", "step"], order: null, pickBy: "line",
    columns: [
      { ...t("Plan line", "line", true), oneOf: ROUTING_LINES }, t("Component", "component", true), n("Parts # (0 = the whole component)", "partNo", "int", true, 0),
      n("Step", "step", "int", true, 1), { ...t("Stage", "stage", true), oneOf: RECORD_STAGES }, { ...t("Machines (as papers write them)", "machines"), blank: "" },
      yes("Finished here (TR)", "finish"), { ...d("Counts from (MB: this step closes welding; TR Shot Blasting: a unit waits for it)", "closesFrom"), blank: "" }, { ...t("Note", "note"), blank: "" },
    ],
  },
  {
    // the nesting programs that cut one unit of a panel's project, each run once: its Cutting units come from their runs
    // from the day named on (ADR 0150, lib/domain/rules/cuttingPrograms.ts)
    id: "cutPrograms", title: "Cutting programs", model: "CutProgram", key: null, unique: ["fg", "no"], order: null, pickBy: "fg",
    columns: [
      t("Project (its FG on the plan)", "fg", true), n("No.", "no", "int", true, 1), t("Program", "name", true), { ...t("Also written as (a comma between names)", "also"), blank: "" },
      n("Sheet (mm)", "thickness", "num"), n("Minutes a run", "minutes", "num"), { ...t("Machine", "machine"), blank: "" }, { ...d("Counts from (blank until the list is whole)", "fromDay"), blank: "" },
    ],
  },
  // Setup › Forms (#1059, Beda 16-12): the printed papers and what each code on them counts as, the one map Hermes and
  // Claude read papers by; a form's PDF and Excel copy are kept by the API card propose_form_file
  {
    id: "forms", title: "Forms", model: "PaperForm", key: null, unique: ["name"], order: "sortOrder", files: [{ field: "file", label: "PDF" }, { field: "excel", label: "Excel" }], fileName: ["name", "rev"],
    shown: ["name", "line", "rev"], content: { table: "formCodes", by: "form.name" },
    columns: [
      t("Form", "name", true), { ...t("Line", "line", true), oneOf: FORM_LINES }, { ...t("Department (attendance)", "dept.name"), ref: "depts" },
      { ...t("Stage (blank = by code)", "stage"), oneOf: RECORD_STAGES, blank: "" }, { ...t("Machines (as papers write them)", "machines"), blank: "" },
      { ...t("Rev", "rev"), blank: "" }, { ...t("Qty columns", "columns"), blank: "" }, yes("Active", "active"), { ...t("Note", "note"), blank: "" },
    ],
  },
  {
    id: "formCodes", title: "Form codes", model: "PaperFormCode", key: null, unique: ["formId", "code", "name", "fg"], order: "sortOrder", pickBy: "form.name",
    columns: [
      { ...t("Form", "form.name", true), ref: "forms" }, t("Code on the paper", "code", true), { ...t("Name", "name"), blank: "" },
      { ...t("Plan line", "line", true), oneOf: SETTING_LINES }, { ...t("Component", "component"), blank: "" },
      n("Parts # (0 = whole units)", "partNo", "int", true, 0), { ...t("Stage (blank = the form's)", "stage"), oneOf: RECORD_STAGES, blank: "" },
      { ...t("FG (blank = as written)", "fg"), blank: "" }, { ...t("Note", "note"), blank: "" },
    ],
  },
];

export const libTable = (id: string): LibTableSpec | undefined => LIB_TABLES.find((s) => s.id === id);

/** A table's group: a BoM table, or a factory setting the engine reads. */
export const groupOf = (s: LibTableSpec): LibGroup => LIB_GROUP[s.id];
/** The relation a `ref` cell is read through ("dept" of "dept.name"). */
export const relOf = (c: LibColumn): string => c.field.split(".")[0];

/** A row as the app keeps it: a field's value (a number, a text or null for a blank cell). */
export type LibRow = Record<string, unknown>;

const DECIMAL = /^-?\d+(\.\d+)?$/;
const NUM = { int: /^-?\d+$/, float: DECIMAL, num: DECIMAL } as const;

/** A typed day as "YYYY-MM-DD" (also read from dd-mm-yyyy or dd/mm/yyyy), or null when it is no real day. */
function dayOfCell(raw: string): string | null {
  const s = raw.trim(), iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s), dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  const [y, m, dd] = iso ? [+iso[1], +iso[2], +iso[3]] : dmy ? [+dmy[3], +dmy[2], +dmy[1]] : [0, 0, 0];
  const at = new Date(Date.UTC(y, m - 1, dd));
  return y && at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === dd ? at.toISOString().slice(0, 10) : null;
}

/** One cell of the file as the app keeps it; a cell that is not of its kind is an error, never guessed. */
export function readCell(col: LibColumn, raw: string): { value: string | number | boolean | null } | { error: string } {
  if (raw === "") return col.required ? { error: `${col.header} is empty` } : { value: col.blank ?? null };
  if (col.kind === "bool") {
    const v = raw.trim().toLowerCase();
    return v === BOOL_CELLS[0] ? { value: true } : v === BOOL_CELLS[1] ? { value: false } : { error: `${col.header}: "${raw}" is not ${BOOL_CELLS.join(" or ")}` };
  }
  if (col.kind === "date") { const v = dayOfCell(raw); return v ? { value: v } : { error: `${col.header}: "${raw}" is not a day (YYYY-MM-DD)` }; }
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
  if (col.kind === "text" || col.kind === "date") return String(v);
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
