import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---- who may open a stored photo or file ------------------------------------
// Nobody signed out; never cached by a shared cache; and a name that is not
// one the app made answers "not found".

const h = vi.hoisted(() => ({
  me: null as { id: number; isOwner: boolean } | null,
  readFile: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => h.me }));
vi.mock("node:fs/promises", async (orig) => ({ ...(await orig<typeof import("node:fs/promises")>()), readFile: h.readFile }));

import { serveUpload } from "@/lib/server/uploads";

const PDF = new TextEncoder().encode("%PDF-1.7 ...");

beforeEach(() => {
  vi.resetAllMocks();
  h.me = { id: 7, isOwner: false };
  h.readFile.mockResolvedValue(Buffer.from(PDF));
});
afterEach(() => vi.unstubAllEnvs());

describe("serveUpload (the app's own folder)", () => {
  it("answers not found to someone signed out — and reads nothing", async () => {
    h.me = null;
    const r = await serveUpload("notes", "1-abc.jpg");
    expect(r.status).toBe(404);
    expect(h.readFile).not.toHaveBeenCalled();
  });

  it("gives a note's photo to anyone signed in, cached by their own browser only", async () => {
    const r = await serveUpload("notes", "1-abc.jpg");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("image/jpeg");
    expect(r.headers.get("Cache-Control")).toMatch(/^private/);
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(r.headers.get("Content-Security-Policy")).toMatch(/sandbox/);
  });

  it("downloads what is not a photo or a PDF rather than opening it", async () => {
    const r = await serveUpload("notes", "1-abc.xlsx");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Disposition")).toMatch(/^attachment/);
  });

  it("answers not found to a name the app never makes", async () => {
    for (const name of ["../secret.pdf", ".env", "x.html", "x.svg", "x"]) expect((await serveUpload("notes", name)).status).toBe(404);
    expect(h.readFile).not.toHaveBeenCalled();
  });
});
