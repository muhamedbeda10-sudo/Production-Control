import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { FLAGS, FLAG_KEYS, flagOn, resolveFlags, type FlagDef } from "@/lib/domain/flags";

// Feature flags (ADR 0031, #290): the rules a flag lives by, and the registry kept honest — a rollout past its end
// day fails here until its flag is removed, and a flag a migration stores must be registered.

const owner = { id: 1, isOwner: true }, ana = { id: 7, isOwner: false }, sam = { id: 8, isOwner: false };
const row = (state: string, userIds: number[] = []) => ({ key: "whatsapp", state, userIds });

describe("ADR 0031: flagOn", () => {
  it("off, or no row, is off for everyone", () => {
    for (const r of [row("off"), undefined]) for (const u of [owner, ana, null]) expect(flagOn(r, u)).toBe(false);
  });
  it("owner: the owner alone", () => {
    expect(flagOn(row("owner"), owner)).toBe(true);
    expect(flagOn(row("owner"), ana)).toBe(false);
  });
  it("users: the accounts ticked, and the owner", () => {
    expect(flagOn(row("users", [7]), ana)).toBe(true);
    expect(flagOn(row("users", [7]), sam)).toBe(false);
    expect(flagOn(row("users", [7]), owner)).toBe(true);
    expect(flagOn(row("users", [7]), null)).toBe(false);
  });
  it("all: everyone, signed in or not", () => {
    for (const u of [owner, ana, null]) expect(flagOn(row("all"), u)).toBe(true);
  });
  it("an unknown state reads as off", () => {
    expect(flagOn(row("everyone"), owner)).toBe(false);
  });
  it("resolves every registered flag, a stored key that is not registered left out", () => {
    const got = resolveFlags([row("all"), { key: "gone", state: "all", userIds: [] }], ana);
    expect(Object.keys(got).sort()).toEqual([...FLAG_KEYS].sort());
    expect(got.whatsapp).toBe(true);
  });
});

describe("ADR 0031: the registry", () => {
  const today = new Date().toISOString().slice(0, 10);
  it.each(FLAG_KEYS)("%s has an issue, words for the owner, and an end day only as a rollout", (key) => {
    const def: FlagDef = FLAGS[key];
    expect(Number.isInteger(def.issue) && def.issue > 0).toBe(true);
    expect(def.label.trim()).not.toBe("");
    expect(def.description.trim()).not.toBe("");
    if (def.kind === "switch") expect(def.removeBy).toBeUndefined();
    else expect(def.removeBy).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("no rollout is past its end day: remove the flag (keep or drop its code) or move the day in its own PR", () => {
    const expired = FLAG_KEYS.filter((k) => {
      const def: FlagDef = FLAGS[k];
      return def.kind === "rollout" && def.removeBy! < today;
    });
    expect(expired).toEqual([]);
  });
  it("every flag a migration stores is registered, unless a later migration deletes it", () => {
    const dir = "prisma/migrations";
    const sql = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().map((n) => readFileSync(`${dir}/${n}/migration.sql`, "utf8"));
    const kept = new Set<string>();
    for (const text of sql) {
      for (const m of text.matchAll(/INSERT INTO "FeatureFlag"[^;]*?VALUES\s*\(\s*'([^']+)'/g)) kept.add(m[1]);
      for (const m of text.matchAll(/DELETE FROM "FeatureFlag" WHERE "key" = '([^']+)'/g)) kept.delete(m[1]);
    }
    expect([...kept].filter((k) => !(FLAG_KEYS as string[]).includes(k))).toEqual([]);
  });
});
