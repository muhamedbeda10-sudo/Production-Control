import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The planner reads a POST's body by its Content-Length alone: the proxy
// must send the body whole (a buffer, its length known), never streamed
// chunked — that reached the planner empty (an upload saved as 0 bytes).

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: 7, name: "Beda", hiddenTabs: "", perms: "planning.use" })),
  hiddenTabsOf: () => new Set<string>(),
}));

import { NextRequest } from "next/server";

const sent: { url: string; init: RequestInit }[] = [];
beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("the /planning proxy — request bodies", () => {
  it("sends a POST's bytes whole, as a buffer the length of the body", async () => {
    const { POST } = await import("@/app/planning/[[...path]]/route");
    const bytes = new Uint8Array(70_000).map((_, i) => i % 251);
    const req = new NextRequest("http://localhost:3000/planning/api/demand/upload?name=W49.xlsx", { method: "POST", body: bytes, headers: { "content-type": "application/octet-stream" } });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    const { url, init } = sent[0];
    expect(url).toMatch(/\/planning\/api\/demand\/upload\?name=W49\.xlsx$/);
    expect(init.method).toBe("POST");
    expect((init as { duplex?: string }).duplex).toBeUndefined();
    expect(init.body).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(init.body as ArrayBuffer)).toEqual(bytes);
  });

  it("sends a JSON body intact", async () => {
    const { POST } = await import("@/app/planning/[[...path]]/route");
    const json = JSON.stringify({ path: "90_Plans/x/Cutting_Plan_TX_a.xlsx", cuts: [{ mo: "MO-1", cut: 3 }] });
    await POST(new NextRequest("http://localhost:3000/planning/api/plan/nest", { method: "POST", body: json, headers: { "content-type": "application/json" } }));
    expect(new TextDecoder().decode(sent[0].init.body as ArrayBuffer)).toBe(json);
  });

  it("sends no body on a GET", async () => {
    const { GET } = await import("@/app/planning/[[...path]]/route");
    await GET(new NextRequest("http://localhost:3000/planning/api/plans"));
    expect(sent[0].init.body).toBeUndefined();
  });

  it("passes the planner's answer on whole, and a 204/304 with no body", async () => {
    const { GET } = await import("@/app/planning/[[...path]]/route");
    const res = await GET(new NextRequest("http://localhost:3000/planning/api/plans"));
    expect(await res.text()).toBe("{}");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 304 })));
    const cached = await GET(new NextRequest("http://localhost:3000/planning/_next/static/a.js"));
    expect(cached.status).toBe(304);
    expect(cached.body).toBeNull();
  });

  it("sends a page of the planner loaded on its own into this app's frame", async () => {
    const { GET } = await import("@/app/planning/[[...path]]/route");
    const res = await GET(new NextRequest("http://localhost:3000/planning/plans/?x=1", { headers: { accept: "text/html", "sec-fetch-dest": "document" } }));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/planner?p=${encodeURIComponent("/planning/plans/?x=1")}`);
    expect(sent).toHaveLength(0);
  });
});
