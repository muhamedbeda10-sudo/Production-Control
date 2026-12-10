import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { aiSchemaBlocks, aiSchemaIndex, aiSchemaText } from "./aiSchema";
import { AI_PRIVATE_TABLES, AI_TABLE_VIEWS, viewedTableIn } from "./ai";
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
  it("tells only who an account is", () => {
    const t = aiSchemaText(schema);
    const user = t.slice(t.indexOf("model User {"), t.indexOf("}", t.indexOf("model User {")));
    expect(user).toMatch(/\bname\b/);
    expect(user).not.toMatch(/passwordHash|perms|email|sessions/);
  });
  it("names a table read through a view as its view, said so at the head of its comment (TrackRow → TrackRowLive)", () => {
    const t = aiSchemaText(schema);
    expect(t).not.toMatch(/model TrackRow \{/);
    expect(t).toContain("model TrackRowLive {");
    expect(t).toMatch(/^\s+rows\s+TrackRowLive\[\]/m); // a relation to it (TrackRecording.rows) named as the view too
    expect(t).not.toMatch(/\bTrackRow\b(?!")/); // "TrackRow" left only in the note, quoted
    const live = aiSchemaBlocks(t).find((b) => b.name === "TrackRowLive");
    expect(live?.summary).toBe(AI_TABLE_VIEWS.TrackRow.note);
    expect(live?.columns).toContain("origin String");
    expect(t).not.toMatch(/model MtrSyncRun \{/);
  });
  it("viewedTableIn: the table's quoted name, not its view's", () => {
    expect(viewedTableIn('SELECT count(*) FROM "TrackRow"')).toBe("TrackRow");
    expect(viewedTableIn("SELECT * FROM pg_stats WHERE tablename = 'TrackRow'")).toBe("TrackRow");
    expect(viewedTableIn('SELECT count(*) FROM "TrackRowLive"')).toBeNull();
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
    expect(blocks.find((x) => x.name === "MasterOrder")?.summary).toMatch(/^Master order registry/);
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
  it("a table read through a view: the table revoked, the view made and granted (D224)", () => {
    const sql = readFileSync("prisma/migrations/20261211090000_ai_reader_counted_rows/migration.sql", "utf8");
    for (const [table, { view }] of Object.entries(AI_TABLE_VIEWS)) {
      expect(sql).toContain(`REVOKE ALL ON TABLE "${table}" FROM ai_reader;`);
      expect(sql).toMatch(new RegExp(`CREATE VIEW "${view}" WITH \\(security_barrier\\) AS\\s+SELECT \\* FROM "${table}" WHERE`));
      expect(sql).toContain(`GRANT SELECT ON TABLE "${view}" TO ai_reader;`);
    }
    // the view's rule is the engine's (lib/tracking/inputs.ts COUNTED + voided rows out)
    expect(sql).toContain(`"origin" IS DISTINCT FROM 'sheet-gone' AND "voidedAt" IS NULL`);
  });
});
