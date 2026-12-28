// A paper recorded through the assistant (#1372): one change of its own over the app's card of a paper
// (propose_record_papers). The rows of one paper, its day and shift said once; the photo they were read off by its symbol.

import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import { EXTRA_KINDS } from "@/lib/domain/extraKinds";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";

/** Files of one question (a shift's papers at once, #1419), and the kinds the model can look at. */
export const FILES_MOST = 20;
export const FILE_TYPES = `image/jpeg,image/png,image/webp,image/gif,application/pdf,${XLSX_TYPE}`;
/** A file sent with a question, as it is kept beside it. */
export interface AskFile { id: number; name: string; type: string }
/** An Excel file: the model does not see it, a tool reads it (#1384). */
export const isSheetFile = (f: Pick<AskFile, "type">): boolean => f.type === XLSX_TYPE;

const obj = (properties: Record<string, JsonSchema>, required: string[]): ObjectSchema => ({ type: "object", additionalProperties: false, properties, required });
const str = (description: string, maxLength = 120): JsonSchema => ({ type: "string", description, maxLength });
const count = (description: string): JsonSchema => ({ type: "number", minimum: 0, maximum: 100_000, description });
const ELSEWHERE = {
  date: str("only when the row is of another day than the paper's: year-month-day, or the symbol of a day", 20),
  shift: { type: "string", enum: ["Day", "Night"], description: "only when the row is of another shift than the paper's" } as JsonSchema,
};
const NAMES = {
  mo: str("the order: its symbol, or letter for letter as the paper writes it"),
  sure: { type: "boolean", description: "false when a figure or a code of the row was hard to read or was chosen by you; note says which" } as JsonSchema,
  note: str("one short line, only for what is not in the row", 300),
  record_anyway: { type: "boolean", description: "only after the person said to record a row that was flagged" } as JsonSchema,
  place: { ...obj({ top: { type: "number", minimum: 0, maximum: 1 }, bottom: { type: "number", minimum: 0, maximum: 1 } }, ["top", "bottom"]), description: "where the row stands on the photo held upright, from the top (0) to the foot (1); left out when not sure" } as JsonSchema,
};

export const RECORDS_INPUT: ObjectSchema = obj({
  day: { type: "string", description: "the day the shift began: year-month-day, or the symbol of a day" },
  shift: { type: "string", enum: ["Day", "Night"] },
  paper: { type: "string", description: "the symbol of the photo or PDF the rows were read off, such as P1; left out for typed rows" },
  production: {
    type: "array", maxItems: 60, description: "a row for each line of the paper: machine, part and order", items: obj({
      stage: str("as paper_guide lists it"), machine: str("as paper_guide lists it; always there for Cutting"), part: str("the component, as paper_guide lists it"),
      parts_no: str("the part numbers of the row, such as 1, 3-5", 60), qty: count("the pieces, or whole units, as the paper writes them"),
      bom: str("the model: its symbol, or as the paper writes it"), fg: str("the FG code as the paper writes it"), ...NAMES, ...ELSEWHERE,
    }, ["stage", "part", "qty"]),
  },
  attendance: {
    type: "array", maxItems: 30, description: "a row for each department", items: obj({
      dept: str("as paper_guide lists it"), present: count("people present"), absent: count("people absent"), vacation: count("people on vacation"), rental: count("rented workers"),
      overtime: count("hours of overtime"), leadman: count("leadmen"), note: str("the machine first when the paper is of one machine, then one short line only for what is not in the row", 300), sure: NAMES.sure, place: NAMES.place, record_anyway: NAMES.record_anyway, ...ELSEWHERE,
      replace: { type: "boolean", description: "only after the person said to replace the department's typed figure" },
    }, ["dept", "present"]),
  },
  extra: {
    type: "array", maxItems: 30, description: "work on no plan: cut again, repaired, painted again, made beside the plan, thrown away", items: obj({
      line: { type: "string", enum: [...PRODUCT_LINES] }, stage: str("as paper_guide lists it"), machine: str("as paper_guide lists it"), item: str("what was made, as the paper writes it"),
      qty: count("pieces"), kind: { type: "string", enum: [...EXTRA_KINDS] }, mo: NAMES.mo, note: NAMES.note, place: NAMES.place, record_anyway: NAMES.record_anyway, ...ELSEWHERE,
    }, ["line", "stage", "item", "qty", "kind"]),
  },
}, ["day", "shift"]);

export const ROW_KINDS = ["production", "attendance", "extra"] as const;
export type RowKind = (typeof ROW_KINDS)[number];
type Row = Record<string, unknown>;

/** The card's input: the day and the shift on every row (a file can hold two shifts), the photo by its number, the words it was asked with. */
export function recordsOf(i: Row, photo: number | null, words: string): Row {
  const rows = (k: RowKind) => (Array.isArray(i[k]) ? (i[k] as Row[]) : []).map((r) => ({ ...r, date: r.date ?? i.day, shift: r.shift ?? i.shift }));
  return { ...Object.fromEntries(ROW_KINDS.flatMap((k) => (rows(k).length ? [[k, rows(k)]] : []))), ...(photo ? { photo_file_id: photo } : {}), ...(words ? { source_text: words } : {}) };
}

const NOTE = { key: "note", label: "Note" };
/** Every cell of a row that will be saved, in the order a person puts them right on the card. */
export const EDITS: Readonly<Record<RowKind, readonly { key: string; label: string; number?: true; options?: readonly string[] }[]>> = {
  production: [{ key: "qty", label: "Qty", number: true }, { key: "part", label: "Part" }, { key: "parts_no", label: "Parts #" }, { key: "stage", label: "Stage" }, { key: "machine", label: "Machine" }, { key: "bom", label: "BoM" }, { key: "mo", label: "MO" }, { key: "fg", label: "FG" }, NOTE],
  attendance: [{ key: "present", label: "Present", number: true }, { key: "absent", label: "Absent", number: true }, { key: "vacation", label: "Vacation", number: true }, { key: "rental", label: "Rental", number: true }, { key: "overtime", label: "Overtime hours", number: true }, { key: "leadman", label: "Leadmen", number: true }, { key: "dept", label: "Department" }, NOTE],
  extra: [{ key: "qty", label: "Qty", number: true }, { key: "item", label: "Item" }, { key: "kind", label: "What it was", options: EXTRA_KINDS }, { key: "line", label: "Line", options: PRODUCT_LINES }, { key: "stage", label: "Stage" }, { key: "machine", label: "Machine" }, { key: "mo", label: "MO" }, NOTE],
};

/** A row on the card: its cells, and what asks for a look (none: it is read clearly and is counted). */
export interface RowShown { kind: RowKind; /** Its place among the rows of its kind. */ at: number; cells: Record<string, string>; looks: string[]; /** Why it is held back: it is recorded already (#1419). */ held?: string; /** Its day and shift, when they are not the paper's. */ when?: { day: string; shift: string } }
export interface PaperShown { day: string; shift: string; rows: RowShown[]; /** Where the photo opens. */ photo?: string }
export interface RowEdit { kind: RowKind; at: number; /** The cells as they should stand; none: the row is taken out. */ cells: Record<string, string> | null; /** It was held back, and is recorded all the same. */ back?: boolean }

/** A cell of a row as it is written. */
export const cellText = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

type Beside<T> = Partial<Record<RowKind, readonly T[]>>;
/** The rows as they stand on the card. `said`: what the app's review said of each; `held`: why it is held back. */
export function paperShown(input: Row, said: Beside<readonly string[]>, held: Beside<string | null> = {}): PaperShown | null {
  const first = ROW_KINDS.flatMap((k) => (Array.isArray(input[k]) ? (input[k] as Row[]) : []))[0], day = cellText(first?.date), shift = cellText(first?.shift);
  const rows = ROW_KINDS.flatMap((kind) => (Array.isArray(input[kind]) ? (input[kind] as Row[]) : []).map((r, at): RowShown => ({
    kind, at, cells: Object.fromEntries(EDITS[kind].map(({ key }) => [key, cellText(r[key])])),
    looks: [...(r.sure === false ? [cellText(r.note) || "Hard to read"] : []), ...(said[kind]?.[at] ?? []).filter((w) => r.sure !== false || !/^hard to read/i.test(w))],
    ...(held[kind]?.[at] && { held: held[kind]![at]! }),
    ...((cellText(r.date) !== day || cellText(r.shift) !== shift) && { when: { day: cellText(r.date), shift: cellText(r.shift) } }),
  })));
  return rows.length ? { day, shift, rows } : null;
}

const yesOn = (k: RowKind, r: Row): Row => ({ ...r, record_anyway: true, ...(k === "attendance" && { replace: true }) });
/** The input with the person's yes on every row: a paper that is recorded already, recorded all the same. The review drops
 *  it where nothing was asked. */
export const anyway = (input: Row): Row => ({ ...input, ...Object.fromEntries(ROW_KINDS.flatMap((k) => (Array.isArray(input[k]) ? [[k, (input[k] as Row[]).map((r) => yesOn(k, r))]] : []))) });

/** How a paper stands before its rows are recorded. */
export type PaperIs = "clear" | "look" | "again";
/** `again`: every row of it is recorded already. */
export const paperIs = (p: PaperShown): PaperIs => (p.rows.every((r) => r.held) ? "again" : p.rows.some((r) => !r.held && r.looks.length) ? "look" : "clear");
export const newRows = (p: PaperShown): number => p.rows.filter((r) => !r.held).length;

/** The card's input with one row put right or taken out; a sentence when it cannot be. A row a person set is read clearly. */
export function edited(input: Row, e: RowEdit): Row | string {
  const rows = Array.isArray(input[e.kind]) ? [...(input[e.kind] as Row[])] : [], was = rows[e.at];
  if (!was) return "This row is not on the card any more.";
  if (e.back) rows[e.at] = yesOn(e.kind, was);
  else if (!e.cells) rows.splice(e.at, 1);
  else {
    const now: Row = { ...was };
    delete now.sure;
    for (const { key, label, number } of EDITS[e.kind]) {
      const v = e.cells[key]?.trim();
      if (v === undefined) continue;
      if (!v) { delete now[key]; continue; }
      const n = number ? Number(v.replace(/,/g, "")) : null;
      if (n !== null && (!Number.isFinite(n) || n < 0)) return `${label} is a number.`;
      now[key] = n ?? v;
    }
    // the product went with the order that stood there
    const changed = (key: string) => cellText(now[key]) !== cellText(was[key]);
    if ((changed("bom") || changed("mo")) && !changed("fg")) delete now.fg;
    // another figure is another row: a yes that was given to the one before does not hold
    if (EDITS[e.kind].some(({ key }) => cellText(now[key]) !== cellText(was[key]))) { delete now.record_anyway; delete now.replace; }
    rows[e.at] = now;
  }
  const next: Row = { ...input, [e.kind]: rows };
  if (!rows.length) delete next[e.kind];
  return ROW_KINDS.some((k) => next[k]) ? next : "This is the last row. Discard the change to leave it all.";
}
