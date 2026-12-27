// Formulas of a made Excel file (#1384, Beda 27-12), written over the names of its columns and never over cells: a
// formula is read here, written out for Excel by where its columns stand, and worked out as Excel would, so that the
// file goes out with its figures in it and never with an error. What it can name is in the same file, by its shape.
//   [Made]           the cell of this row (in a column), or the whole column (in a cell above the table)
//   [Sheet!Made]     the whole column of a sheet
//   {Line}           the cell above the table by that name; {Sheet!Line} the one of another sheet

import { factoryDayISO } from "./dates";

export type Cell = string | number | boolean | null;
export class FormulaError extends Error {}
/** A value Excel shows as an error, such as a division by zero. */
class Bad { constructor(readonly code: string) {} }
type Value = Cell | Bad;

export type Node =
  | { t: "lit"; v: Cell } | { t: "col"; sheet: string | null; head: string } | { t: "pick"; sheet: string | null; name: string }
  | { t: "op"; op: string; a: Node; b: Node } | { t: "neg"; a: Node } | { t: "pct"; a: Node } | { t: "call"; fn: string; args: Node[] };

const TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|"((?:[^"]|"")*)"|\[([^[\]]+)\]|\{([^{}]+)\}|([A-Za-z][A-Za-z0-9.]*)|(<>|<=|>=|[-+*/^&=<>%(),;]))/y;
const LONG = 1000, DEEP = 40;

/** The formula taken apart, or why it cannot be used. */
export function readFormula(said: string): Node {
  const text = said.trim().replace(/^=/, "");
  if (text.length > LONG) throw new FormulaError("The formula is too long.");
  const toks: { k: "num" | "str" | "col" | "pick" | "word" | "op"; v: string }[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    if (!text.slice(TOKEN.lastIndex).trim()) break;
    const at = TOKEN.lastIndex, m = TOKEN.exec(text);
    if (!m) throw new FormulaError(`The formula cannot be read from "${text.slice(at, at + 20).trim()}". A column stands as [Head], a cell above the table as {Name}.`);
    toks.push(m[1] !== undefined ? { k: "num", v: m[1] } : m[2] !== undefined ? { k: "str", v: m[2].replace(/""/g, '"') } : m[3] !== undefined ? { k: "col", v: m[3] } : m[4] !== undefined ? { k: "pick", v: m[4] } : m[5] !== undefined ? { k: "word", v: m[5] } : { k: "op", v: m[6] === ";" ? "," : m[6] });
  }
  let i = 0, deep = 0;
  const is = (...ops: string[]) => toks[i]?.k === "op" && ops.includes(toks[i].v);
  const need = (op: string) => { if (!is(op)) throw new FormulaError(`The formula misses a "${op}".`); i++; };
  const named = (v: string): [string | null, string] => { const at = v.lastIndexOf("!"); return at < 0 ? [null, v.trim()] : [v.slice(0, at).trim().replace(/^'|'$/g, ""), v.slice(at + 1).trim()]; };
  const LEVELS = [["=", "<>", "<", ">", "<=", ">="], ["&"], ["+", "-"], ["*", "/"], ["^"]];
  const level = (n: number): Node => {
    if (n === LEVELS.length) return unary();
    let a = level(n + 1);
    while (is(...LEVELS[n])) { const op = toks[i++].v; a = { t: "op", op, a, b: level(n + 1) }; }
    return a;
  };
  const unary = (): Node => {
    if (is("-")) { i++; return { t: "neg", a: unary() }; }
    if (is("+")) { i++; return unary(); }
    let a = single();
    while (is("%")) { i++; a = { t: "pct", a }; }
    return a;
  };
  const single = (): Node => {
    if (++deep > DEEP * 10) throw new FormulaError("The formula is too deep.");
    const x = toks[i++];
    if (!x) throw new FormulaError("The formula ends too early.");
    if (x.k === "num") return { t: "lit", v: Number(x.v) };
    if (x.k === "str") return { t: "lit", v: x.v };
    if (x.k === "col") { const [sheet, head] = named(x.v); return { t: "col", sheet, head }; }
    if (x.k === "pick") { const [sheet, name] = named(x.v); return { t: "pick", sheet, name }; }
    if (x.k === "op" && x.v === "(") { const a = level(0); need(")"); return a; }
    if (x.k === "word") {
      const fn = x.v.toUpperCase();
      if ((fn === "TRUE" || fn === "FALSE") && !is("(")) return { t: "lit", v: fn === "TRUE" };
      if (!is("(")) throw new FormulaError(`"${x.v}" is no cell to use: a column stands as [Head], a cell above the table as {Name}.`);
      if (!(fn in FUNCTIONS)) throw new FormulaError(`"${fn}" is not used here. The functions are: ${Object.keys(FUNCTIONS).join(", ")}.`);
      i++;
      const args: Node[] = [];
      while (!is(")")) {
        // an argument left out stands as nothing
        args.push(is(",") ? { t: "lit", v: null } : level(0));
        if (is(",")) i++; else if (!is(")")) throw new FormulaError(`The formula misses a ")" in ${fn}.`);
      }
      i++;
      const [least, most] = FUNCTIONS[fn].takes;
      if (args.length < least || args.length > most) throw new FormulaError(`${fn} takes ${least === most ? least : `${least} to ${most}`} things, not ${args.length}.`);
      return { t: "call", fn, args };
    }
    throw new FormulaError(`The formula cannot be read at "${x.v}".`);
  };
  const out = level(0);
  if (i < toks.length) throw new FormulaError(`The formula cannot be read from "${toks[i].v}".`);
  return out;
}

/** Where a formula stands: what its names are, as values and as cells of the file. */
export interface Place {
  /** Null = no such column. `whole` = all its cells and not this row's. */
  column(sheet: string | null, head: string): { whole: true; cells: () => Cell[]; at: string } | { whole: false; cell: () => Cell; at: string } | null;
  pick(sheet: string | null, name: string): { cell: () => Cell; at: string } | null;
}
const colOf = (p: Place, n: Extract<Node, { t: "col" }>) => { const c = p.column(n.sheet, n.head); if (!c) throw new FormulaError(`There is no column [${n.sheet ? `${n.sheet}!` : ""}${n.head}].`); return c; };
const pickOf = (p: Place, n: Extract<Node, { t: "pick" }>) => { const c = p.pick(n.sheet, n.name); if (!c) throw new FormulaError(`There is no cell {${n.sheet ? `${n.sheet}!` : ""}${n.name}} above a table.`); return c; };

const RANK: Record<string, number> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };
/** The formula as Excel takes it, without its "=". */
export function writeFormula(n: Node, p: Place, over = 0): string {
  switch (n.t) {
    case "lit": return n.v === null ? "" : typeof n.v === "string" ? `"${n.v.replace(/"/g, '""')}"` : typeof n.v === "boolean" ? (n.v ? "TRUE" : "FALSE") : String(n.v);
    case "col": return colOf(p, n).at;
    case "pick": return pickOf(p, n).at;
    case "neg": return `(-${writeFormula(n.a, p, 9)})`;
    case "pct": return `${writeFormula(n.a, p, 9)}%`;
    case "call": return `${n.fn}(${n.args.map((a) => writeFormula(a, p)).join(",")})`;
    case "op": { const r = RANK[n.op], s = `${writeFormula(n.a, p, r)}${n.op}${writeFormula(n.b, p, r + 0.5)}`; return over > r || over === 9 ? `(${s})` : s; }
  }
}

// ------------------------------------------------------------- worked out as Excel does

const num = (v: Value): number | Bad => {
  if (v instanceof Bad) return v;
  if (v === null) return 0;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number") return v;
  return v.trim() && Number.isFinite(Number(v)) ? Number(v) : new Bad("#VALUE!");
};
const str = (v: Cell): string => (v === null ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(typeof v === "number" ? Number(v.toPrecision(15)) : v));
/** A difference that is only the tail of the way numbers are kept is none, as in Excel: 0.1 + 0.2 is 0.3. */
const less = (a: number, b: number): number => { const d = a - b; return Math.abs(d) < Math.max(Math.abs(a), Math.abs(b)) * 4e-15 ? 0 : d; };
const sound = (n: number): Value => (Number.isFinite(n) ? n : new Bad("#NUM!"));
/** Numbers before texts before yes and no, texts whatever their letters. */
function order(a: Cell, b: Cell): number {
  if (a === null) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0;
  if (b === null) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0;
  const rank = (v: Cell) => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === "string") { const x = a.toLowerCase(), y = (b as string).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  return less(Number(a), Number(b));
}

/** A text with Excel's wildcards: * any letters, ? one, ~ before one that is meant itself. */
const like = (text: string): RegExp => new RegExp(`^${text.replace(/~([*?~])|([*?])|([.+^${}()|[\]\\])/g, (_, lit?: string, wild?: string, sign?: string) => (lit ? `\\${lit}` : wild ? (wild === "*" ? "[\\s\\S]*" : "[\\s\\S]") : `\\${sign}`))}$`, "i");

/** Whether a cell fits what SUMIF and its like ask for: 5, ">5", "TR", "TR*", "<>". */
function fits(want: Cell): (v: Cell) => boolean {
  if (typeof want !== "string") return (v) => (want === null ? v === 0 : v !== null && typeof v === typeof want && order(v, want) === 0);
  const [, op = "=", rest] = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(want)!, n = rest.trim() && Number.isFinite(Number(rest)) ? Number(rest) : null;
  if (rest === "") return (v) => (op === "<>" ? v !== null && v !== "" : op === "=" ? v === null || v === "" : false);
  if (n !== null) return (v) => { if (op === "<>") return v !== n; if (typeof v !== "number") return false; const d = v - n; return op === "=" ? d === 0 : op === "<" ? d < 0 : op === ">" ? d > 0 : op === "<=" ? d <= 0 : d >= 0; };
  if (op === "=" || op === "<>") {
    const re = like(rest);
    return (v) => (typeof v === "string" && re.test(v)) === (op === "=");
  }
  return (v) => { if (typeof v !== "string") return false; const d = order(v, rest); return op === "<" ? d < 0 : op === ">" ? d > 0 : op === "<=" ? d <= 0 : d >= 0; };
}

interface Call { args: Node[]; one: (n: number) => Value; list: (n: number) => Cell[]; numbers: (from?: number) => number[] }
interface Fn { takes: [number, number]; run: (c: Call) => Value }
const MANY = 30;
const DAY_MS = 86_400_000, EPOCH = Date.UTC(1899, 11, 30);
export const serialOfDay = (iso: string): number => Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - EPOCH) / DAY_MS);
const dateOf = (n: number) => new Date(EPOCH + Math.floor(n) * DAY_MS);
const over = (takes: [number, number], f: (n: number[]) => number | Bad): Fn => ({ takes, run: (c) => { const v = f(c.numbers()); return v instanceof Bad ? v : sound(v); } });
const maths = (takes: [number, number], f: (...n: number[]) => number | Bad): Fn => ({ takes, run: (c) => { const n: number[] = []; for (let i = 0; i < c.args.length; i++) { const v = num(c.one(i)); if (v instanceof Bad) return v; n.push(v); } const v = f(...n); return v instanceof Bad ? v : sound(v); } });
const words = (takes: [number, number], f: (...s: string[]) => Value): Fn => ({ takes, run: (c) => { const s: string[] = []; for (let i = 0; i < c.args.length; i++) { const v = c.one(i); if (v instanceof Bad) return v; s.push(str(v)); } return f(...s); } });
/** Half away from zero, as Excel rounds. */
const rounded = (v: number, d = 0, how: (n: number) => number = Math.round) => { const k = 10 ** Math.trunc(d), n = Math.abs(v) * k; return (Math.sign(v) * how(Number(n.toPrecision(15)))) / k; };
/** The rows that fit pairs of a column and what it has to be. */
function chosen(c: Call, from: number): number[] | Bad {
  let keep: number[] | null = null, long = -1;
  for (let i = from; i < c.args.length; i += 2) {
    const cells = c.list(i), want = c.one(i + 1);
    if (want instanceof Bad) return want;
    if (long >= 0 && cells.length !== long) return new Bad("#VALUE!");
    long = cells.length;
    const ok = fits(want);
    keep = (keep ?? cells.map((_, k) => k)).filter((k) => ok(cells[k]));
  }
  return keep ?? [];
}
const ifs = (sumAt: number, from: number, f: (n: number[]) => number | Bad): Fn["run"] => (c) => {
  const rows = chosen(c, from);
  if (rows instanceof Bad) return rows;
  const cells = c.list(sumAt);
  if (cells.length !== c.list(from).length) return new Bad("#VALUE!");
  const v = f(rows.map((k) => cells[k]).filter((x): x is number => typeof x === "number"));
  return v instanceof Bad ? v : sound(v);
};
const sum = (n: readonly number[]) => n.reduce((a, b) => a + b, 0);
const mean = (n: readonly number[]) => (n.length ? sum(n) / n.length : new Bad("#DIV/0!"));
const single: (takes: [number, number], sumAt: number, f: (n: number[]) => number | Bad) => Fn = (takes, sumAt, f) => ({ takes, run: (c) => {
  const cells = c.list(0), want = c.one(1), of = c.args.length > sumAt ? c.list(sumAt) : cells;
  if (want instanceof Bad) return want;
  const ok = fits(want), v = f(cells.flatMap((x, k) => (ok(x) && typeof of[k] === "number" ? [of[k] as number] : [])));
  return v instanceof Bad ? v : sound(v);
} });

/** The functions a formula may use: ordinary ones that every Excel has, none that reaches out of the file. */
export const FUNCTIONS: Readonly<Record<string, Fn>> = {
  SUM: over([1, MANY], sum), AVERAGE: over([1, MANY], mean), MIN: over([1, MANY], (n) => (n.length ? n.reduce((a, b) => Math.min(a, b)) : 0)), MAX: over([1, MANY], (n) => (n.length ? n.reduce((a, b) => Math.max(a, b)) : 0)),
  COUNT: over([1, MANY], (n) => n.length), MEDIAN: over([1, MANY], (n) => { const s = [...n].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? new Bad("#NUM!") : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }),
  COUNTA: { takes: [1, MANY], run: (c) => c.args.reduce((n, _, i) => n + c.list(i).filter((v) => v !== null).length, 0) },
  COUNTBLANK: { takes: [1, 1], run: (c) => c.list(0).filter((v) => v === null || v === "").length },
  SUMIF: single([2, 3], 2, sum), AVERAGEIF: single([2, 3], 2, mean),
  COUNTIF: { takes: [2, 2], run: (c) => { const r = chosen(c, 0); return r instanceof Bad ? r : r.length; } },
  SUMIFS: { takes: [3, MANY], run: ifs(0, 1, sum) }, AVERAGEIFS: { takes: [3, MANY], run: ifs(0, 1, mean) },
  COUNTIFS: { takes: [2, MANY], run: (c) => { const r = chosen(c, 0); return r instanceof Bad ? r : r.length; } },
  SUMPRODUCT: { takes: [1, MANY], run: (c) => { const l = c.args.map((_, i) => c.list(i)); if (l.some((x) => x.length !== l[0].length)) return new Bad("#VALUE!"); return sound(sum(l[0].map((_, k) => l.reduce((n, x) => n * (typeof x[k] === "number" ? (x[k] as number) : 0), 1)))); } },
  LARGE: { takes: [2, 2], run: (c) => nth(c, (a, b) => b - a) }, SMALL: { takes: [2, 2], run: (c) => nth(c, (a, b) => a - b) },
  RANK: { takes: [2, 3], run: (c) => { const v = num(c.one(0)), up = c.args.length > 2 ? num(c.one(2)) : 0; if (v instanceof Bad) return v; if (up instanceof Bad) return up; const n = c.list(1).filter((x): x is number => typeof x === "number"); return n.includes(v) ? 1 + n.filter((x) => (up ? x < v : x > v)).length : new Bad("#N/A"); } },
  INDEX: { takes: [2, 2], run: (c) => { const n = num(c.one(1)), l = c.list(0); return n instanceof Bad ? n : n >= 1 && n <= l.length ? l[Math.trunc(n) - 1] ?? 0 : new Bad("#REF!"); } },
  MATCH: { takes: [3, 3], run: (c) => { const v = c.one(0), how = c.one(2); if (v instanceof Bad) return v; if (how !== 0) return new Bad("#N/A"); const re = typeof v === "string" ? like(v) : null, at = c.list(1).findIndex((x) => (re ? typeof x === "string" && re.test(x) : x !== null && order(x, v ?? 0) === 0)); return at < 0 ? new Bad("#N/A") : at + 1; } },
  IF: { takes: [2, 3], run: (c) => { const v = num(c.one(0)); return v instanceof Bad ? v : v ? c.one(1) : c.args.length > 2 ? c.one(2) : false; } },
  IFERROR: { takes: [2, 2], run: (c) => { const v = c.one(0); return v instanceof Bad ? c.one(1) : v; } },
  AND: { takes: [1, MANY], run: (c) => all(c, (x) => x.every(Boolean)) }, OR: { takes: [1, MANY], run: (c) => all(c, (x) => x.some(Boolean)) },
  NOT: { takes: [1, 1], run: (c) => { const v = num(c.one(0)); return v instanceof Bad ? v : !v; } },
  ISBLANK: { takes: [1, 1], run: (c) => c.one(0) === null }, ISNUMBER: { takes: [1, 1], run: (c) => typeof c.one(0) === "number" },
  ROUND: maths([2, 2], (v, d) => rounded(v, d)), ROUNDUP: maths([2, 2], (v, d) => rounded(v, d, Math.ceil)), ROUNDDOWN: maths([2, 2], (v, d) => rounded(v, d, Math.floor)),
  INT: maths([1, 1], Math.floor), ABS: maths([1, 1], Math.abs), SQRT: maths([1, 1], Math.sqrt), POWER: maths([2, 2], (a, b) => a ** b), MOD: maths([2, 2], (a, b) => (b ? a - b * Math.floor(a / b) : new Bad("#DIV/0!"))),
  LEFT: words([1, 2], (s, n = "1") => s.slice(0, Number(n))), RIGHT: words([1, 2], (s, n = "1") => (Number(n) ? s.slice(-Number(n)) : "")), MID: words([3, 3], (s, a, n) => s.slice(Number(a) - 1, Number(a) - 1 + Number(n))),
  LEN: words([1, 1], (s) => s.length), UPPER: words([1, 1], (s) => s.toUpperCase()), LOWER: words([1, 1], (s) => s.toLowerCase()), TRIM: words([1, 1], (s) => s.trim().replace(/ +/g, " ")), CONCATENATE: words([1, MANY], (...s) => s.join("")),
  TODAY: { takes: [0, 0], run: () => serialOfDay(factoryDayISO(new Date())) },
  YEAR: maths([1, 1], (n) => dateOf(n).getUTCFullYear()), MONTH: maths([1, 1], (n) => dateOf(n).getUTCMonth() + 1), DAY: maths([1, 1], (n) => dateOf(n).getUTCDate()),
  WEEKDAY: maths([1, 2], (n, from = 1) => { const d = dateOf(n).getUTCDay(); return from === 2 ? ((d + 6) % 7) + 1 : from === 1 ? d + 1 : new Bad("#NUM!"); }), DATE: maths([3, 3], (y, m, d) => (Date.UTC(y, m - 1, d) - EPOCH) / DAY_MS),
};
function nth(c: Call, by: (a: number, b: number) => number): Value {
  const k = num(c.one(1)), n = c.list(0).filter((x): x is number => typeof x === "number").sort(by);
  return k instanceof Bad ? k : n[Math.trunc(k) - 1] ?? new Bad("#NUM!");
}
function all(c: Call, f: (x: number[]) => boolean): Value {
  const out: number[] = [];
  for (let i = 0; i < c.args.length; i++) { const v = num(c.one(i)); if (v instanceof Bad) return v; out.push(v); }
  return f(out);
}

/** What the formula gives where it stands; one that gives an error is refused, for the file would show it. */
export function workFormula(n: Node, p: Place): Cell {
  const v = work(n, p);
  if (v instanceof Bad) throw new FormulaError(`it gives ${v.code}${v.code === "#DIV/0!" ? ", a division by zero" : v.code === "#N/A" ? ", nothing found" : ""}. Put IFERROR(..., "") around it, or put it right`);
  return v;
}
function work(n: Node, p: Place): Value {
  switch (n.t) {
    case "lit": return n.v;
    case "col": { const c = colOf(p, n); if (c.whole) throw new FormulaError(`[${n.head}] is a whole column: put it inside a function such as SUM`); return c.cell(); }
    case "pick": return pickOf(p, n).cell();
    case "neg": { const a = num(work(n.a, p)); return a instanceof Bad ? a : -a; }
    case "pct": { const a = num(work(n.a, p)); return a instanceof Bad ? a : a / 100; }
    case "op": {
      const a = work(n.a, p), b = work(n.b, p);
      if (a instanceof Bad) return a;
      if (b instanceof Bad) return b;
      if (n.op === "&") return str(a) + str(b);
      if (RANK[n.op] === 1) { const d = order(a, b); return n.op === "=" ? d === 0 : n.op === "<>" ? d !== 0 : n.op === "<" ? d < 0 : n.op === ">" ? d > 0 : n.op === "<=" ? d <= 0 : d >= 0; }
      const x = num(a), y = num(b);
      if (x instanceof Bad) return x;
      if (y instanceof Bad) return y;
      if (n.op === "/" && !y) return new Bad("#DIV/0!");
      return sound(n.op === "+" ? less(x, -y) : n.op === "-" ? less(x, y) : n.op === "*" ? x * y : n.op === "/" ? x / y : x ** y);
    }
    case "call": {
      const list = (i: number): Cell[] => { const a = n.args[i]; if (a?.t === "col") { const c = colOf(p, a); return c.whole ? c.cells() : [c.cell()]; } if (a?.t === "pick") return [pickOf(p, a).cell()]; throw new FormulaError(`${n.fn} reads a column there, such as [Sheet!Head]`); };
      let bad: Bad | null = null;
      const numbers = (from = 0) => n.args.slice(from).flatMap((a, i) => {
        if (a.t === "col" || a.t === "pick") return list(from + i).filter((v): v is number => typeof v === "number");
        const v = num(work(a, p));
        if (v instanceof Bad) { bad ??= v; return []; }
        return [v];
      });
      const v = FUNCTIONS[n.fn].run({ args: n.args, one: (i) => work(n.args[i], p), list, numbers });
      return bad ?? v;
    }
  }
}
