// The words a paper's rows were read from, laid out to read (Beda 16-12: a review note like "Claude review 16-12 of
// day 15-12 (…): 14006E16M16 frame L-4 / S-4 moved from Tank #6/#7 (not on its map) to #140/#141; Welding …" was one
// grey paragraph). A head (the words before the first ": "), one item per change (split at "; " and new lines, never
// inside quotes or brackets), and in each item what it was and what it became ("from A to B", "A -> B") and the
// person's own quoted words marked. Words with no such shape stay as they were written.

export type WordKind = "plain" | "from" | "to" | "quote";
export type WordPart = { text: string; kind: WordKind };
export type PaperWords = { head: string | null; items: WordPart[][] };

const OPEN: Record<string, string> = { "(": ")", "[": "]", "'": "'", '"': '"', "‘": "’", "“": "”" };

/** Splits at a separator found outside quotes and brackets. */
function splitTop(text: string, at: (s: string, i: number) => number): string[] {
  const out: string[] = [];
  const stack: string[] = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (stack.length && c === stack[stack.length - 1]) { stack.pop(); continue; }
    // a quote opens only at a word's start, so "Beda's" is no quote
    if (OPEN[c] && (!"'\"".includes(c) || i === 0 || /[\s(:]/.test(text[i - 1]))) { stack.push(OPEN[c]); continue; }
    if (stack.length) continue;
    const n = at(text, i);
    if (n > 0) { out.push(text.slice(from, i)); from = i + n; i += n - 1; }
  }
  out.push(text.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

const QUOTE = /(['"‘“])([^'"‘’“”]+)(['"’”])/g;
const FROM_TO = /\bfrom\s+(.+?)(\s*\([^)]*\))?\s+to\s+([^\s,;()]+(?:\s[^\s,;()]+)?)/i;
const ARROW = /([^\s,;()]+)\s*(?:->|→)\s*([^\s,;()]+)/;

/** One item's parts: its quoted words, then what it was and what it became. */
function partsOf(item: string): WordPart[] {
  const out: WordPart[] = [];
  let last = 0;
  for (const m of item.matchAll(QUOTE)) {
    if (m.index! > 0 && !/[\s(:]/.test(item[m.index! - 1])) continue;
    out.push(...moves(item.slice(last, m.index)), { text: m[2], kind: "quote" });
    last = m.index! + m[0].length;
  }
  out.push(...moves(item.slice(last)));
  return out.filter((p) => p.text);
}

function moves(text: string): WordPart[] {
  const m = FROM_TO.exec(text) ?? ARROW.exec(text);
  if (!m) return text ? [{ text, kind: "plain" }] : [];
  const fromTo = m.length === 4;
  const was = m[1], aside = fromTo ? (m[2] ?? "") : "", now = fromTo ? m[3] : m[2];
  const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
  return [
    ...(before ? [{ text: before, kind: "plain" as const }] : []),
    ...(fromTo ? [{ text: "from ", kind: "plain" as const }] : []),
    { text: was, kind: "from" },
    { text: fromTo ? `${aside} to ` : " → ", kind: "plain" },
    { text: now, kind: "to" },
    ...moves(after),
  ];
}

/** The words laid out: a head and one item per change; a message of one line with no head stays one item. */
export function paperWordsOf(text: string): PaperWords {
  const lines = splitTop(text.trim(), (s, i) => (s[i] === "\n" ? 1 : s[i] === ";" && /\s/.test(s[i + 1] ?? " ") ? 1 : 0));
  let head: string | null = null;
  if (lines.length) {
    const [first, ...rest] = splitTop(lines[0], (s, i) => (s[i] === ":" && s[i + 1] === " " ? 2 : 0));
    if (rest.length && first.length <= 200) { head = first; lines[0] = rest.join(": "); }
  }
  return { head, items: lines.map(partsOf) };
}

/** A row's note without where it was read from ("· from the API", "· from <photo>"): the photo stands beside it. */
export const ownNote = (note: string): string => note.replace(/\s*·\s*from (?:the API|\S+\.(?:jpe?g|png|webp|heic|pdf|xlsx?))\s*$/i, "").trim();
