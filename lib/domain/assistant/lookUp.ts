// The one general read of the assistant (#1384, Beda's yes of 27-12 to any production data): a question written as one
// SELECT over the tables of production, worked out by the database itself under the read-only login. What it may name is
// a list of its own here, not what that login can reach; the names go into it and come back out as symbols.

import { blockedTableIn, sqlCode } from "@/lib/domain/ai";
import type { Format } from "@/lib/domain/reports/spec";
import { isEmpty } from "@/lib/domain/reports/template";
import { Refused } from "./ask";
import type { Ledger, NameLetter } from "./ledger";
import type { Names } from "./names";
import { HIDDEN } from "./sets";

/** The tables it may read, each with what the model has to know of it. A new one is closed until it stands here. */
export const LOOK_TABLES: Readonly<Record<string, string>> = {
  FactStage: `an order x component x stage AS OF each recorded day: day, line (TR LV MB), month, mo, soi, fg, bom, status (In Progress, Delayed, Completed, Cancelled), planned, "orderDone", achievement, component, stage, plan, done, left, "nextUnit" (all of these stand anew on every day: read them for one day, never add them over days), "madeDay", "madeNight" (made on that day alone: these add over days)`,
  FactPart: `the same by part of a component: day, line, month, mo, fg, status, component, stage, "partsNo", part, key, "perUnit", needed, done, left, next, missing, loose (pieces, as of the day)`,
  FactPaper: `each row of the recorded papers, once for each order it was placed on: day, "logRow" (the row's number in the records: one row is one "logRow"), "rowNo", shift (Day Night), stage, "paperStage", machine, line, "moWritten", fg, bom, "partsNo", part, qty (the whole row's quantity in pieces, the same on each of its lines: never add it without DISTINCT ON ("logRow")), pieces (what this line placed), "check", counted, mo (where it was placed, '' when nowhere), units`,
  FactDept: `the Daily Report's figures: day, shift ('' the whole day, 'Day', 'Night'), "group" (${["TX", "LV", "MB"].join(" ")}), dept, stage, component, label, units, pieces, counted, target, achieved, "overDay", "overNight"`,
  FactMachine: `the pieces of a machine: day, shift, stage, machine, line, "fgBom", mo, part, "dayPcs", "nightPcs"`,
  FactAttendance: `heads: day, shift, area (TR LV), dept, total, present, absent, vacation, rental, overtime, leadman`,
  FactShift: `a day's totals: day, shift, machines, entries, issues, supplied, present, "presentTR", "presentLV", absent`,
  FactShiftStage: `pieces of a stage: day, shift, stage, pieces, "dayPieces", "nightPieces"`,
  FactDay: `the recorded days: day`,
  MachineDowntime: `machine stops: id, date (a timestamp: date::date is the day), "machineId", "customName", "customDept", "startTime", "endTime", "isOpen", "endDate", hours, "reasonCode", shift`,
  Machine: `the machines: id, name, code, dept, center, active`,
  DeptAsk: `what was asked of a department: id, line, mo, bom, part, station, qty, "doneAt", "askedOn", due, ended`,
  Target: `targets a day: line, stage, component, machine, "perDay", "fromDay", "toDay" (texts, '' = open)`,
  Settings: `one row: "offDays", "shiftShortH", "shiftLongH", "overtimeH"`,
  PlantDept: `the departments: id, name, area`,
  PlantDeptPaper: `the papers a department owes: "deptId", line, "dayPaper", "nightPaper"`,
  LibComponent: `the components of a line: line, name, "perUnit"`,
  LibRouting: `the route of a component: line, component, "partNo", step, stage, machines, finish`,
  LibMtrItem: `what an item sent out counts as: ${["item", "component", '"setPart"'].join(", ")}`,
  PaperForm: `the printed papers: id, name, line, stage, machines, rev, columns, active`,
  PaperFormCode: `the codes on them: "formId", code, name, line, component, "partNo", stage, fg`,
};
/** Words typed by people and who typed them, and files: in no table of these. */
const CLOSED = ["note", "reason", "recordedBy", "createdBy", "endedBy", "endReason", "words", "decided", "file", "excel", "noOrder"];
/** They give a row whole, a table's insides, or a name in pieces that no list knows again. */
const NEVER = /\b(?:row_to_json|to_jsonb?|jsonb?_\w+|array_to_json|xml\w*|left|right|substr|substring|split_part|overlay|reverse|translate|replace|regexp_\w+|string_to_\w+|encode|decode|md5|sha\d+|ascii|format|convert\w*|current_setting|version|quote_\w+)\s*\(|\b(?:pg_\w+|information_schema|_prisma\w*|current_user|session_user)\b/i;
/** What follows a table and is no short name of it. */
const NOT_SHORT = "on|where|join|left|right|inner|cross|full|group|order|limit|using|union|natural|having|window|except|intersect|offset|fetch";

/** Rows the model is shown, rows a made file takes, letters of a query. */
export const LOOK_ROWS = 60, SHEET_ROWS = 2000, LOOK_LONG = 6000;

/** The query with the real names and figures in the place of the symbols. `raws`: a model's name as the tables have it. */
export function lookSql(sql: string, ledger: Ledger, raws: (model: string) => readonly string[], others: readonly string[]): string {
  if (/--|\/\*|\$\w*\$|\bE'/i.test(sql)) throw new Refused("Write the query without comments and without escaped texts.");
  const code = sqlCode(sql);
  const closed = blockedTableIn(sql, others);
  if (closed) throw new Refused(`"${closed}" cannot be read. The tables are: ${Object.keys(LOOK_TABLES).join(", ")}.`);
  const never = NEVER.exec(code);
  if (never) throw new Refused(`"${never[0]}" is not used here. Give the columns as they are.`);
  if (/(\bselect|\bdistinct|\ball|,|\.)\s*\*/i.test(code)) throw new Refused("Name the columns you want in place of *.");
  // a figure of the model's own among the columns would come back as one of the records
  const own = /(?:\bselect(?:\s+distinct)?|,)\s*\(?\s*-?\d+(?:\.\d+)?\s*\)?(?:::\w+)?\s*(?:as\s+)?"?[a-z_]\w*"?\s*(?=,|\bfrom\b|\bunion\b|\)|$)/i.exec(code);
  if (own) throw new Refused("A column holds a number of your own. Give figures of the records alone.");
  const word = CLOSED.find((w) => new RegExp(`"${w}"|(?<![\\w"])${w.toLowerCase()}(?![\\w"])`).test(code));
  if (word) throw new Refused(`"${word}" holds words people typed and is not read here, nor used as a name.`);
  // a table's own name or its short one, alone, is its row whole with every closed column in it
  const shorts = [...code.matchAll(new RegExp(`"(\\w+)"\\s+(?:as\\s+)?(?!(?:${NOT_SHORT})\\b)"?([a-z]\\w*)"?`, "gi"))].filter((m) => LOOK_TABLES[m[1]]).map((m) => m[2]);
  for (const short of new Set(shorts)) {
    const alone = [...code.matchAll(new RegExp(`(?<![\\w".])"?${short}"?(?![\\w"])(?!\\s*\\.)`, "gi"))].length;
    if (alone > shorts.filter((x) => x === short).length) throw new Refused(`"${short}" is the short name of a table and stands alone, which is a row whole. Name its columns, and use no other thing by that name.`);
  }
  // a symbol stands for its name inside a text, and for its figure anywhere
  let out = sql.replace(/(?:\s*((?<![<>])=|<>|!=))?(\s*)'\s*\[{0,2}\s*([a-zA-Z]{1,2}\d+)\s*\]{0,2}\s*'/g, (as, op: string | undefined, gap: string, s: string) => {
    const name = ledger.nameOf(s), f = name ? null : ledger.figureOf(s);
    if (f) return `${op ? ` ${op}` : ""}${gap}${quoted(String(f.v))}`;
    if (!name) return as;
    const all = (name.k === "B" ? raws(name.label) : [name.label]).map(quoted).join(", ");
    return op ? ` ${op === "=" ? "IN" : "NOT IN"} (${all})` : `${gap}${all}`;
  });
  out = out.replace(/\[\[\s*(a\d+)\s*\]\]/g, (as, s: string) => {
    const f = ledger.figureOf(s);
    return !f ? as : typeof f.v === "number" ? String(f.v) : quoted(String(f.v));
  });
  if (out.includes("[[")) throw new Refused("The query holds a symbol that was never given.");
  return out;
}
const quoted = (s: string): string => `'${s.replace(/'/g, "''")}'`;

/** The days a query names, for them to be worked out anew before it runs; none: null. */
export function daysOf(sql: string): { from: string; to: string } | null {
  const days = [...sql.matchAll(/'(\d{4}-\d{2}-\d{2})'/g)].map((m) => m[1]).sort();
  return days.length ? { from: days[0], to: days[days.length - 1] } : null;
}

const DAY = /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/;
/** What a column of the answer is, by its values and its name. */
export function formatOf(id: string, rows: readonly Record<string, unknown>[]): Format {
  const vals = rows.map((r) => r[id]).filter((v) => !isEmpty(v));
  if (vals.length && vals.every((v) => typeof v === "string" && DAY.test(v))) return "day";
  if (!vals.length || !vals.every((v) => typeof v === "number")) return "text";
  if (/share$/i.test(id)) return "pct";
  if (/hours$/i.test(id)) return "hours";
  return vals.every((v) => Number.isInteger(v)) ? "int" : "num";
}
const letterOf = (id: string): NameLetter | null => ({ mowritten: "O", ...Object.fromEntries(Object.entries(HIDDEN).map(([k, v]) => [k.toLowerCase(), v])) } as Record<string, NameLetter>)[id.toLowerCase()] ?? null;

export interface Table { columns: { id: string; format: Format }[]; rows: Record<string, unknown>[] }
/** The rows as a person reads them: a model by its own name, a day as a day, a yes or no in words. */
export function tableOf(rows: readonly Record<string, unknown>[], names: Names): Table {
  const ids = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((id) => !CLOSED.includes(id));
  if (rows.some((r) => ids.some((id) => r[id] !== null && typeof r[id] === "object"))) throw new Refused("A column gives a whole row or a list. Give one value in each column.");
  const columns = ids.map((id) => ({ id, format: formatOf(id, rows) }));
  return { columns, rows: rows.map((r) => Object.fromEntries(columns.map(({ id, format }) => {
    const v = r[id];
    if (isEmpty(v)) return [id, null];
    if (typeof v === "boolean") return [id, v ? "yes" : "no"];
    if (format === "day") return [id, String(v).slice(0, 10)];
    return [id, typeof v === "string" && letterOf(id) ? names.known(v)?.label ?? v : v];
  }))) };
}

/** What the model is told of the rows: figures and names as symbols, `more` when there are rows it does not see. */
export function lookSaid({ columns, rows }: Table, what: string, more: boolean, ledger: Ledger, names: Names, most = LOOK_ROWS): string {
  if (!rows.length) return "The query found no row. Nothing recorded fits it, or a word in it is written otherwise in the records.";
  const from = ledger.read({ title: "Worked out from the records", said: ledger.filled(what), href: null });
  const cell = (v: unknown, id: string, f: Format): string => {
    if (v === null) return "empty";
    if (typeof v === "number" || f === "day") return ledger.figure(v, f === "text" ? "num" : f, id, from);
    const said = String(v), known = letterOf(id) ? names.known(said) : null;
    if (known) return ledger.name(known.k, known.label);
    if (letterOf(id) && /\p{N}/u.test(said)) return ledger.name(letterOf(id)!, said);
    return ledger.text(names.hidden(said, ledger, true), id, from, said);
  };
  const cut = rows.slice(0, most), all = more ? "More rows than are read" : `${ledger.figure(rows.length, "int", "rows", from)} rows`;
  return `Worked out from the records, by your query. ${all}${cut.length < rows.length || more ? ", the first of them here: count and add in the query, never by hand" : ""}.\n${columns.map((c) => c.id).join(" | ")}\n${cut.map((r) => columns.map((c) => cell(r[c.id], c.id, c.format)).join(" | ")).join("\n")}`;
}

export const lookGuide = (): string => Object.entries(LOOK_TABLES).map(([t, about]) => `- "${t}": ${about}`).join("\n");
