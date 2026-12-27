// A table of an answer, read out of its words so that the app draws it as its own (#1328): the model first and large with
// its order small under it (Beda 27-12), the figures in line, a bar beside the figure the table is about.

export interface DrawnColumn { head: string; kind: "order" | "number" | "text"; /** Drawn as bars; `late` = in the colour of what is late. */ bar?: "usual" | "late" }
export interface DrawnCell { text: string; /** Small under it: the order's number under its model. */ sub?: string; n?: number }
export interface DrawnTable { columns: DrawnColumn[]; rows: DrawnCell[][]; /** Cells too long to stand in the grid, said under it. */ notes: string[] }

const cellsOf = (line: string): string[] => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.replace(/\*\*/g, "").trim());
const isRow = (line: string | undefined): boolean => !!line && /^\s*\|.*\|\s*$/.test(line);
const isRule = (line: string | undefined): boolean => isRow(line) && cellsOf(line!).every((c) => /^:?-{2,}:?$/.test(c));
/** A figure as the app writes it, with its mark; null = words. */
const figureOf = (s: string): number | null => { const m = /^[+-]?(\d[\d,]*(?:\.\d+)?)\s*(?:%|h|days?)?$/.exec(s); return m ? Number(m[1].replace(/,/g, "")) * (s.startsWith("-") ? -1 : 1) : null; };
const isNone = (s: string): boolean => !s || s === "-" || s === "–" || /^not known$/i.test(s);

/** The first table of these words and the words without it. `orders` and `boms`: the names in the answer, as the server says them. */
export function tableIn(text: string, orders: readonly string[], boms: readonly string[]): { rest: string; table: DrawnTable | null } {
  const lines = text.split("\n"), at = lines.findIndex((l, i) => isRow(l) && isRule(lines[i + 1]));
  if (at < 0) return { rest: text, table: null };
  let end = at + 2;
  while (isRow(lines[end])) end++;
  const heads = cellsOf(lines[at]), rows = lines.slice(at + 2, end).map(cellsOf);
  if (!rows.length || rows.some((r) => r.length !== heads.length)) return { rest: text, table: null };
  return { rest: [...lines.slice(0, at), ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n").trim(), table: shaped(heads, rows, new Set(orders), new Set(boms)) };
}

function shaped(heads: string[], rows: string[][], orders: ReadonlySet<string>, boms: ReadonlySet<string>): DrawnTable {
  /** "40015E11M11 (PF01/MO/1)", either alone, or neither. */
  const named = (s: string): { bom?: string; mo?: string } | null => {
    const m = /^(\S+)\s*\((.+)\)$/.exec(s), [a, b] = m ? [m[1], m[2]] : [s, ""];
    if (m && boms.has(a) && orders.has(b)) return { bom: a, mo: b };
    if (m && orders.has(a) && boms.has(b)) return { bom: b, mo: a };
    return m ? null : boms.has(a) ? { bom: a } : orders.has(a) ? { mo: a } : null;
  };
  const names = heads.map((_, c) => rows.every((r) => named(r[c]) || isNone(r[c])) && rows.some((r) => named(r[c])));
  const first = names.indexOf(true), columns: DrawnColumn[] = [], out: DrawnCell[][] = rows.map(() => []);
  heads.forEach((head, c) => {
    if (names[c] && c !== first && rows.every((r) => { const x = named(r[first]), y = named(r[c]); return !x || !y || !((x.bom && y.bom) || (x.mo && y.mo)); })) return; // the other half of the same name stands in the first one
    if (names[c]) {
      columns.push({ head, kind: "order" });
      rows.forEach((r, i) => {
        const all = c === first ? names.reduce<{ bom?: string; mo?: string }>((n, is, k) => (is ? { ...named(r[k]), ...n } : n), {}) : named(r[c]) ?? {};
        out[i].push(all.bom ? { text: all.bom, ...(all.mo ? { sub: all.mo } : {}) } : { text: all.mo ?? "–" });
      });
      return;
    }
    const number = rows.every((r) => isNone(r[c]) || figureOf(r[c]) !== null) && rows.some((r) => figureOf(r[c]) !== null);
    columns.push({ head, kind: number ? "number" : "text" });
    rows.forEach((r, i) => out[i].push({ text: isNone(r[c]) ? "–" : r[c], ...(number && figureOf(r[c]) !== null ? { n: figureOf(r[c])! } : {}) }));
  });
  return told(columns, out);
}

/** Longer than this a cell breaks the grid: it is said under the table. */
const CELL_MOST = 26;
/** As many columns as leave room for a bar in the panel and on a phone. */
const BARS_IN = 4;

function told(columns: DrawnColumn[], rows: DrawnCell[][]): DrawnTable {
  const notes: string[] = [], long = columns.map((c, i) => i > 0 && c.kind === "text" && rows.some((r) => r[i].text.length > CELL_MOST));
  columns.forEach((c, i) => {
    if (!long[i]) return;
    const said = [...new Set(rows.map((r) => r[i].text))];
    if (said.length === 1) notes.push(`${c.head}: ${said[0]}`);
    else rows.forEach((r) => { if (r[i].text !== "–") notes.push(`${r[0].text}: ${r[i].text}`); });
  });
  const kept = columns.filter((_, i) => !long[i]), left = rows.map((r) => r.filter((_, i) => !long[i]));
  // the bar stands beside the first figure alone, the one the rows are compared by, and only where it tells them apart
  const at = kept.findIndex((c) => c.kind === "number");
  if (at >= 0 && kept.length <= BARS_IN && telling(left.map((r) => r[at].n))) kept[at] = { ...kept[at], bar: /late|متأخر|تأخير/i.test(kept[at].head) ? "late" : "usual" };
  return { columns: kept, rows: left, notes };
}

function telling(of: readonly (number | undefined)[]): boolean {
  const ns = of.filter((n): n is number => n !== undefined), most = Math.max(...ns);
  if (ns.length < 2 || most <= 0 || ns.some((n) => n < 0) || new Set(ns).size < 2) return false;
  // where most rows are a dot beside one long bar, the figures alone say more
  return ns.filter((n) => n > 0 && n < most * 0.06).length * 3 <= ns.length;
}
