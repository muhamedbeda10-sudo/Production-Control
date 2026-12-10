import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// Standard 11 (#292): every foreign key has an index that starts with its columns — a delete on the parent and
// the joins along the relation would scan the child table otherwise. Read from prisma/schema.prisma: a relation's
// `fields: [...]` must be the leading columns of an @id, an @unique, an @@id, an @@unique or an @@index of its
// model. No exceptions; a new one fails here.

const schema = readFileSync("prisma/schema.prisma", "utf8");

const list = (s: string) => s.split(",").map((c) => c.trim()).filter(Boolean);

function unindexedForeignKeys(text: string): string[] {
  const out: string[] = [];
  for (const [, name, body] of text.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const keys: string[][] = [];
    for (const [, field, attrs] of body.matchAll(/^\s+(\w+)\s+\S+([^\n]*)$/gm)) {
      if (/@id\b|@unique\b/.test(attrs.replace(/\/\/.*$/, ""))) keys.push([field]);
    }
    for (const [, cols] of body.matchAll(/^\s+@@(?:id|unique|index)\(\s*(?:fields:\s*)?\[([^\]]*)\]/gm)) {
      keys.push(list(cols).map((c) => c.replace(/\(.*$/, "")));
    }
    for (const [, cols] of body.matchAll(/@relation\([^)]*fields:\s*\[([^\]]*)\]/g)) {
      const fk = list(cols);
      if (!keys.some((k) => fk.every((c, i) => k[i] === c))) out.push(`${name}.${fk.join(",")}`);
    }
  }
  return out;
}

describe("foreign key indexes", () => {
  it("finds a relation with no leading index, and takes one that leads", () => {
    const m = (extra: string) => `model A {\n  id Int @id\n  bId Int\n  b B @relation(fields: [bId], references: [id])\n${extra}}\n`;
    expect(unindexedForeignKeys(m(""))).toEqual(["A.bId"]);
    expect(unindexedForeignKeys(m("  @@index([bId, id])\n"))).toEqual([]);
    expect(unindexedForeignKeys(m("  @@index([id, bId])\n"))).toEqual(["A.bId"]);
    expect(unindexedForeignKeys(m("  @@unique([bId])\n"))).toEqual([]);
  });

  it("every foreign key in the schema has an index that starts with it", () => {
    expect(unindexedForeignKeys(schema)).toEqual([]);
  });
});
