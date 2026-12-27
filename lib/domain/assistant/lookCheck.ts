// What a query of the assistant may be written with (#1384): read word by word, and only what stands on the lists here
// passes. The database holds the same line by itself: the query runs as a role that sees the open columns alone
// (migration assistant_look). This check is for what the database cannot know: a figure or a name must not come back as
// something else than it is.

import { Refused } from "./ask";
import type { Ledger } from "./ledger";
import { HIDDEN } from "./sets";

type Kind = "word" | "name" | "text" | "num" | "sym" | "op";
interface Token { k: Kind; v: string }
const TOKEN = /\s+|(\[\[\s*[a-zA-Z]{1,2}\d+\s*\]\])|"([^"]*)"|'((?:[^']|'')*)'|(\d+(?:\.\d+)?)|([A-Za-z_]\w*)|(::|<>|!=|<=|>=|\|\||[-+*/%=<>(),.])/y;

/** The query in its words; one that hides something is refused. */
export function wordsOf(sql: string): Token[] {
  if (/[\\$;]|--|\/\*/.test(sql)) throw new Refused("Write the query without comments, backslashes and semicolons.");
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < sql.length) {
    const from = TOKEN.lastIndex, m = TOKEN.exec(sql);
    if (!m) throw new Refused(`The query cannot be read from "${sql.slice(from, from + 20)}".`);
    if (m[1]) out.push({ k: "sym", v: m[1].replace(/[[\]\s]/g, "") });
    else if (m[2] !== undefined) { if (!/^[A-Za-z_]\w*$/.test(m[2])) throw new Refused(`"${m[2]}" is no name for a column: letters, digits and _ alone.`); out.push({ k: "name", v: m[2] }); }
    else if (m[3] !== undefined) {
      // E'…', U&'…', B'…': a text written in another way than it reads
      if (/[A-Za-z_&]$/.test(sql.slice(0, from)) && !/\b(?:in|like|ilike|and|or|not|when|then|else|between|by|select|interval|date|as)$/i.test(sql.slice(0, from))) throw new Refused("Write a text plainly between two apostrophes.");
      out.push({ k: "text", v: m[3].replace(/''/g, "'") });
    } else if (m[4]) out.push({ k: "num", v: m[4] });
    else if (m[5]) out.push({ k: "word", v: m[5].toLowerCase() });
    else if (m[6]) out.push({ k: "op", v: m[6] });
  }
  return out;
}

const set = (s: string): ReadonlySet<string> => new Set(s.split(" "));
/** What may be called. Nothing that takes a text apart, runs a query given as text or reaches the server. */
const CALLS = set("sum count avg min max round coalesce nullif greatest least abs ceil ceiling floor trunc date_trunc date_part extract to_char bool_or bool_and string_agg row_number rank dense_rank lag lead first_value last_value percentile_cont mode lower upper trim btrim length cast date numeric decimal varchar");
/** Words of the language that stand before a bracket. */
const BEFORE = set("in exists and or not on as over filter any all some by when then else case using from join where having union except intersect select distinct with group order between like ilike is limit offset within recursive materialized interval end");
const CLAUSE = set("from where having order limit offset on using group");
const LANGUAGE = new Set([...BEFORE, ...CLAUSE, ...CALLS, ...set("null true false asc desc nulls first last partition rows range preceding following unbounded current row left right inner outer full cross natural lateral current_date int integer bigint text float real double precision timestamp boolean year month week day hour minute dow isodow doy epoch quarter")]);
const HIDDEN_BY = new Map<string, string>([["mowritten", "O"], ...Object.entries(HIDDEN).map(([k, v]): [string, string] => [k.toLowerCase(), v])]);

interface Frame { /** In the list of what is given back. */ gives: boolean; /** Asked of and not given back: EXISTS (…), IN (…). */ mute: boolean; /** Between WHEN and THEN. */ asks: boolean; call: string; selects: boolean; column: boolean; own: boolean; letters: Set<string>; last: Token | null; /** The clause it stands in. */ at: string }
const frame = (gives: boolean, call = ""): Frame => ({ gives, mute: false, asks: false, call, selects: false, column: false, own: false, letters: new Set(), last: null, at: "" });

const OWN = "A column holds a number or a word with a number of your own. Give what the records hold; only 0, a multiplying 1 or 100, and the second value of a function stand beside it.";

/** Refuses a query that calls what is not listed, gives a row whole, or gives back a figure or a name as another thing.
 *  `closed`: columns and tables that are not read; `tables`: those that are. */
export function checkLook(sql: string, closed: ReadonlySet<string>, tables: ReadonlySet<string>, ledger: Ledger): void {
  const t = wordsOf(sql), low = (x: Token | undefined) => (x && (x.k === "word" || x.k === "name") ? x.v.toLowerCase() : "");
  const is = (x: Token | undefined, v: string) => x?.k === "op" && x.v === v;
  if (low(t[0]) !== "select" && low(t[0]) !== "with") throw new Refused("Only one SELECT, or WITH … SELECT, can run.");
  // names that stand for a table, a table's short one or a query of its own
  const shorts = new Set<string>(), queries = new Set<string>();
  t.forEach((x, i) => {
    if (x.k === "name" && tables.has(x.v) && !is(t[i + 1], ".")) { const s = low(t[i + 1]) === "as" ? t[i + 2] : t[i + 1]; if (s && (s.k === "name" || (s.k === "word" && !LANGUAGE.has(s.v)))) shorts.add(low(s)); }
    if ((x.k === "word" || x.k === "name") && low(t[i + 1]) === "as" && is(t[i + 2], "(")) queries.add(low(x));
  });
  const stack: Frame[] = [frame(false)];
  const ended = (f: Frame) => {
    if (f.selects && f.gives) {
      if (f.own && !f.column) throw new Refused(OWN);
      if (f.letters.size) {
        const name = low(f.last ?? undefined), letter = HIDDEN_BY.get(name);
        if (!letter || f.letters.size > 1 || !f.letters.has(letter)) throw new Refused(`A column that holds an order, a project, a model or a customer keeps its name: as ${[...HIDDEN_BY].find(([, l]) => f.letters.has(l))![0]}.`);
      }
    }
    f.column = f.own = false; f.letters = new Set(); f.last = null;
  };
  for (let i = 0; i < t.length; i++) {
    const x = t[i], f = stack[stack.length - 1], prev = t[i - 1], next = t[i + 1], named = low(prev) === "as", w = x.k === "word" && !named ? x.v : "";
    if (is(x, "(")) {
      const by = low(prev);
      if (prev?.k === "name" || (prev?.k === "word" && !CALLS.has(by) && !BEFORE.has(by))) throw new Refused(`"${prev.v}" is not used here before a bracket. What can be called: ${[...CALLS].join(", ")}.`);
      const call = prev?.k === "word" && CALLS.has(by) ? by : "";
      // sum(a, b) after a table would name its columns anew
      if (call && (["name"].includes(t[i - 2]?.k ?? "") || is(t[i - 2], ")") || low(t[i - 2]) === "as" || (t[i - 2]?.k === "word" && !LANGUAGE.has(low(t[i - 2]))))) throw new Refused("Columns are not named anew in a bracket after a table.");
      const inner = frame(f.gives && !f.asks && by !== "over" && by !== "filter" && by !== "in" && by !== "exists", call);
      inner.mute = f.mute || by === "in" || by === "exists";
      stack.push(inner);
      continue;
    }
    if (is(x, ")")) {
      if (stack.length < 2) throw new Refused("A bracket of the query is not opened.");
      const got = { column: f.selects || f.column, own: f.own, letters: f.letters };
      ended(f); stack.pop();
      const up = stack[stack.length - 1];
      // a query within the list is a column by what it gives itself
      if (f.selects ? up.gives : f.gives) { up.column ||= got.column; up.own ||= got.own; for (const l of got.letters) up.letters.add(l); }
      continue;
    }
    if (w === "select") { ended(f); f.selects = true; f.gives = !f.mute; f.asks = false; continue; }
    if (["union", "except", "intersect"].includes(w)) { ended(f); f.gives = false; continue; }
    if (["table", "values", "into", "for", "tablesample"].includes(w)) throw new Refused(`"${w}" is not used here.`);
    if (CLAUSE.has(w) && f.selects && f.gives && !is(prev, ".")) { ended(f); f.gives = false; }
    if (w === "from" && f.call) continue;
    if (CLAUSE.has(w) && !is(prev, ".")) f.at = w;
    if (is(x, ",") && f.gives && f.selects) { ended(f); continue; }
    if (w === "when") f.asks = true;
    if (w === "then" || w === "else") f.asks = false;
    const gives = f.gives && !f.asks;
    if (is(x, "*") && (is(prev, ".") || low(prev) === "select" || low(prev) === "distinct" || low(prev) === "all" || (is(prev, ",") && f.selects))) throw new Refused("Name the columns you want in place of *.");
    if (is(x, "*") && f.call === "count" && is(prev, "(")) f.column = true;
    if (x.k === "word" || x.k === "name") {
      const name = low(x);
      if (closed.has(name)) throw new Refused(`"${x.v}" is not read here, nor used as a name.`);
      if (/^pg_|^information_schema$|^_prisma|^(?:current|session)_(?:user|role|schema|catalog)$|^user$/.test(name) || (is(prev, ".") && ["public", "look"].includes(low(t[i - 2])))) throw new Refused(`"${x.v}" is not used here.`);
      const place = ["from", "join"].includes(low(prev)) || (is(prev, ",") && f.at === "from");
      if (x.k === "name" && tables.has(x.v)) {
        if (!place && !is(next, ".")) throw new Refused(`"${x.v}" stands alone, which is a row whole. Name its columns.`);
        const short = low(next) === "as" ? t[i + 2] : next;
        if (place && short && (short.k === "name" || (short.k === "word" && !LANGUAGE.has(low(short))))) { if (is(t[i + (low(next) === "as" ? 3 : 2)], "(")) throw new Refused("Columns are not named anew in a bracket after a table."); i += low(next) === "as" ? 2 : 1; }
        continue;
      }
      if (place) continue;
      if ((shorts.has(name) || queries.has(name)) && !is(next, ".") && !is(prev, ".") && !(low(next) === "as" && is(t[i + 2], "("))) throw new Refused(`"${x.v}" is the short name of a table and stands alone, which is a row whole. Name its columns, and use no other thing by that name.`);
      if (w === "as") continue;
      if (is(next, ".") || (x.k === "word" && LANGUAGE.has(name) && !named && !is(prev, "."))) continue;
      if (is(prev, "::")) continue;
      // the name it is given back by: after AS, or at once behind a value
      const gone = named || ["name", "num", "text", "sym"].includes(prev?.k ?? "") || is(prev, ")") || low(prev) === "end" || (prev?.k === "word" && !LANGUAGE.has(low(prev)));
      f.last = x;
      if (!gone && gives) { f.column = true; const l = HIDDEN_BY.get(name); if (l && f.call !== "count") f.letters.add(l); }
      continue;
    }
    if (!gives) continue;
    if (x.k === "sym") { f.column = true; f.last = null; }
    if (x.k === "text" && /\p{N}/u.test(x.v) && low(prev) !== "interval" && !ledger.nameOf(x.v.replace(/[[\]\s]/g, "")) && !ledger.figureOf(x.v.replace(/[[\]\s]/g, ""))) throw new Refused(OWN);
    if (x.k === "num") {
      f.own = true;
      const n = Number(x.v), times = [prev, next].some((y) => is(y, "*")), second = is(prev, ",") && !!f.call;
      const framed = ["preceding", "following"].includes(low(next));
      const plain = n === 0 || framed || (second && (n <= 6 || n === 100) && ["round", "trunc", "lag", "lead", "coalesce", "nullif", "greatest", "least", "numeric", "decimal"].includes(f.call)) || (times && [1, 100].includes(n)) || (["numeric", "decimal", "varchar", "percentile_cont"].includes(f.call)) || (n === 1 && ["then", "else"].includes(low(prev)));
      if (!plain) throw new Refused(OWN);
    }
  }
  if (stack.length !== 1) throw new Refused("A bracket of the query is not closed.");
  ended(stack[0]);
}
