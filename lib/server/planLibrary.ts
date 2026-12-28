import "server-only";
import { prisma } from "@/lib/db";
import { componentName } from "@/lib/domain/componentName";
import { UserError } from "@/lib/server/errors";
import {
  cellsOf, groupOf, keyOf, libTable, relOf, rowOfCells,
  type LibCellKind, type LibGroup, type LibRow, type LibTableId, type LibTableSpec,
} from "@/lib/domain/planLibrary";
import type { LibraryChangeInput } from "@/lib/schemas/planLibrary";
import { TEMPORARY_MAP, type GapTab } from "@/lib/domain/gaps";
import { planFgOf, projectOf, projectsOf, twiceNamed, type ProgramRow } from "@/lib/domain/rules/cuttingPrograms";
import { engineTracker, reviewInputsChange } from "./tracking";

// The planning library as the app keeps it (ADR 0043, #418; the planner keeps its own copy, ADR 0110): a table's rows in
// their order, and Setup › Configuration's reads and changes (each reviewed, then confirmed; the audit triggers keep who, when, old and new in Change history). The factory's settings tables (ADR 0083)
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
  LibGap: prisma.libGap as unknown as Delegate,
  PlantDept: prisma.plantDept as unknown as Delegate,
  PlantDeptPaper: prisma.plantDeptPaper as unknown as Delegate,
  Machine: prisma.machine as unknown as Delegate,
  Target: prisma.target as unknown as Delegate,
  LibComponent: prisma.libComponent as unknown as Delegate,
  LibMtrItem: prisma.libMtrItem as unknown as Delegate,
  LibBomRoute: prisma.libBomRoute as unknown as Delegate,
  LibRouting: prisma.libRouting as unknown as Delegate,
  CutProgram: prisma.cutProgram as unknown as Delegate,
  PaperForm: prisma.paperForm as unknown as Delegate,
  PaperFormCode: prisma.paperFormCode as unknown as Delegate,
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

/** A table's rows, in their order. */
export const libraryRows = (spec: LibTableSpec, where: object = {}): Promise<LibRow[]> =>
  DELEGATE[spec.model].findMany({ where, orderBy: ORDER(spec), ...INCLUDE(spec) });

export interface LibraryRowView {
  key: string; version: string; cells: string[];
  /** The row's kept files (a form's PDF and Excel copy), opened from the screen; absent: the table keeps none. */
  files?: { label: string; url: string; name: string; size: number }[];
}
export interface LibraryView {
  table: LibTableId;
  title: string;
  /** The BoM tables, or a factory setting the engine reads. */
  group: LibGroup;
  /** The column that names a row (not changed once the row is there), null: rows are their place. */
  keyHeader: string | null;
  columns: { header: string; kind: LibCellKind; required: boolean; oneOf: readonly string[] | null }[];
  /** The models (BoMs) a gap list may be read by; the one shown. */
  models: string[];
  model: string | null;
  rows: LibraryRowView[];
  /** Rows of this table (all of them, not only the model shown). */
  total: number;
}

/** A table for the screen: the gaps of one model (BoM) or all of them, the rest whole. */
export async function libraryView(table: LibTableId, model: string | null, gap?: Exclude<GapTab, "maps">): Promise<LibraryView> {
  const spec = libTable(table)!;
  if (!spec.byModel) {
    const rows = await libraryRows(spec);
    return viewOf(spec, rows, { models: [], model: null, total: rows.length });
  }
  // the Gaps tab's kept rows (#714): the temporary parts maps
  const where = spec.id === "gaps" && gap ? { issue: { startsWith: TEMPORARY_MAP, mode: "insensitive" } } : {};
  // the models its rows name, and the table's total, from one read
  const counts = await DELEGATE[spec.model].groupBy({ by: ["modelId"], where, _count: { _all: true } });
  const rows = await libraryRows(spec, model ? { ...where, modelId: model } : where);
  const total = counts.reduce((n, c) => n + c._count._all, 0);
  return viewOf(spec, rows, { models: counts.map((c) => c.modelId).sort(), model, total });
}

/** A row's kept files (a form's PDF and Excel copy in the papers' store), as the screen opens them. */
function filesOf(spec: LibTableSpec, r: LibRow): { files?: { label: string; url: string; name: string; size: number }[] } {
  if (!spec.files) return {};
  // named by the row (a form's name and rev, the rev's date left off) rather than the stored file's hash (Beda 16-12)
  const base = (spec.fileName ?? []).map((f) => String(r[f] ?? "").split(" · ")[0].trim()).filter(Boolean).join(" ").replace(/[\\/:*?"<>|]+/g, "-");
  return {
    files: spec.files.flatMap(({ field, label }) => {
      const f = r[field] as { url?: string; name?: string; size?: number } | null;
      if (!f?.url) return [];
      const ext = /\.[a-z0-9]+$/i.exec(f.url)?.[0] ?? "";
      return [{ label, url: f.url, name: base ? `${base}${ext}` : (f.name ?? label), size: f.size ?? 0 }];
    }),
  };
}

function viewOf(spec: LibTableSpec, rows: readonly LibRow[], o: { models: string[]; model: string | null; total: number }): LibraryView {
  const keyCol = spec.columns.find((c) => c.field === spec.key) ?? null;
  return {
    table: spec.id, title: spec.title, group: groupOf(spec), keyHeader: keyCol?.header ?? null,
    columns: spec.columns.map((c) => ({ header: c.header, kind: c.kind, required: !!c.required, oneOf: c.oneOf ?? null })),
    models: o.models, model: o.model,
    rows: rows.map((r) => ({ key: keyOf(spec, r), version: (r.updatedAt as Date).toISOString(), cells: cellsOf(spec, r), ...filesOf(spec, r) })),
    total: o.total,
  };
}

export interface LibraryReview {
  /** What changes, cell by cell (an added row: every filled cell; a deleted row: every cell, to blank). */
  changes: { header: string; from: string; to: string }[];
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
  if (input.cells === null) {
    // a machine with stops stays in the list (its stops name it): it is switched off instead
    if (spec.model === "Machine" && was && (await prisma.machineDowntime.count({ where: { machineId: Number(was.id) } }))) {
      throw new UserError(`${String(was.name)} has machine stops recorded on it: set Active to no instead of deleting it.`, "invalid");
    }
    if (spec.id === "cutPrograms") await checkPrograms(null, was);
    return { spec, d, was, before, after: spec.columns.map(() => ""), row: null };
  }
  if (input.cells.length !== spec.columns.length) throw new UserError("Some of what was sent is not valid: refresh the page and try again.", "invalid");
  const got = rowOfCells(spec, input.cells);
  if ("issues" in got) throw new UserError(BAD_CELLS, "invalid", got.issues);
  const row = got.row, after = cellsOf(spec, row), shown: Record<string, unknown> = { ...row };
  // a cell naming another table's row (a paper's department): kept as that row's id, its name shown
  for (const c of refColumns(spec)) {
    const rel = relOf(c), other = libTable(c.ref!)!, name = String((row[rel] as { name?: unknown } | undefined)?.name ?? "");
    // a blank cell that may be blank (a form with no attendance department): no row named
    if (!name && !c.required) { delete row[rel]; row[`${rel}Id`] = null; shown[`${rel}Id`] = ""; continue; }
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
    // another row holding the same values in the fields that name a row (a department + line)
    const same = await d.findMany({ where: Object.fromEntries(spec.unique.map((f) => [f, row[f]])) });
    if (same.some((r) => r.id !== was?.id)) {
      throw new UserError(`${spec.unique.map((f) => shown[f]).join(" ")} is already in ${spec.title}: change that row instead.`, "invalid");
    }
  }
  if (spec.id === "cutPrograms") await checkPrograms(row, was);
  return { spec, d, was, before, after, row };
}

/** The cutting programs with a row of the list changed, added (`was` null) or taken out (`row` null). */
async function programsAfter(row: LibRow | null, was: LibRow | null): Promise<{ before: ProgramRow[]; after: ProgramRow[] }> {
  const kept = await prisma.cutProgram.findMany(), before = kept as ProgramRow[];
  return { before, after: [...kept.filter((p) => p.id !== was?.id), ...(row ? [row as unknown as ProgramRow] : [])] };
}
/** A cutting program's own rules (ADR 0150): a project written as the plan writes it, a name once in it, and no name taken
 *  away that a recorded paper is written by (its runs would leave the figures, on days gone by too). */
async function checkPrograms(row: LibRow | null, was: LibRow | null): Promise<void> {
  const { after } = await programsAfter(row, was), run = await engineTracker();
  if (row) {
    const twice = twiceNamed(after, String(row.fg)), plan = planFgOf(String(row.fg), (run?.lv ?? []).map((r) => r.fgCode ?? "").filter(Boolean));
    if (twice) throw new UserError(BAD_CELLS, "invalid", { Program: `${twice} is in this project's list already: a paper could not say which of the two ran.` });
    if (plan) throw new UserError(BAD_CELLS, "invalid", { "Project (its FG on the plan)": `The plan writes it ${plan}.` });
  }
  const next = projectsOf(after);
  for (const p of run?.programs ?? []) {
    const now = projectOf(next, p.fg), lost = now ? p.written.filter((w) => !now.named(w).length) : [];
    if (lost.length) throw new UserError(`Papers recorded already are written "${lost.join('", "')}", and no program of ${p.fg} would have that name: their runs would leave the figures. Keep it in "Also written as" of its program.`, "invalid");
  }
}
/** What a change to the list does to the figures, said before it is saved: the project's units and the orders that move. */
async function programsReview(row: LibRow | null, was: LibRow | null): Promise<LibraryReview["changes"]> {
  const { before, after } = await programsAfter(row, was);
  if (!projectsOf(before).size && !projectsOf(after).size) return [];
  const r = await reviewInputsChange(`cut-programs|${JSON.stringify(after)}`, (inp) => ({ settings: { ...inp.settings!, programs: after } }));
  if (!r) return [];
  const cutOf = (mo: string) => r.stages.filter((s) => s.mo === mo && s.stage === "Cutting");
  return [...r.programs.map((p) => ({ header: `Cut units of ${p.fg}`, from: p.before, to: p.after })),
    ...r.moved.slice(0, 6).flatMap((m) => cutOf(m.mo).map((s) => ({ header: `${m.bom ?? ""} ${m.mo}, ${componentName(s.component)} cut`.trim(), from: `${s.was}`, to: `${s.now}` }))),
    ...(r.moved.length > 6 ? [{ header: "More orders move", from: "", to: `${r.moved.length - 6}` }] : [])];
}

/** A row as a change starts from it: its version and its cells in the columns' order (null: not in the table). */
export async function libraryRowOf(table: LibTableId, key: string): Promise<{ version: string; cells: string[] } | null> {
  const spec = libTable(table)!;
  if (!spec.key && !/^\d+$/.test(key)) return null;
  const r = await DELEGATE[spec.model].findUnique({ where: whereOf(spec, key), ...INCLUDE(spec) });
  return r ? { version: (r.updatedAt as Date).toISOString(), cells: cellsOf(spec, r) } : null;
}

/** What a change does, before Confirm. */
export async function reviewLibraryChange(input: LibraryChangeInput): Promise<LibraryReview> {
  const { spec, was, row, before, after } = await check(input);
  const changes = spec.columns.map((c, i) => ({ header: c.header, from: before[i], to: after[i] })).filter((c) => c.from !== c.to);
  if (!changes.length) throw new UserError("Nothing changed.", "invalid");
  return { changes: spec.id === "cutPrograms" ? [...changes, ...(await programsReview(row, was))] : changes };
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
  if (same) {
    if (!(await d.updateMany({ where: same, data: row })).count) throw new UserError(STALE, "stale");
    return { saved: `Saved in ${spec.title}.` };
  }
  const f = spec.order;
  const last = f ? (await d.aggregate({ _max: { [f]: true } }))._max[f] ?? 0 : 0;
  await d.create({ data: { ...row, ...(f ? { [f]: last + 1 } : {}) } });
  return { saved: `Added to ${spec.title}.` };
}

// ---- a form's printable PDF and its Excel copy (Setup › Forms, #1059): kept in the papers' store, set by the API card
// propose_form_file

export interface FormFile { url: string; sha256: string; name: string; size: number }
/** Which of a form's files: its printable PDF (column `file`) or its Excel copy (column `excel`). */
export type FormFileKind = "pdf" | "excel";
const FORM_FILE_FIELD = { pdf: "file", excel: "excel" } as const satisfies Record<FormFileKind, string>;
const FORM_FILE_LABEL: Record<FormFileKind, string> = { pdf: "PDF", excel: "Excel copy" };

/** A form by its name: its version and the files it keeps (null: no such form). */
export async function paperFormOf(name: string): Promise<{ version: string; files: Record<FormFileKind, FormFile | null> } | null> {
  const f = await prisma.paperForm.findUnique({ where: { name }, select: { updatedAt: true, file: true, excel: true } });
  return f ? { version: f.updatedAt.toISOString(), files: { pdf: (f.file as FormFile | null) ?? null, excel: (f.excel as FormFile | null) ?? null } } : null;
}

/** Keeps the form's PDF or Excel copy (the file stored already), while the form is still the one the card was made on. */
export async function savePaperFormFile(name: string, version: string, kind: FormFileKind, file: FormFile): Promise<string> {
  const n = await prisma.paperForm.updateMany({ where: { name, updatedAt: new Date(version) }, data: { [FORM_FILE_FIELD[kind]]: { ...file } } });
  if (!n.count) throw new UserError(STALE, "stale");
  return `The ${FORM_FILE_LABEL[kind]} of ${name} is kept (${file.name}).`;
}
