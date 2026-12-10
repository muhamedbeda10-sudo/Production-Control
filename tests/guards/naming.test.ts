import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, guard, sourceFiles, visibleText } from "./ratchet";

// Naming (docs/naming.md, #280): GLOSSARY.md is the vocabulary. Its _Avoid_ terms of two or more words (one word
// alone is too common to judge without its context) and the codes never shown to people are counted in the text people
// read: JSX text and string literals with a space in them (labels and sentences, not keys or codes). A ratchet.

/** The glossary's _Avoid_ terms that can be judged without context: two or more words, or a hyphenated word. */
const TERMS = readFileSync(path.join(ROOT, "GLOSSARY.md"), "utf8").split("\n").filter((l) => l.startsWith("_Avoid_:"))
  .flatMap((l) => l.slice(8).split(",")).map((t) => t.trim()).filter((t) => t && !/\(alone\)|\bin prose\b/.test(t))
  .map((t) => t.replace(/\s*\(.*$/, "").trim()).filter((t) => /\s|-/.test(t) && !t.includes("/"));
const loose = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[- ]/g, "[- ]?");
const PATTERNS: [string, RegExp][] = [
  ...TERMS.map((t): [string, RegExp] => [t, new RegExp(String.raw`\b${loose(t)}\b`, "gi")]),
  ["shot blast", /\bshot[- ]?blast(?!ing)\b|\bshot-blasting\b|\bshotblasting\b/gi], // one spelling: Shot blasting
  ["TX", /\bTX\b/g], // the engine's code for TR
];

// lib/domain/terms.ts is the registry: a term still spelled the old way is written there once (its comment says so),
// and renamed there once
const FILES = sourceFiles(["app", "components", "lib"]).filter((f) => !f.startsWith("lib/tracking/engine/") && f !== "lib/domain/terms.ts");
const check = guard("naming");

describe("one vocabulary (GLOSSARY.md, docs/naming.md)", () => {
  it("the glossary gives terms to check (sanity)", () => {
    expect(TERMS).toEqual(expect.arrayContaining(["complete sets", "daily log", "close-out"]));
  });

  for (const [term, re] of PATTERNS)
    check(term, FILES, (f) => visibleText(f).reduce((n, s) => n + (s.match(re) ?? []).length, 0), `People read the glossary's term, never "${term}" (GLOSSARY.md).`);
});
