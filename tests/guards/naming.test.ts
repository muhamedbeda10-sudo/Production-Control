import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, countIn, ratchet, sourceFiles } from "./ratchet";

// Naming (docs/naming.md, #280): GLOSSARY.md is the vocabulary. Its _Avoid_ terms of two or more words (one word
// alone is too common to judge without its context) and the codes never shown to people are counted in the text people
// read: JSX text and string literals with a space in them (labels and sentences, not keys or codes). A ratchet.

/** The glossary's _Avoid_ terms that can be judged without context: two or more words, or a hyphenated word. */
export function avoidTerms(glossary: string): string[] {
  return glossary.split("\n").filter((l) => l.startsWith("_Avoid_:")).flatMap((l) => l.slice(8).split(","))
    .map((t) => t.trim()).filter((t) => t && !/\((?:alone|in prose)\)|\bin prose\b/.test(t))
    .map((t) => t.replace(/\s*\(.*$/, "").trim()).filter((t) => /\s|-/.test(t) && !/[/]/.test(t));
}

const TERMS = avoidTerms(readFileSync(path.join(ROOT, "GLOSSARY.md"), "utf8"));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[- ]/g, "[- ]?");
const PATTERNS: [string, RegExp][] = [
  ...TERMS.map((t): [string, RegExp] => [t, new RegExp(String.raw`\b${escape(t)}\b`, "gi")]),
  ["close-out", /\bclose[- ]?out\b/gi], // Closing (ADR, GLOSSARY)
  ["shot blast", /\bshot[- ]?blast(?!ing)\b|\bshot-blasting\b|\bshotblasting\b/gi], // one spelling: Shot blasting
  ["TX", /\bTX\b/g], // the engine's code for TR
];

/** The text people read in a file: JSX text, and string literals that hold a space (labels and sentences). */
export function visibleText(text: string): string[] {
  const jsx = [...text.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)].map((m) => m[1]);
  const literals = [...text.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)]
    .map((m) => m[1] ?? m[2] ?? m[3] ?? "").filter((s) => / /.test(s) && /[A-Za-z]{2}/.test(s) && !/^[\w\s:/[\]().,-]*\b(?:className|px|rem)\b/.test(s));
  return [...jsx, ...literals];
}

const FILES = sourceFiles(["app", "components", "lib"], /\.(ts|tsx)$/).filter((f) => !f.startsWith("lib/tracking/engine/"));

describe("one vocabulary (GLOSSARY.md, docs/naming.md)", () => {
  it("the glossary gives terms to check (sanity)", () => {
    expect(TERMS).toEqual(expect.arrayContaining(["complete sets", "daily log", "close-out"]));
    expect(visibleText('<b>Daily log</b> x="a" y="the close-out list"')).toEqual(["Daily log", "the close-out list"]);
  });

  it.each(PATTERNS)("people never read \"%s\" (the glossary's term instead)", (term, re) => {
    const counts = countIn(FILES, (text) => visibleText(text).reduce((n, s) => n + (s.match(re) ?? []).length, 0));
    ratchet("naming", term, counts, `"${term}" is a word to avoid (GLOSSARY.md): use the glossary's term.`);
  });
});
