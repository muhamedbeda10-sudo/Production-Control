import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { dbEnv, wipeRefusal } from "../scripts/local-db-only.mjs";

describe("wipeRefusal — db:reset and seed run against a local database only (DATA-6)", () => {
  const local = "postgresql://postgres@localhost:5432/atc";
  it("lets a local database be wiped", () => {
    expect(wipeRefusal({ DATABASE_URL: local })).toBeNull();
    expect(wipeRefusal({ DATABASE_URL: "postgresql://u:p@127.0.0.1:5442/atc", DIRECT_URL: "postgresql://u:p@[::1]:5442/atc" })).toBeNull();
  });

  it("refuses the server's container and any database elsewhere", () => {
    expect(wipeRefusal({ DATABASE_URL: local, NODE_ENV: "production" })).toMatch(/production/);
    expect(wipeRefusal({ DATABASE_URL: "postgresql://u:p@atc-db:5432/atc" })).toMatch(/atc-db/);
    expect(wipeRefusal({ DATABASE_URL: local, DIRECT_URL: "postgresql://u:p@db.example.com/atc" })).toMatch(/DIRECT_URL/);
    expect(wipeRefusal({})).toMatch(/not set/);
    expect(wipeRefusal({ DATABASE_URL: "not a url" })).toMatch(/cannot read|can read/);
  });

  it("runs anyway only when told in so many words", () => {
    expect(wipeRefusal({ DATABASE_URL: "postgresql://u:p@atc-db:5432/atc", NODE_ENV: "production", I_KNOW_THIS_WIPES_THE_DATABASE: "1" })).toBeNull();
  });

  it("reads the .env Prisma would read when the process has no address of its own", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "dbenv-"));
    const file = path.join(dir, ".env");
    writeFileSync(file, 'DATABASE_URL="postgresql://u:p@atc-db:5432/atc"\nOTHER=1\n');
    expect(dbEnv({}, file).DATABASE_URL).toBe("postgresql://u:p@atc-db:5432/atc");
    expect(dbEnv({ DATABASE_URL: local }, file).DATABASE_URL).toBe(local);
  });
});
