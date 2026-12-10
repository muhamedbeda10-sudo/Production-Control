import { describe, expect, it } from "vitest";
import { pooledUrl } from "@/lib/db";

// audit DATA-10: the app's pool has an explicit size, and an address that names its own keeps it.
describe("pooledUrl", () => {
  it("adds connection_limit to an address without one", () => {
    expect(pooledUrl("postgresql://app:pw@atc-db:5432/atc", 10)).toBe("postgresql://app:pw@atc-db:5432/atc?connection_limit=10");
    expect(pooledUrl("postgresql://app@atc-db/atc?schema=public", 7)).toBe("postgresql://app@atc-db/atc?schema=public&connection_limit=7");
  });

  it("keeps an address that names its own limit, and leaves no address or an unreadable one to Prisma", () => {
    const own = "postgresql://app@atc-db/atc?connection_limit=3";
    expect(pooledUrl(own, 10)).toBe(own);
    expect(pooledUrl(undefined, 10)).toBeUndefined();
    expect(pooledUrl("not a url", 10)).toBeUndefined();
  });
});
