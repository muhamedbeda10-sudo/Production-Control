import { describe, expect, it } from "vitest";
import { importFileRef, isSha256, priorWords, type PriorImport } from "./importGuard";

const SHA = "a".repeat(64);
const prior = (o: Partial<PriorImport> = {}): PriorImport => ({ id: 1, atISO: "2026-11-24T12:05:00.000Z", by: "Ali", about: "the report of 2026-11-23", lines: 42, again: false, ...o });

describe("the file", () => {
  it("is known by a SHA-256 in lower-case hex, nothing else", () => {
    expect(isSha256(SHA)).toBe(true);
    expect(isSha256(SHA.toUpperCase())).toBe(false);
    expect(isSha256(SHA.slice(1))).toBe(false);
    expect(isSha256(null)).toBe(false);
  });
  it("is held to its shape as a save names it", () => {
    expect(importFileRef({ sha256: SHA, name: "Daily 23 Nov.xlsx", size: 1200, importId: 7 })).toEqual({ sha256: SHA, name: "Daily 23 Nov.xlsx", size: 1200, importId: 7 });
    expect(importFileRef({ sha256: SHA, size: -4, importId: "x" })).toEqual({ sha256: SHA, name: "", size: 0, importId: null });
    expect(importFileRef({ sha256: "nope" })).toBeNull();
    expect(importFileRef(undefined)).toBeNull();
  });
  it("says who saved from it, when and as what", () => {
    const now = new Date("2026-11-25T08:00:00Z");
    expect(priorWords(prior(), now)).toBe("24 Nov 14:05 by Ali — the report of 2026-11-23 · 42 lines");
    expect(priorWords(prior({ by: null, about: null, lines: 1 }), now)).toBe("24 Nov 14:05 by someone · 1 line");
  });
});
