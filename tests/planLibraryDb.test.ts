import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIB_TABLES, parseCsv } from "@/lib/domain/planLibrary";

// ADR 0043 (#418): the migration seeds the planning library from the planner's files; read back from PostgreSQL and
// written as files they are the files, byte for byte, and each table holds as many rows as its file.
// Runs only with TRACKING_TEST_DATABASE_URL set to a migrated database (it only reads): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("the planning library in the database (#418)", () => {
  let L: typeof import("@/lib/server/planLibrary");
  let db: typeof import("@/lib/db").prisma;
  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    L = await import("@/lib/server/planLibrary");
    db = (await import("@/lib/db")).prisma;
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("holds every file's rows and gives each file back as it is", async () => {
    const files = await L.libraryFiles();
    for (const spec of LIB_TABLES) {
      const text = readFileSync(join(process.cwd(), "planner", spec.file), "utf8");
      expect((await L.libraryRows(spec)).length, spec.file).toBe(parseCsv(text).length - 1);
      expect(files[spec.file], spec.file).toBe(text);
    }
  });
});
