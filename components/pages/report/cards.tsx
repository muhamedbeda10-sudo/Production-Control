import type { Meaning } from "hadi-ui";
import { formatPeriod } from "@/lib/domain/dateSlicer";
import { rowsOf, type CardPiece } from "@/lib/domain/cardPieces";
import type { Cell, ColumnView, TableRow } from "@/lib/domain/reports/run";
import { PartSign, partDrawing } from "@/components/pages/PartSign";
import { cellWords } from "./Cell";
import { Bar, figureBody, type Behind } from "./behind";

// The card over every figure and link of a report (#1343). It reads the table it stands in, and for a department's
// figure what the server read beside the page (behind.tsx): nothing is worked out here but which row is the longest.

/** What a press on a link does, by the page it leads to. */
function pressOf(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const to = new URL(href, "http://app"), at = to.pathname;
  if (at === "/trace") return "Opens the order";
  if (at.startsWith("/orders")) return "Opens it in Orders";
  if (at.startsWith("/records") || at.startsWith("/today")) return "Opens its records";
  if (at.startsWith("/reports")) return to.searchParams.get("page") === "mtr" ? "Opens the day's MTR" : to.hash || to.searchParams.get("fig") ? "Opens its paper rows" : "Shows only this in the report";
  return "Opens its page";
}
const nothing = (c: Cell) => c.v === null || c.v === undefined || c.v === "" || c.v === 0;
const one = (words: string) => words.replace(/\s+/g, " ").trim();
/** Words as long as a sentence say themselves; the card is for what stands short. */
const LONG = 28;

export interface CardOf { line?: string; when: { from: string; to: string }; behind: Behind | null; /** What each of the two cards holds. */ pieces: { figure: readonly CardPiece[]; name: readonly CardPiece[] }; columns: readonly ColumnView[]; rows: readonly TableRow[]; groups?: readonly { label: string }[]; title?: string }

/** What tells the rows of a table apart: its first words and as many of its next as it takes; null where they never do. */
function names(t: CardOf): Map<TableRow, string> | null {
  const words = t.columns.flatMap((c, i) => (c.numeric ? [] : [i])).slice(0, 8), group = t.groups;
  const start = (r: TableRow) => [one(r.cells[0].t), ...(group ? [group[r.g ?? 0]?.label ?? ""] : [])];
  for (let take = 1; take <= words.length; take++) {
    // the last word taken is the one that tells them apart: the first and that one are the name
    const nameOf = (r: TableRow) => { const all = take === 1 ? start(r) : [one(r.cells[0].t), ...(group ? [group[r.g ?? 0]?.label ?? ""] : []), one(r.cells[words[take - 1]].t)]; return [...new Set(all.filter((w) => w && w.length <= LONG))].join(", "); };
    const said = t.rows.map(nameOf);
    if (new Set(said).size === said.length && said.every(Boolean)) return new Map(t.rows.map((r, i) => [r, said[i]]));
  }
  return null;
}
const NAMED = new WeakMap<readonly TableRow[], Map<TableRow, string> | null>();
const namesOf = (t: CardOf) => { let m = NAMED.get(t.rows); if (m === undefined) NAMED.set(t.rows, (m = names(t))); return m; };

/** The card of one cell, or of a column's head (`row` null). */
export function cardOf(t: CardOf, k: number, row: TableRow | null): Meaning | null {
  const col = t.columns[k], drawn = partDrawing(col.label) ?? (row && k ? partDrawing(one(row.cells[0].t)) : null);
  const sign = drawn ? <PartSign of={drawn} size={34} /> : undefined, says = col.hint ?? col.about;
  if (!row) return says ? { title: col.label, counts: says, sign } : null;
  const c = row.cells[k], first = one(row.cells[0].t), title = [col.group, col.label].filter(Boolean).join(", "), when = formatPeriod(t.when.from, t.when.to);
  const has = (kind: "figure" | "name", id: string) => t.pieces[kind].find((p) => p.id === id);
  const opens = pressOf(c.h), press = has("figure", "opens") && opens, counts = has("figure", "means") ? says : undefined;
  if (c.k && !nothing(c)) {
    const share = c.v !== null && col.format === "pct";
    return { title: share ? `${first}, achieved` : `${col.label}, ${first.toLowerCase()}`, of: when, sign, value: { text: cellWords(c) }, body: figureBody(t.behind, c.k, share ? "share" : "made", t.pieces.figure), press };
  }
  // a figure: how it stands beside the column's others
  if (typeof c.v === "number" && c.v !== 0 && k > 0) {
    const rank = has("figure", "rank"), beside = rowsOf("figure", rank), name = namesOf(t), all = t.rows.flatMap((r) => { const v = r.cells[k].v; return typeof v === "number" && v > 0 ? [{ r, v }] : []; }).sort((a, b) => b.v - a.v);
    const at = all.findIndex((x) => x.r === row), shown = all.slice(0, beside), above = all.filter((x) => x.v > all[at]?.v).length, same = all.filter((x) => x.v === all[at]?.v).length - 1;
    if (at >= beside) shown[beside - 1] = all[at];
    // told only where the rows have names of their own and are not all the same
    const body = rank && name && at >= 0 && all.length > 2 && all[0].v !== all[all.length - 1].v && col.format !== "day" ? <div className="fig-card"><small>{above + 1} of the {all.length} rows with a figure{same ? `, equal with ${same} more` : ""}</small>{shown.map((x, i) => <Bar key={i} label={name.get(x.r)!} n={x.v} t={cellWords(x.r.cells[k])} of={all[0].v} on={x.r === row} />)}</div> : undefined;
    return body || counts || press ? { title, of: name?.get(row) ?? first, sign, value: { text: cellWords(c) }, counts, body, press } : null;
  }
  // a name or a link: the row's own words beside it
  if (!c.h || nothing(c)) return null;
  const facts = !has("name", "row") ? [] : t.columns.flatMap((x, i) => { const v = row.cells[i]; return i === k || nothing(v) || one(v.t).length > LONG ? [] : [{ label: x.label, value: cellWords(v), ...(x.group ? { of: x.group } : {}) }]; }).slice(0, rowsOf("name", has("name", "row")));
  return { title, of: c.s ?? (k ? first : t.title), sign, value: { text: one(c.t) }, facts, press: has("name", "opens") && opens };
}
