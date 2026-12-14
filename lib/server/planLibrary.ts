import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/server/errors";
import {
  PLANNER_FILES, cellsOf, keyOf, libTable, relOf, numberParts, rowOfCells, toCsv, unknownModels,
  type LibCellKind, type LibRow, type LibTableId, type LibTableSpec,
} from "@/lib/domain/planLibrary";
import type { LibraryChangeInput, LibraryPartsInput } from "@/lib/schemas/planLibrary";
import { TEMPORARY_MAP, type GapTab } from "@/lib/domain/gaps";

// The planning library as the app keeps it (ADR 0043, #418): a table's rows in the file's order, the tables as the
// planner's files (GET /api/planning/library), and Admin › Planning library's reads and changes (each reviewed, then
// confirmed; the audit triggers keep who, when, old and new in Change history). The factory's settings tables (ADR 0083)
// are read and changed the same way; a change to one moves the engine's inputs stamp (their trigger), so it counts at once.

type Delegate = {
  findMany(a: object): Promise<LibRow[]>;
  findUnique(a: object): Promise<LibRow | null>;
  groupBy(a: object): Promise<{ modelId: string; _count: { _all: number } }[]>;
  aggregate(a: object): Promise<{ _max: Record<string, number | null> }>;
  create(a: object): Promise<unknown>;
  updateMany(a: object): Promise<{ count: number }>;
  deleteMany(a: object): Promise<{ count: number }>;
};
const DELEGATE: Record<LibTableSpec["model"], Delegate> = {
  LibModel: prisma.libModel as unknown as Delegate,
  LibCutPart: prisma.libCutPart as unknown as Delegate,
  LibGap: prisma.libGap as unknown as Delegate,
  LibSheetCutTime: prisma.libSheetCutTime as unknown as Delegate,
  LibLaserCutParam: prisma.libLaserCutParam as unknown as Delegate,
  LibFinRate: prisma.libFinRate as unknown as Delegate,
  LibShape3d: prisma.libShape3d as unknown as Delegate,
  PlantDept: prisma.plantDept as unknown as Delegate,
  PlantDeptPaper: prisma.plantDeptPaper as unknown as Delegate,
  PaperMachine: prisma.paperMachine as unknown as Delegate,
  LineTarget: prisma.lineTarget as unknown as Delegate,
  LibComponent: prisma.libComponent as unknown as Delegate,
  LibMtrItem: prisma.libMtrItem as unknown as Delegate,
  LibBomRoute: prisma.libBomRoute as unknown as Delegate,
  LibRouting: prisma.libRouting as unknown as Delegate,
};
/** A table's rows in its order (a table with none: as they were added; a keyless one ties by id). */
const ORDER = (spec: LibTableSpec) => {
  const f = spec.order;
  return f ? [{ [f]: "asc" }, ...(spec.key ? [] : [{ id: "asc" }])] : [{ [spec.key ?? "id"]: "asc" }];
};
/** The cells that name another table's row (a paper's department), read through their relation's name. */
const refColumns = (spec: LibTableSpec) => spec.columns.filter((c) => c.ref);
const INCLUDE = (spec: LibTableSpec) => {
  const refs = refColumns(spec);
  return refs.length ? { include: Object.fromEntries(refs.map((c) => [relOf(c), { select: { name: true } }])) } : {};
};

/** A table's rows, in the file's order. */
export const libraryRows = (spec: LibTableSpec, where: object = {}): Promise<LibRow[]> =>
  DELEGATE[spec.model].findMany({ where, orderBy: ORDER(spec), ...INCLUDE(spec) });

/** Every planner table as the planner's file: { file: csv text } (the factory's settings have none). */
export async function libraryFiles(): Promise<Record<string, string>> {
  const files = await Promise.all(PLANNER_FILES.map(async (s) => [s.file, toCsv(s, await libraryRows(s))] as const));
  return Object.fromEntries(files);
}

export interface LibraryRowView { key: string; version: string; cells: string[]; unknownModel: boolean }
export interface LibraryView {
  table: LibTableId;
  title: string;
  /** The planner's file; null: a factory setting the engine reads. */
  file: string | null;
  /** The column that names a row (not changed once the row is there), null: rows are their place. */
  keyHeader: string | null;
  columns: { header: string; kind: LibCellKind; required: boolean; oneOf: readonly string[] | null }[];
  /** The models a parts list or a gap list may be read by; the one shown. */
  models: string[];
  model: string | null;
  rows: LibraryRowView[];
  /** Rows of this table (all of them, not only the model shown). */
  total: number;
  /** Parts / gaps naming a model the Models table does not list. */
  unknownModels: string[];
}

/** A table for the screen: a parts list one model at a time (the first model when none is asked), the rest whole. */
export async function libraryView(table: LibTableId, model: string | null, gap?: Exclude<GapTab, "maps">): Promise<LibraryView> {
  const spec = libTable(table)!;
  if (!spec.byModel) {
    const rows = await libraryRows(spec);
    return viewOf(spec, rows, { models: [], model: null, total: rows.length, unknown: [] });
  }
  // the Gaps tab's kept rows split in two (#714): the temporary parts maps, and the rest
  const temporary = { issue: { startsWith: TEMPORARY_MAP, mode: "insensitive" } };
  const where = spec.id !== "gaps" || !gap ? {} : gap === "temporary" ? temporary : { NOT: temporary };
  // the models, and each model's rows in this table (unknown ones, and the table's total, from one read)
  const [models, counts] = await Promise.all([
    prisma.libModel.findMany({ orderBy: { ord: "asc" }, select: { modelId: true } }).then((m) => m.map((x) => x.modelId)),
    DELEGATE[spec.model].groupBy({ by: ["modelId"], where, _count: { _all: true } }),
  ]);
  const unknown = unknownModels(models, counts);
  const shown = model ?? (spec.id === "parts" ? models[0] ?? null : null);
  const rows = await libraryRows(spec, shown ? { ...where, modelId: shown } : where);
  const total = counts.reduce((n, c) => n + c._count._all, 0);
  return viewOf(spec, rows, { models: [...models, ...unknown.filter((m) => !models.includes(m))], model: shown, total, unknown });
}

function viewOf(spec: LibTableSpec, rows: readonly LibRow[], o: { models: string[]; model: string | null; total: number; unknown: string[] }): LibraryView {
  const keyCol = spec.columns.find((c) => c.field === spec.key) ?? null;
  const bad = new Set(o.unknown);
  return {
    table: spec.id, title: spec.title, file: spec.file, keyHeader: keyCol?.header ?? null,
    columns: spec.columns.map((c) => ({ header: c.header, kind: c.kind, required: !!c.required, oneOf: c.oneOf ?? null })),
    models: o.models, model: o.model,
    rows: rows.map((r) => ({ key: keyOf(spec, r), version: (r.updatedAt as Date).toISOString(), cells: cellsOf(spec, r), unknownModel: bad.has(String(r.modelId)) })),
    total: o.total, unknownModels: o.unknown,
  };
}

export interface LibraryReview {
  /** What changes, cell by cell (an added row: every filled cell; a deleted row: every cell, to blank). */
  changes: { header: string; from: string; to: string }[];
  /** Said before Confirm, never refusing: a part or gap of a model the library does not list. */
  warnings: string[];
}

const STALE = "Someone changed this row since you opened it: refresh the page and do it again.";
const BAD_CELLS = "Some cells are not right: see each one.";

const whereOf = (spec: LibTableSpec, key: string) => (spec.key ? { [spec.key]: key } : { id: Number(key) });

/** A change checked against the rules and the row as it is now; refuses with the cells' issues by header. */
async function check(input: LibraryChangeInput) {
  const spec = libTable(input.table)!;
  const d = DELEGATE[spec.model];
  if (input.key === null && input.cells === null) throw new UserError("Pick the row to delete.", "invalid");
  const was = input.key === null ? null : await d.findUnique({ where: whereOf(spec, input.key), ...INCLUDE(spec) });
  if (input.key !== null && !was) throw new UserError("This row is no longer in the library: refresh the page.", "stale");
  if (was && input.version && (was.updatedAt as Date).toISOString() !== input.version) {
    throw new UserError(STALE, "stale");
  }
  const before = was ? cellsOf(spec, was) : spec.columns.map(() => "");
  if (input.cells === null) return { spec, d, was, before, after: spec.columns.map(() => ""), row: null };
  if (input.cells.length !== spec.columns.length) throw new UserError("Some of what was sent is not valid: refresh the page and try again.", "invalid");
  const got = rowOfCells(spec, input.cells);
  if ("issues" in got) throw new UserError(BAD_CELLS, "invalid", got.issues);
  const row = got.row, after = cellsOf(spec, row), shown: Record<string, unknown> = { ...row };
  // a cell naming another table's row (a paper's department): kept as that row's id, its name shown
  for (const c of refColumns(spec)) {
    const rel = relOf(c), other = libTable(c.ref!)!, name = String((row[rel] as { name?: unknown } | undefined)?.name ?? "");
    const found = await DELEGATE[other.model].findUnique({ where: { name }, select: { id: true } });
    if (!found) throw new UserError(BAD_CELLS, "invalid", { [c.header]: `${name} is not in ${other.title}: add it there first.` });
    delete row[rel];
    row[`${rel}Id`] = found.id;
    shown[`${rel}Id`] = name;
  }
  if (spec.key && was && String(row[spec.key]) !== input.key) {
    throw new UserError(`The ${spec.columns.find((c) => c.field === spec.key)!.header} names the row and is not changed: add a new row instead.`, "invalid");
  }
  if (spec.key && !was && (await d.findUnique({ where: whereOf(spec, String(row[spec.key])) }))) {
    throw new UserError(`${row[spec.key]} is already in ${spec.title}.`, "invalid");
  }
  if (spec.unique) {
    // another row holding the same values in the fields that name a row (a laser + material + thickness)
    const same = await d.findMany({ where: Object.fromEntries(spec.unique.map((f) => [f, row[f]])) });
    if (same.some((r) => r.id !== was?.id)) {
      throw new UserError(`${spec.unique.map((f) => shown[f]).join(" ")} is already in ${spec.title}: change that row instead.`, "invalid");
    }
  }
  return { spec, d, was, before, after, row };
}

const warningsOf = async (spec: LibTableSpec, row: LibRow | null): Promise<string[]> => {
  if (row && spec.machineField) {
    const code = String(row[spec.machineField]);
    const machine = await prisma.machine.findFirst({ where: { planCode: code }, select: { id: true } });
    return machine ? [] : [`${code} is not a machine's plan code in Plant setup: the planner reads these parameters for no machine until it is.`];
  }
  if (!row || !spec.byModel || row.modelId === "ALL") return [];
  const known = await prisma.libModel.findUnique({ where: { modelId: String(row.modelId) }, select: { modelId: true } });
  return known ? [] : [`${row.modelId} is not in Models (BOM): the planner plans no order of it until it is.`];
};

/** A row as a change starts from it: its version and its cells in the columns' order (null: not in the table). */
export async function libraryRowOf(table: LibTableId, key: string): Promise<{ version: string; cells: string[] } | null> {
  const spec = libTable(table)!;
  if (!spec.key && !/^\d+$/.test(key)) return null;
  const r = await DELEGATE[spec.model].findUnique({ where: whereOf(spec, key), ...INCLUDE(spec) });
  return r ? { version: (r.updatedAt as Date).toISOString(), cells: cellsOf(spec, r) } : null;
}

/** What a change does, before Confirm. */
export async function reviewLibraryChange(input: LibraryChangeInput): Promise<LibraryReview> {
  const { spec, before, after, row } = await check(input);
  const changes = spec.columns.map((c, i) => ({ header: c.header, from: before[i], to: after[i] })).filter((c) => c.from !== c.to);
  if (!changes.length) throw new UserError("Nothing changed.", "invalid");
  return { changes, warnings: await warningsOf(spec, row) };
}

/** The change saved (the audit trigger keeps it in Change history, by the person asking). A changed or deleted row is
 *  written only while it is still the row checked (its updatedAt), so a change in between is refused, not overwritten. */
export async function saveLibraryChange(input: LibraryChangeInput): Promise<{ saved: string }> {
  const { spec, d, was, row } = await check(input);
  const same = was && { ...whereOf(spec, input.key!), updatedAt: was.updatedAt };
  if (!row) {
    if (!same) throw new UserError("Pick the row to delete.", "invalid");
    if (!(await d.deleteMany({ where: same })).count) throw new UserError(STALE, "stale");
    return { saved: `Deleted from ${spec.title}.` };
  }
  const data = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === null && k === "sheetsByThk" ? {} : v]));
  if (same) {
    if (!(await d.updateMany({ where: same, data })).count) throw new UserError(STALE, "stale");
    return { saved: `Saved in ${spec.title}.` };
  }
  const f = spec.order;
  const last = f ? (await d.aggregate({ _max: { [f]: true } }))._max[f] ?? 0 : 0;
  await d.create({ data: { ...data, ...(f ? { [f]: last + 1 } : {}) } });
  return { saved: `Added to ${spec.title}.` };
}

// ---------------------------------------------------------------- a BoM's cut parts at once (ADR 0075)

export interface LibraryPartsReview {
  model: string;
  /** The parts as they will be kept: their cells in the columns' order, numbered. */
  rows: string[][];
  /** The BoM's parts in the library now (replace: all of them go). */
  had: number;
  warnings: string[];
  /** The BoM's parts as read (ids and versions): the save runs only while they still read so. */
  sig: string;
}

const PARTS = () => libTable("parts")!;
const sigOf = (rows: readonly LibRow[]) => rows.map((r) => `${r.partId}@${(r.updatedAt as Date).toISOString()}`).join("|");
const MAX_ISSUES = 30;

/** Every part checked as Admin › Planning library checks a row; refuses with each row's issues (by its part / row). */
async function checkParts(input: LibraryPartsInput, db: Prisma.TransactionClient = prisma) {
  const spec = PARTS();
  const model = input.model.trim();
  const col = (field: string) => spec.columns.findIndex((c) => c.field === field);
  const [idAt, modelAt, groupAt] = [col("partId"), col("modelId"), col("planGroup")];
  const issues: string[] = [];
  const cells = input.rows.map((r, i) => {
    if (r.length !== spec.columns.length) issues.push(`Row ${i + 1}: ${r.length} cells, the parts list has ${spec.columns.length} columns.`);
    const c = spec.columns.map((_, j) => (r[j] ?? "").trim());
    if (!c[modelAt]) c[modelAt] = model;
    else if (c[modelAt] !== model) issues.push(`Row ${i + 1}: model_id ${c[modelAt]} is not ${model}.`);
    return c;
  });
  const had: LibRow[] = await db.libCutPart.findMany({ where: { modelId: model }, orderBy: [{ ord: "asc" }] });
  const mine = new Set(had.map((r) => String(r.partId)));
  const ids = numberParts(model, cells.map((c) => ({ partId: c[idAt], planGroup: c[groupAt] })), input.mode === "add" ? mine : []);
  cells.forEach((c, i) => { c[idAt] = ids[i]; });
  const seen = new Set<string>();
  const rows: LibRow[] = [];
  cells.forEach((c, i) => {
    const got = rowOfCells(spec, c);
    if ("issues" in got) issues.push(`${c[idAt] || `Row ${i + 1}`}: ${Object.values(got.issues).join("; ")}`);
    else rows.push(got.row);
    if (seen.has(ids[i])) issues.push(`${ids[i]} is twice in the parts sent.`);
    seen.add(ids[i]);
  });
  // an id another BoM holds, or (adding) one this BoM holds already
  const taken = await db.libCutPart.findMany({ where: { partId: { in: ids } }, select: { partId: true, modelId: true } });
  for (const t of taken) {
    if (t.modelId !== model) issues.push(`${t.partId} is already a part of ${t.modelId}.`);
    else if (input.mode === "add") issues.push(`${t.partId} is already a part of ${model}: change that row instead, or put the whole list in place.`);
  }
  if (issues.length) {
    const more = issues.length > MAX_ISSUES ? ` … and ${issues.length - MAX_ISSUES} more.` : "";
    throw new UserError(`Some parts are not right: ${issues.slice(0, MAX_ISSUES).join(" ")}${more}`, "invalid");
  }
  return { spec, model, rows, cells, had };
}

/** What a BoM's parts list does, before Confirm. */
export async function reviewLibraryParts(input: LibraryPartsInput): Promise<LibraryPartsReview> {
  const { model, cells, had } = await checkParts(input);
  const known = await prisma.libModel.findUnique({ where: { modelId: model }, select: { modelId: true } });
  const warnings = [
    ...(known ? [] : [`${model} is not in Models (BOM): the planner plans no order of it until it is.`]),
    ...(input.mode === "replace" && had.length ? [`The ${had.length} parts ${model} has now are taken out and these put in their place.`] : []),
  ];
  return { model, rows: cells, had: had.length, warnings, sig: sigOf(had) };
}

/** The parts saved in one go (the audit triggers keep every row in Change history, by the person asking), only while
 *  the BoM's parts read as reviewed (`sig`); added after the library's last row. */
export async function saveLibraryParts(input: LibraryPartsInput, sig: string): Promise<{ saved: string }> {
  return prisma.$transaction(async (tx) => {
    // one save of a BoM's parts at a time: a second waits, then finds them changed (even a BoM with none yet)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lib-parts:${input.model.trim()}`}))`;
    const { model, rows, had } = await checkParts(input, tx);
    if (sigOf(had) !== sig) throw new UserError(`${model}'s parts changed since they were reviewed: review them again.`, "stale");
    if (input.mode === "replace") await tx.libCutPart.deleteMany({ where: { modelId: model } });
    const ord = ((await tx.libCutPart.aggregate({ _max: { ord: true } }))._max.ord ?? 0) + 1;
    await tx.libCutPart.createMany({ data: rows.map((r, i) => ({ ...r, ord: ord + i })) as Prisma.LibCutPartCreateManyInput[] });
    return { saved: `${rows.length} cut parts of ${model} ${input.mode === "replace" ? `put in place of its ${had.length}` : "added"} in the Planning library.` };
  });
}
