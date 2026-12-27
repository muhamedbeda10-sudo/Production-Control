// What the app knows of itself, for the assistant's `explain` (ADR 0142): the glossary, the rules, the pages and the
// figures' definitions as they are written for whoever builds the app, taken apart into pieces a question can find. No
// text of its own: what a page or a rule says is changed where it stands.

export interface Known { term: string; /** Other words it is found by. */ also: string; text: string; /** Where it is from: "rule", "page". */ kind: string }

/** The documents it reads and what a piece of each is. Named in `.dockerignore`, or the image has none of them. */
export const KNOWN_FILES: Readonly<Record<string, string>> = {
  "GLOSSARY.md": "word", "docs/system.md": "rule", "docs/navigation.md": "page", "docs/product.md": "page", "docs/kpi-dictionary.md": "figure",
};
/** What is said there to the builders alone, and the words of the planner, an application of its own. */
const NOT_ASKED = /^(Nesting$|The cutting planner|Decisions|The parts|The way back|How it was built|Left out at the swap|The test every page is held to|Deferred)/i;

/** Columns that speak to the builders, and examples, whose figures are made up. */
const COLUMNS_OUT = /^(No\.|Piece|Done when|Example|Source · effective time)$/i;

/** Without the signs, the files and the numbers of the decisions: they are for who builds the app. */
export const plain = (s: string): string => s
  .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
  .replace(/^_(Avoid|Arabic)_:.*$/gm, "")
  .replace(/\s*\((?:[^()]*(?:\b(?:ADR|PR|brief)\s?\d*|#\d+|`[^`()\n]*[/.][^`()\n]*`)[^()]*)\)/g, "")
  .replace(/\s*\(Beda[^()]*\)/g, "").replace(/\bBeda\b/g, "the owner")
  .replace(/`([^`\n]*)`/g, (_, x: string) => (/\.(?:ts|tsx|md|mjs|css)\b|^[a-z]+[A-Z]\w*$/.test(x) ? "" : x))
  .replace(/\*\*|~~/g, "").replace(/[ \t]+/g, " ").replace(/ ([,.;:)])/g, "$1").trim();

const cellsOf = (row: string): string[] => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(plain);

export function knownOf(md: string, kind: string): Known[] {
  const out: Known[] = [];
  let head = "";
  for (const block of md.replace(/```[\s\S]*?```/g, "").split(/\n\s*\n|\n(?=#)/)) {
    const lines = block.trim().split("\n");
    if (/^#+ /.test(lines[0])) { head = plain(lines.shift()!.replace(/^#+ /, "")); if (!lines.length) continue; }
    if (NOT_ASKED.test(head) || !lines[0]) continue;
    if (lines[0].startsWith("|") && lines.length > 2) {
      const heads = cellsOf(lines[0]);
      for (const l of lines.slice(2)) {
        const c = cellsOf(l), at = /^[A-Z]\d+$/.test(c[0]) ? 1 : 0; // the number of a rule names nothing to who asks
        if (c[at]) out.push({ term: at ? c[at].split(/ = |: | \(/)[0].slice(0, 80) : c[0], also: head, kind, text: heads.map((h, i) => (c[i] && i >= at && !COLUMNS_OUT.test(h) && !(h === "State" && /^(in use|live|kept)/i.test(c[i])) ? `${h}: ${c[i]}` : "")).filter(Boolean).join(". ") });
      }
      continue;
    }
    // the glossary: a word in bold on a line of its own, then what it means
    for (const part of block.split(/\n(?=\*\*[^*\n]+\*\*:?\s*\n)/)) {
      const m = /^(?:#+ .*\n)?\*\*(.+?)\*\*/.exec(part), text = plain(m && /^\*\*[^*]+\*\*:?\s*\n/.test(part) ? part.slice(part.indexOf("\n")) : part.replace(/^#+ .*\n?/, ""));
      if (text) out.push({ term: m ? plain(m[1]).replace(/:$/, "") : head, also: [m ? head : "", /_Arabic_:\s*(.*)/.exec(part)?.[1] ?? "", /_Avoid_:\s*(.*)/.exec(part)?.[1].replace(/\([^)]*\)/g, "") ?? ""].filter(Boolean).join(" "), text, kind });
    }
  }
  return out;
}

const SMALL = new Set("the a an of in on at to is are was were be it its this that and or for by with what how why when where who which do does did i my me we can page mean means meaning word app".split(" "));
const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
/** How far one word is the other: whole, or its beginning ("delay" of "delayed", "box" of "boxes"). */
const like = (a: string, b: string): number => {
  if (a === b) return 1;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 3 && l.length - s.length <= 3 && l.startsWith(s) ? 0.7 : 0;
};
const inThem = (w: string, them: readonly string[]): number => them.reduce((n, x) => Math.max(n, like(w, x)), 0);
/** What is asked about by its own name, else stands behind the words, the rules and the pages. */
const BEHIND: Readonly<Record<string, RegExp>> = { "paper form": /form|paper/i, "table of Setup": /setup|setting|table|change/i };

const read = new WeakMap<Known, { name: string[]; also: string[]; text: string[] }>();
const wordsOf = (k: Known) => { let r = read.get(k); if (!r) read.set(k, (r = { name: words(k.term), also: [...new Set(words(k.also))], text: [...new Set(words(k.text))] })); return r; };

/** Those that answer best: a word in the name weighs most, and one that stands everywhere weighs little. */
export function knownBy(asked: string, all: readonly Known[], most = 5, letters = 5000): Known[] {
  const q = [...new Set(words(asked).filter((w) => !SMALL.has(w)))].slice(0, 12);
  if (!q.length) return [];
  const hits = all.map((k) => { const r = wordsOf(k); return { k, r, at: q.map((w) => ({ name: inThem(w, r.name), also: inThem(w, r.also), text: inThem(w, r.text) })) }; });
  const weight = q.map((_, i) => Math.log(1 + all.length / (1 + hits.filter((h) => h.at[i].name || h.at[i].also || h.at[i].text).length)));
  const best = hits.map(({ k, r, at }) => {
    const n = at.reduce((s, x, i) => s + weight[i] * Math.max((6 * x.name) / Math.sqrt(r.name.length || 1), 2.5 * x.also, x.text), 0);
    return { k, n: BEHIND[k.kind] && !BEHIND[k.kind].test(asked) ? n * 0.3 : n };
  }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const out: Known[] = [];
  let left = letters;
  for (const { k, n } of best) {
    if (out.length >= most || n < best[0].n / 5) break;
    if ((k.text.length > left && out.length) || out.some((o) => o.text === k.text)) continue; // one word means the same on several pages
    out.push(k); left -= k.text.length;
  }
  return out;
}
