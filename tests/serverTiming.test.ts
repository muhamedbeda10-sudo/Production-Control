import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { serverTimingHeader, timed, withServerTiming } from "@/lib/server/timing";

// timed() and withServerTiming() (#291, docs/performance.md): a route's loaders become Server-Timing entries.
describe("Server-Timing", () => {
  it("a wrapped handler's response names each timed loader and the total", async () => {
    const handler = withServerTiming(async () => {
      const [a, b] = await Promise.all([timed("inputs", async () => 1), timed("engine", async () => 2)]);
      return Response.json({ sum: a + b });
    });
    const res = await handler();
    expect(await res.json()).toEqual({ sum: 3 });
    expect(res.headers.get("Server-Timing")).toMatch(/^(inputs|engine);dur=[\d.]+, (inputs|engine);dur=[\d.]+, total;dur=[\d.]+$/);
  });

  it("a response with fixed headers gets the header on a copy, and the loader's value and errors pass through", async () => {
    const fixed = await withServerTiming(async () => {
      const res = Response.redirect("https://example.test/x", 302); // a redirect's headers are immutable
      return res;
    })();
    expect(fixed.status).toBe(302);
    expect(fixed.headers.get("Server-Timing")).toMatch(/^total;dur=/);
    await expect(timed("boom", async () => { throw new Error("no"); })).rejects.toThrow("no");
    expect(await timed("outside", async () => "ok")).toBe("ok"); // outside a wrapped handler: no entry, no error
  });

  it("rounds the entries to a tenth of a ms", () => {
    expect(serverTimingHeader([{ name: "trace", dur: 12.345 }], 20)).toBe("trace;dur=12.3, total;dur=20");
  });
});
