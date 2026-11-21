import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---- who may open a stored photo or file ------------------------------------
// Nobody signed out; a chat's file only for the people of its message, a
// task's only for its giver and people; never cached by a shared cache; and a
// name that is not one the app made answers "not found".

const h = vi.hoisted(() => ({
  me: null as { id: number; isOwner: boolean } | null,
  findFirst: vi.fn(),
  queryRaw: vi.fn(),
  get: vi.fn(),
  readFile: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { chatMessage: { findFirst: h.findFirst }, $queryRaw: h.queryRaw } }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => h.me }));
vi.mock("@vercel/blob", async (orig) => ({ ...(await orig<typeof import("@vercel/blob")>()), get: h.get }));
vi.mock("node:fs/promises", async (orig) => ({ ...(await orig<typeof import("node:fs/promises")>()), readFile: h.readFile }));

import { servePrivateBlob, serveUpload } from "@/lib/server/uploads";

const PDF = new TextEncoder().encode("%PDF-1.7 ...");

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "token");
  h.me = { id: 7, isOwner: false };
  h.readFile.mockResolvedValue(Buffer.from(PDF));
  h.get.mockResolvedValue({ statusCode: 200, stream: new Blob([PDF]).stream(), headers: new Headers(), blob: {} });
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

  it("gives a chat file only to the people of its message", async () => {
    h.findFirst.mockResolvedValue(null);
    expect((await serveUpload("chat", "1-abc.pdf")).status).toBe(404);
    const where = h.findFirst.mock.calls[0][0].where;
    expect(where.attachments).toEqual({ contains: "/uploads/chat/1-abc.pdf" });
    expect(where.OR).toEqual([{ fromId: 7 }, { toId: 7 }, { group: { members: { some: { userId: 7 } } } }]);
    h.findFirst.mockResolvedValue({ id: 3 });
    const r = await serveUpload("chat", "1-abc.pdf");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("application/pdf");
  });

  it("gives a task file only to the task's giver or people", async () => {
    h.queryRaw.mockResolvedValue([]);
    expect((await serveUpload("tasks", "1-abc.xlsx")).status).toBe(404);
    h.queryRaw.mockResolvedValue([{ id: 4 }]);
    const r = await serveUpload("tasks", "1-abc.xlsx");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Disposition")).toMatch(/^attachment/);
  });

  it("answers not found to a name the app never makes", async () => {
    for (const name of ["../secret.pdf", ".env", "x.html", "x.svg", "x"]) expect((await serveUpload("notes", name)).status).toBe(404);
    expect(h.readFile).not.toHaveBeenCalled();
  });
});

describe("servePrivateBlob (/files/…)", () => {
  it("answers not found to someone signed out — and reads nothing", async () => {
    h.me = null;
    expect((await servePrivateBlob(["avatars", "1-a.jpg"])).status).toBe(404);
    expect(h.get).not.toHaveBeenCalled();
  });

  it("reads the private blob with the store's token for someone who may open it", async () => {
    const r = await servePrivateBlob(["avatars", "1-a.jpg"]);
    expect(r.status).toBe(200);
    expect(h.get).toHaveBeenCalledWith("avatars/1-a.jpg", { access: "private" });
    expect(r.headers.get("Cache-Control")).toMatch(/^private/);
  });

  it("checks the chat message's people against the app's address", async () => {
    h.findFirst.mockResolvedValue(null);
    expect((await servePrivateBlob(["chat", "1-a-XYZ.pdf"])).status).toBe(404);
    expect(h.findFirst.mock.calls[0][0].where.attachments).toEqual({ contains: "/files/chat/1-a-XYZ.pdf" });
    expect(h.get).not.toHaveBeenCalled();
  });

  it("refuses an unknown folder, a nested path and an unsafe name", async () => {
    for (const p of [["secrets", "a.pdf"], ["chat", "a", "b.pdf"], ["chat", "..%2Fa.pdf"], ["chat"], []]) expect((await servePrivateBlob(p)).status).toBe(404);
    expect(h.get).not.toHaveBeenCalled();
  });
});
