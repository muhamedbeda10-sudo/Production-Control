import { describe, expect, it } from "vitest";
import { isStaleDeployError } from "@/lib/domain/staleDeploy";

// A page open across a deploy ("This page could not load" after every merge,
// Nov 2026): the old build's actions and chunks are gone from the new server.
describe("isStaleDeployError", () => {
  it("knows an action the new build does not have", () => {
    const e = new Error('Server Action "40268b1df6bcc8744d3f4ae6ea20531d9f09c2742d" was not found on the server. \nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action');
    expect(isStaleDeployError(e)).toBe(true);
    const named = Object.assign(new Error("x"), { name: "UnrecognizedActionError" });
    expect(isStaleDeployError(named)).toBe(true);
  });

  it("knows a chunk the new build does not have", () => {
    expect(isStaleDeployError(Object.assign(new Error("Loading chunk 123 failed."), { name: "ChunkLoadError" }))).toBe(true);
    expect(isStaleDeployError(new TypeError("Failed to fetch dynamically imported module: https://x/_next/static/chunks/a.js"))).toBe(true);
  });

  it("leaves every other failure to the usual error page", () => {
    expect(isStaleDeployError(new Error("Database unreachable"))).toBe(false);
    expect(isStaleDeployError(null)).toBe(false);
    expect(isStaleDeployError("Server Action")).toBe(false);
  });
});
