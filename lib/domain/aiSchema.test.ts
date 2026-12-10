import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { AI_RETIRED_TABLES, aiSchemaBlocks, aiSchemaIndex, aiSchemaText } from "./aiSchema";
import { AI_PRIVATE_TABLES } from "./ai";
import { AI_SCHEMA_TEXT } from "@/lib/server/ai/schemaText.generated";

const schema = readFileSync("prisma/schema.prisma", "utf8");

describe("aiSchemaText", () => {
  it("keeps the tables and their comments, drops the private ones", () => {
    const t = aiSchemaText(schema);
    expect(t).toContain("model MasterOrder {");
    expect(t).toContain("// Master order registry");
    for (const p of AI_PRIVATE_TABLES) expect(t).not.toMatch(new RegExp(`model ${p} \\{`));
    expect(t).not.toMatch(/generator client|datasource db/);
  });
  it("tells the old app's tables apart: retired, with where the figures live now", () => {
    const blocks = aiSchemaBlocks(aiSchemaText(schema));
    const of = (name: string) => blocks.find((b) => b.name === name)!;
    expect(of("HandoverEntry").summary).toMatch(/^RETIRED \(09 Dec 2026\).*get_production_report/);
    expect(of("MasterOrder").text).toContain("// Master order registry");
    expect(of("TrackRow").summary).not.toMatch(/RETIRED/);
    for (const name of Object.keys(AI_RETIRED_TABLES)) expect(of(name)?.summary, name).toMatch(/^RETIRED/);
  });
  it("tells only who an account is", () => {
    const t = aiSchemaText(schema);
    const user = t.slice(t.indexOf("model User {"), t.indexOf("}", t.indexOf("model User {")));
    expect(user).toMatch(/\bname\b/);
    expect(user).not.toMatch(/passwordHash|perms|email|sessions/);
  });
  it("the generated copy is up to date — run `npm run ai:schema` after changing the schema", () => {
    expect(AI_SCHEMA_TEXT).toBe(aiSchemaText(schema));
  });
});

describe("aiSchemaBlocks and aiSchemaIndex", () => {
  const sample = [
    "// Header of the file.",
    "",
    "// ---- A section ----",
    "",
    "/// One order of the plan.",
    "/// Second line.",
    "model Order {",
    "  id     Int     @id // the key",
    "  status Status  @default(open)",
    "  qty    Float?",
    "  lines  Line[]",
    "  @@index([status])",
    "}",
    "",
    "enum Status {",
    "  open",
    "  closed",
    "}",
    "",
    "// ---- Lines ----",
    "",
    "model Line {",
    "  id      Int   @id",
    "  orderId Int",
    "  order   Order @relation(fields: [orderId], references: [id])",
    "}",
    "",
  ].join("\n");
  it("splits the schema into its tables, each with every comment above it", () => {
    const b = aiSchemaBlocks(sample);
    expect(b.map((x) => [x.kind, x.name])).toEqual([["model", "Order"], ["enum", "Status"], ["model", "Line"]]);
    expect(b[0].text).toContain("// ---- A section ----");
    expect(b[0].text).toContain("id     Int     @id // the key");
    expect(b[0].summary).toBe("One order of the plan.");
    // a section header a blank line above is not what the table is
    expect(b[2].summary).toBe("");
  });
  it("lists the columns with their types — enums too, never a relation", () => {
    const [order, status, line] = aiSchemaBlocks(sample);
    expect(order.columns).toEqual(["id Int", "status Status", "qty Float?"]);
    expect(order.enums).toEqual(["Status"]);
    expect(status.columns).toEqual(["open", "closed"]);
    expect(line.columns).toEqual(["id Int", "orderId Int"]);
  });
  it("indexes every table in a line of what it is and a line of its columns", () => {
    expect(aiSchemaIndex(aiSchemaBlocks(sample))).toBe("Order — One order of the plan.\n  id Int, status Status, qty Float?\nenum Status: open | closed\nLine\n  id Int, orderId Int");
  });
  it("the app's own schema: every table the assistant may read, far shorter than the whole", () => {
    const text = aiSchemaText(schema);
    const blocks = aiSchemaBlocks(text);
    expect(blocks.find((x) => x.name === "MachineDowntime")?.summary).not.toMatch(/^RETIRED/);
    expect(blocks.find((x) => x.name === "MasterOrder")?.summary).toMatch(/^RETIRED/);
    for (const p of AI_PRIVATE_TABLES) expect(blocks.some((x) => x.name === p)).toBe(false);
    const index = aiSchemaIndex(blocks);
    expect(index.length).toBeLessThan(text.length / 3);
    for (const x of blocks) expect(index).toContain(x.kind === "enum" ? `enum ${x.name}:` : `${x.name}`);
  });
});

describe("the read-only login", () => {
  it("every private table is kept from ai_reader by the migrations", () => {
    const sql = readdirSync("prisma/migrations", { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => readFileSync(`prisma/migrations/${d.name}/migration.sql`, "utf8"))
      .join("\n");
    const revokes = [...sql.matchAll(/REVOKE[\s\S]*?FROM ai_reader/g)].map((m) => m[0]).join("\n");
    // a table the baseline made is private when it carries no grant to ai_reader;
    // one made by a later migration names it in a REVOKE
    const privateHere = (p: string) =>
      revokes.includes(`"${p}"`) || (sql.includes(`CREATE TABLE public."${p}"`) && !sql.includes(`GRANT SELECT ON TABLE public."${p}" TO ai_reader`));
    for (const p of [...AI_PRIVATE_TABLES, "User"]) expect(privateHere(p), p).toBe(true);
  });
  it("reads a table only when a migration grants it by name: no default privilege, and every table granted or private", () => {
    const migrations = readdirSync("prisma/migrations", { withFileTypes: true })
      .filter((d) => d.isDirectory()).map((d) => d.name).sort()
      .map((name) => ({ name, sql: readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8") }));
    // the default privilege 0_init set is taken back after the last migration that set one
    const lastGrant = migrations.findLastIndex((m) => /ALTER DEFAULT PRIVILEGES[^;]*GRANT[^;]*TO ai_reader/i.test(m.sql));
    const lastRevoke = migrations.findLastIndex((m) => /ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM ai_reader/i.test(m.sql));
    expect(lastRevoke, "a migration revokes ai_reader's default privilege").toBeGreaterThan(lastGrant);
    // every table of the schema is either private or granted to ai_reader by name
    const all = migrations.map((m) => m.sql).join("\n");
    const priv = new Set<string>([...AI_PRIVATE_TABLES, "User"]);
    const models = [...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]);
    const neither = models.filter((t) => !priv.has(t) && !all.includes(`GRANT SELECT ON TABLE public."${t}" TO ai_reader`));
    expect(neither, "grant it to ai_reader in its migration, or list it in AI_PRIVATE_TABLES").toEqual([]);
  });
});
