// Figures that are the person's own (#1384, Beda 27-12: "a number he says stands in the Excel as he said it"): in a made
// file a number is a figure of the records behind its symbol, or one that stands in the person's own words.

import { Refused } from "./ask";
import { bareSymbol, type Ledger } from "./ledger";
import { evenArabic, numberWordIn } from "./numberWords";

const latin = (s: string): string => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/٫/g, ".").replace(/٬/g, ",");
const NUMBER = /\d+(?:,\d{3})*(?:\.\d+)?/g;
/** Small numbers as they are said: "أول خمسة" is a five of the person's own. */
const WORDS: Readonly<Record<number, string>> = {
  2: "two اتنين اثنين", 3: "three تلاته ثلاثه تلات", 4: "four اربعه اربع", 5: "five خمسه خمس", 6: "six سته ست", 7: "seven سبعه سبع", 8: "eight تمانيه تمنيه تمن", 9: "nine تسعه تسع", 10: "ten عشره عشر",
  15: "fifteen خمستاشر", 20: "twenty عشرين", 25: "خمسه وعشرين", 30: "thirty تلاتين ثلاثين", 40: "forty اربعين", 50: "fifty خمسين نص half", 60: "sixty ستين", 70: "seventy سبعين", 80: "eighty تمانين", 90: "ninety تسعين", 100: "hundred ميه مئه", 1000: "thousand الف",
};
/** Numbers a formula needs and that are no figure: none, one, a share, days of a week, hours, minutes. */
const PLAIN = new Set([0, 1, 2, 7, 24, 60, 100, 1000]);

export class Spoken {
  private said: Set<number>;
  constructor(private words: string) { this.said = new Set((latin(words).match(NUMBER) ?? []).map((n) => Number(n.replace(/,/g, ""))));
    const heard = ` ${evenArabic(words.toLowerCase()).replace(/[^\p{L}]+/gu, " ")} `;
    for (const [n, w] of Object.entries(WORDS)) if (w.split(" ").some((x) => heard.includes(` ${x} `))) this.said.add(Number(n));
  }
  /** A number as the person said it; 85 % is 0.85 as well. */
  has(n: number): boolean { const x = Math.abs(n); return this.said.has(x) || this.said.has(Math.round(x * 1e6) / 1e4); }
  /** The first number in these words, in digits or in words, that the person did not say; null: none. */
  strange(words: string): string | null {
    for (const [n] of latin(words).matchAll(NUMBER)) if (!this.said.has(Number(n.replace(/,/g, "")))) return n;
    const heard = evenArabic(this.words.toLowerCase());
    let rest = words;
    for (let w = numberWordIn(rest); w; w = numberWordIn(rest)) { if (!heard.includes(evenArabic(w.toLowerCase()))) return w; rest = rest.split(w).join(" "); }
    return null;
  }
  private refuse(n: string): never { throw new Refused(`${n} is neither a figure of the records nor a number the person said. Give a symbol, read it with a query, or ask the person for it.`); }

  /** A typed cell: a symbol as what it stands for, a number of the person's as a number, else words. */
  value(said: string, ledger: Ledger): string | number | { day: string } | null {
    const s = said.trim(), symbol = bareSymbol(s), fig = ledger.figureOf(symbol), name = ledger.nameOf(symbol);
    if (fig) return fig.f === "day" ? { day: String(fig.v) } : typeof fig.v === "number" ? fig.v : String(fig.v ?? "");
    if (name) return name.label;
    if (!s) return null;
    const bare = latin(s).replace(/,(?=\d{3}(?:\D|$))/g, ""), share = /^-?\d+(?:\.\d+)?%$/.test(bare), n = Number(share ? bare.slice(0, -1) : bare);
    if (Number.isFinite(n)) { if (!this.has(n) && n !== 0 && !(share && n === 100)) this.refuse(s); return share ? n / 100 : n; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(bare)) return { day: bare };
    return this.text(s, ledger);
  }

  /** Words of the file with their symbols filled in. */
  text(said: string, ledger: Ledger): string {
    const bare = latin(ledger.bare(said));
    for (const [n] of bare.matchAll(NUMBER)) if (!this.has(Number(n.replace(/,/g, ""))) && !this.words.includes(n)) this.refuse(n);
    const out = ledger.filled(said);
    if (out.includes("[[")) throw new Refused("A symbol in the file was never given.");
    return out.trim();
  }

  /** A formula with the real names and figures in it, its own numbers only small helpers or the person's. */
  formula(said: string, ledger: Ledger): string {
    const texts: string[] = [];
    const held = said.replace(/"(?:[^"]|"")*"/g, (q) => { const inside = q.slice(1, -1).replace(/""/g, '"'), v = this.value(inside.replace(/^(<>|<=|>=|=|<|>)/, ""), ledger), op = /^(<>|<=|>=|=|<|>)/.exec(inside)?.[0] ?? ""; texts.push(`"${`${op}${v && typeof v === "object" ? v.day : v ?? ""}`.replace(/"/g, '""')}"`); return `\ue001${texts.length - 1}\ue002`; });
    const filled = held.replace(/\[\[\s*(a\d+)\s*\]\]/g, (as, s: string) => { const f = ledger.figureOf(s); if (typeof f?.v !== "number") throw new Refused(`${as} is no figure to calculate with.`); return `\ue003${f.v}\ue004`; });
    for (const [n] of filled.replace(/\ue001\d+\ue002|\ue003[^\ue004]*\ue004|\[[^\]]*\]|\{[^}]*\}|(?<=[A-Za-z])\d+/g, " ").matchAll(NUMBER)) if (!PLAIN.has(Number(n)) && !this.has(Number(n))) this.refuse(n);
    return filled.replace(/[\ue003\ue004]/g, "").replace(/\ue001(\d+)\ue002/g, (_, i: string) => texts[Number(i)]);
  }
}
