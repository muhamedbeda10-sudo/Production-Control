// The names in what a person types, each put behind its symbol before the words leave the app (ADR 0142): the order
// numbers, projects, BoMs, FGs and customers of the plans and the accounts' people. A code the app does not know is
// hidden too when it looks like one; a name of a person or a customer spelt otherwise goes out as it was typed.

import type { Ledger, NameLetter } from "./ledger";

const SAME: Readonly<Record<string, string>> = Object.fromEntries([
  ..."‐‑‒–—−".split("").map((c) => [c, "-"]), ..."٠١٢٣٤٥٦٧٨٩".split("").map((c, i) => [c, String(i)]), ..."۰۱۲۳۴۵۶۷۸۹".split("").map((c, i) => [c, String(i)]),
]);
/** They come along with what is copied, and nobody sees them. */
const UNSEEN = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe00-\ufe0f\ufeff]/g;
/** One letter for one, so that a place in it is the place in the words as typed. */
const even = (s: string): string => s.replace(/[‐‑‒–—−٠-٩۰-۹]/g, (c) => SAME[c] ?? c);

/** A code's pieces, or a word of one script: Arabic joins its small words to a code without a space. */
const TOKEN = /[A-Za-z0-9]+(?:[-/.][A-Za-z0-9]+)*|(?:(?=\p{scx=Arabic})[\p{L}\p{M}])+|(?:(?!\p{scx=Arabic})\p{L})+/gu;
const key = (s: string): string => even(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const DAY = /^\d{4}-(?:\d{1,2}-\d{1,2}|w\d{1,2})$|^\d{1,2}[-/.]\d{1,2}(?:[-/.]\d{2,4})?$/i;
/** A rating or a size, such as 500kva or 2.5mm: a figure of the question and no code. */
const MEASURE = /^\d+(?:[.,]\d+)?(?:kva|mva|kv|v|a|amp|mm|cm|m|kg|w\d*|h|hrs?|pcs?|units?|sets?|days?|kw)?$/i;

/** Words that are never a name by themselves, though a customer or a person bears them. */
const EVERYDAY = new Set("company factory electric electrical electricity power energy industrial industries general national saudi arabia trading contracting group first main new total project services systems engineer eng admin production planning cutting bending welding painting today day night shift order orders late plan report line may mark will grant claude hermes".split(" "));

export interface NameList { k: NameLetter; names: Iterable<string>; /** A name said otherwise, in capitals, to the name it is known by. */ as?: ReadonlyMap<string, string> }

export class Names {
  private of = new Map<string, { k: NameLetter; label: string }>();
  private longest = new Map<string, number>();

  constructor(lists: readonly NameList[]) {
    for (const { k, names, as } of lists) for (const n of names) this.add(k, n, as?.get(n.toUpperCase()) ?? n);
    // a customer or a person is also called by one word of the name, where only one has it
    const parts = new Map<string, Set<string>>(), kind = new Map<string, NameLetter>();
    for (const { k, names } of lists) if (k === "C" || k === "U") for (const n of names) for (const w of key(n).split(" ")) {
      // three letters only of a person and in Latin: in Arabic they are everyday words
      if ((w.length < 4 && !(k === "U" && /^[a-z]{3}$/.test(w))) || EVERYDAY.has(w) || /\d/.test(w)) continue;
      parts.set(w, (parts.get(w) ?? new Set()).add(n)); kind.set(w, k);
    }
    // several have it: hidden all the same, and stands for none of them
    for (const [w, who] of parts) this.add(kind.get(w)!, w, who.size === 1 ? [...who][0] : w);
  }

  private add(k: NameLetter, said: string, label: string): void {
    const q = key(said), digits = (q.match(/\d/g) ?? []).length;
    // "250" in a question is a quantity, whatever bears that number
    if (!q || (/\p{L}/u.test(q) ? q.length < 2 : digits < 5) || EVERYDAY.has(q) || this.of.has(q)) return;
    this.of.set(q, { k, label });
    const words = q.split(" ");
    this.longest.set(words[0], Math.max(this.longest.get(words[0]) ?? 0, words.length));
  }

  /** Whether these words are a name, whole. */
  known(said: string): { k: NameLetter; label: string } | null { return this.of.get(key(said)) ?? null; }

  /** The same words with a symbol in the place of each name. `own`: the app's words and no person's, where a machine's
   *  number or "13.8/0.4" is no code. */
  hidden(typed: string, ledger: Ledger, own = false): string {
    const said = typed.normalize("NFC").replace(UNSEEN, "").replace(/\[\[/g, "[ ["), flat = even(said);
    const at = [...flat.matchAll(TOKEN)].map((m) => ({ from: m.index, to: m.index + m[0].length, word: m[0] }));
    let out = "", last = 0;
    const kept = (to?: number) => { const s = said.slice(last, to); if (!own) ledger.heard(s); return s; };
    for (let i = 0; i < at.length;) {
      const hit = this.at(flat, at, i, own);
      if (!hit) { i++; continue; }
      out += kept(hit.from) + ledger.name(hit.k, hit.label ?? said.slice(hit.from, hit.to).toUpperCase());
      last = hit.to;
      while (i < at.length && at[i].from < hit.to) i++;
    }
    return out + kept();
  }

  private at(flat: string, at: readonly { from: number; to: number; word: string }[], i: number, own: boolean): { from: number; to: number; k: NameLetter; label?: string } | null {
    const { from, to, word } = at[i];
    for (const cut of cuts(word)) {
      const first = key(word.slice(cut)).split(" ")[0], most = this.longest.get(first) ?? 0;
      for (let n = Math.min(most, at.length - i); n > 0; n--) {
        const end = at[i + n - 1].to, x = this.of.get(key(flat.slice(from + cut, end)));
        if (x) return { from: from + cut, to: end, ...x };
      }
    }
    return (own ? /\d{5}/.test(word) : looksLikeCode(word)) ? { from, to, k: "X" } : null;
  }
}

/** Where a name can begin in a word: behind the small words that Arabic writes together with it. */
function cuts(word: string): number[] {
  if (!/^\p{Script=Arabic}/u.test(word)) return [0];
  const m = /^([وف]?)([بكل]?)(ال)?/.exec(word)!;
  return [...new Set([0, m[1].length, m[1].length + m[2].length])].filter((x) => x < word.length);
}

/** A code nobody here knows: a mistyped order, or one that is not in the app. A day, a rating and a quantity are none. */
export function looksLikeCode(word: string): boolean {
  if (DAY.test(word) || (MEASURE.test(word) && !/^\d{5,}$/.test(word))) return false;
  const digits = (word.match(/\d/g) ?? []).length;
  return digits >= 5 || (digits >= 3 && /[A-Za-z]/.test(word)) || (digits >= 3 && /\d-\d/.test(word));
}
