// What stands between the app and the model (ADR 0142): the figures and the names of one talk, each behind a symbol.
// A figure goes out with its number, `a7=596`, so that it can be compared, and comes back only as `[[a7]]`: the app puts
// the figure in. A name (an order number, a customer, a person) goes out as `O1` alone. An answer that holds a figure of
// its own, or a symbol nobody gave, is not shown (`faults`).

import { formatValue } from "@/lib/domain/reports/template";
import type { Format } from "@/lib/domain/reports/spec";
import { numberWordIn } from "./numberWords";
import { whole } from "./words";

const SYMBOL = /\[\[\s*([a-zA-Z]{1,2}\d+)\s*\]\]/g;
/** A symbol without its brackets, as a name stands in a question; an Arabic letter may be joined to it. */
const BARE = /(?<![A-Za-z\p{N}[/.-])[aOSBCUX]\d+(?![\p{L}\p{N}\]/-])/gu;
/** These words, not inside others. */
const standing = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");
const LISTED = /^\s*(\d{1,2})[.)]\s/;
/** A figure written together with something that makes another one of it: 596 and 12 as 59612, 12 as -12 or 12%. */
const GLUED = [/\[\[a\d+\]\][.,]?\[\[/, /\]\][.,]?\[\[a\d/, /[-−–+.,~\p{N}]\[\[a\d/u, /\[\[a\d+\]\](?:\s*[%٪‰]|[A-Za-z\p{N}]|[.,]\p{N})/u, /\[\[a\d+\]\][ \t]+\[\[a\d/];

/** The words without the numbers of their lists: only those that count one, two, three down the lines. */
function unlisted(said: string): string {
  const lines = said.split("\n");
  let run: number[] = [];
  const end = () => { if (run.length > 1) for (const i of run) lines[i] = lines[i].replace(LISTED, " "); run = []; };
  lines.forEach((l, i) => {
    const m = LISTED.exec(l);
    if (!m) return;
    if (Number(m[1]) !== run.length + 1) end();
    if (Number(m[1]) === run.length + 1) run.push(i);
  });
  end();
  return lines.join("\n");
}
/** Neither the app's texts nor the model may lead a person out of the app. */
const LINK = /\]\(|\w:\/\/|\bwww\./i;
const DIGIT = /\p{N}/u;

export const NAME_KINDS = { O: "order", S: "project", B: "bom", C: "customer", U: "person", X: "code" } as const;
export type NameLetter = keyof typeof NAME_KINDS;

export interface Figure { v: unknown; f: Format; of: string; /** The read it came from. */ from?: string }
export interface Name { k: NameLetter; label: string }
export interface Button { label: string; href: string }
/** A read behind an answer, as the sources under it say it. */
export interface SourceRead { title: string; said: string; href: string | null }
export interface LedgerKept {
  n: Record<string, number>; figures: Record<string, Figure>; names: Record<string, Name>;
  buttons: Record<string, Button>; reads: Record<string, SourceRead>;
  /** The app's texts as they went out, each with its real words. */ texts: Record<string, string>;
  /** Words of the person that only look like a symbol: a machine B1, the gas O2. */ typed?: string[];
}

const clean = (s: string): string => whole(s).replace(/\[\[/g, "[ [").replace(/\|/g, "/").replace(/\s+/g, " ").trim();
export const bareSymbol = (s: string): string => s.trim().replace(/^\[+\s*|\s*\]+$/g, "");

export class Ledger {
  private n: Record<string, number>;
  private figures: Map<string, Figure>;
  private names: Map<string, Name>;
  private buttons: Map<string, Button>;
  private reads: Map<string, SourceRead>;
  private texts: Map<string, string>;
  private typed: Set<string>;
  private byName = new Map<string, string>();

  constructor(kept?: Partial<LedgerKept> | null) {
    this.n = { ...kept?.n };
    this.figures = new Map(Object.entries(kept?.figures ?? {}));
    this.names = new Map(Object.entries(kept?.names ?? {}));
    this.buttons = new Map(Object.entries(kept?.buttons ?? {}));
    this.reads = new Map(Object.entries(kept?.reads ?? {}));
    this.texts = new Map(Object.entries(kept?.texts ?? {}));
    this.typed = new Set(kept?.typed);
    for (const [s, x] of this.names) this.byName.set(`${x.k}\u0000${x.label}`, s);
  }

  kept(): LedgerKept {
    return { n: this.n, figures: Object.fromEntries(this.figures), names: Object.fromEntries(this.names), buttons: Object.fromEntries(this.buttons), reads: Object.fromEntries(this.reads), texts: Object.fromEntries(this.texts), typed: [...this.typed] };
  }

  /** The records changed since: what was read before is no figure of now. The names stay, and no symbol is given twice. */
  outdated(): void { this.figures.clear(); this.reads.clear(); this.texts.clear(); this.buttons.clear(); }

  private next(letter: string): string { this.n[letter] = (this.n[letter] ?? 0) + 1; return `${letter}${this.n[letter]}`; }

  // ------------------------------------------------------------- what goes out

  figure(v: unknown, f: Format, of: string, from?: string): string {
    const s = this.next("a");
    this.figures.set(s, { v, f, of, ...(from ? { from } : {}) });
    return `${s}=${typeof v === "number" ? String(Math.round(v * 1e6) / 1e6) : String(v)}`;
  }

  name(k: NameLetter, label: string): string {
    const key = `${k}\u0000${label}`, had = this.byName.get(key);
    if (had) return had;
    const s = this.next(k);
    this.names.set(s, { k, label });
    this.byName.set(key, s);
    return s;
  }

  /** A text of the app's data: it cannot look like a symbol of ours, nor end its cell or its line, and an answer may say
   *  it again with the digits it holds. One that is only a number is given as a figure, or every such number would pass.
   *  `real`: its words with the names that `said` has symbols for. */
  text(said: string, of: string, from?: string, real = said): string {
    const t = clean(said);
    if (this.names.has(t)) return t; // a name and nothing else
    if (DIGIT.test(t) && (t.match(/\p{L}/gu)?.length ?? 0) < 3) return this.figure(t, "text", of, from);
    if (DIGIT.test(t) || numberWordIn(t)) this.texts.set(t, clean(real));
    return t;
  }

  /** Words of the person as they go out, with no name in them: what looks like a symbol there is none. */
  heard(said: string): void { for (const [s] of said.matchAll(BARE)) this.typed.add(s); }

  read(r: SourceRead): string { const s = this.next("d"); this.reads.set(s, r); return s; }
  button(b: Button): string { const s = this.next("n"); this.buttons.set(s, b); return s; }

  // ------------------------------------------------------------- what comes back

  figureOf(symbol: string): Figure | null { return this.figures.get(bareSymbol(symbol)) ?? null; }
  nameOf(symbol: string): Name | null { return this.names.get(bareSymbol(symbol)) ?? null; }
  private is(s: string): boolean { return this.figures.has(s) || this.names.has(s) || this.buttons.has(s); }

  /** Words without their symbols and without the app's own texts: a digit left in them is one nobody gave. */
  bare(said: string): string { let rest = said.replace(SYMBOL, " "); for (const t of this.longest()) rest = rest.split(t).join(" "); return rest; }

  /** Why these words cannot be shown, for the model to write them again. Empty: they can. */
  faults(said: string): string[] {
    const out: string[] = [], bare = said.replace(SYMBOL, " ");
    const strange = [...new Set([...said.matchAll(SYMBOL)].map((m) => m[1]))].filter((s) => !this.is(s));
    if (strange.length) out.push(`These symbols were never given, or are older than the records of now: ${strange.join(", ")}.`);
    let rest = unlisted(bare);
    for (const t of this.longest()) rest = rest.split(t).join(" ");
    const digit = DIGIT.exec(rest);
    if (digit) out.push(`A figure is written by hand near "${rest.slice(Math.max(0, digit.index - 20), digit.index + 20).trim()}". Every figure and every day stands as its symbol.`);
    const even = said.replace(SYMBOL, "[[$1]]");
    if (GLUED.some((g) => g.test(even))) out.push("A symbol of a figure stands alone, with a space or a word around it: no sign, no %, no other symbol against it. The app writes the unit of a share by itself.");
    const word = numberWordIn(rest);
    if (word) out.push(`"${word}" is a number in words. Write its symbol, or say it without a number.`);
    if (LINK.test(said.replace(SYMBOL, ""))) out.push("An answer holds no link and no address: the app puts one on every name by itself.");
    if (bare.includes("[[")) out.push("A symbol is written as [[a1]].");
    return out;
  }

  private longest(): string[] { return [...this.texts.keys()].sort((a, b) => b.length - a.length); }

  /** The words with the real figures and names in the place of their symbols; a button leaves nothing where it stood. */
  filled(said: string): string {
    let out = said;
    for (const t of this.longest()) if (this.texts.get(t) !== t) out = out.split(t).join(this.texts.get(t));
    return out.replace(SYMBOL, (as, s: string) => {
      const f = this.figures.get(s);
      if (f) return formatValue(f.v, f.f).replace(/\|/g, "/");
      return this.names.get(s)?.label.replace(/\|/g, "/") ?? (this.buttons.has(s) ? "" : as);
    }).replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  }

  /** The person's words as the model gave them back, with the real names and figures: there a symbol may stand bare, as
   *  it stood in the question, unless it is the person's own word. */
  meant(said: string): string { return this.filled(said.replace(BARE, (s) => (!this.typed.has(s) && (this.figures.has(s) || this.names.has(s)) ? `[[${s}]]` : s))); }

  /** A cell of a paper: a bare symbol only when it is the whole of a name's cell, for a paper has codes of its own (B1). */
  cell(said: string, isName: boolean): string { return isName ? this.meant(said) : this.filled(said); }

  /** Words of the app on their way out: a name that has a symbol in this talk goes as its symbol. */
  covered(said: string): string {
    let out = said;
    for (const [s, x] of [...this.names].sort((a, b) => b[1].label.length - a[1].label.length)) if (x.label.length > 2) out = out.replace(standing(x.label), s);
    return out;
  }

  private used(said: string): string[] { return [...new Set([...said.matchAll(SYMBOL)].map((m) => m[1]))]; }
  buttonsIn(said: string): Button[] { return this.used(said).flatMap((s) => this.buttons.get(s) ?? []); }
  /** The orders an answer names, for the page to open them. */
  namesIn(said: string): Name[] { return this.used(said).flatMap((s) => this.names.get(s) ?? []); }
  /** The reads that the answer took a figure from, in the order they are met. */
  readsIn(said: string): SourceRead[] {
    return [...new Set(this.used(said).flatMap((s) => this.figures.get(s)?.from ?? []))].flatMap((r) => this.reads.get(r) ?? []);
  }
}
