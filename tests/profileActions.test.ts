import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---- a person's own photo ---------------------------------------------------
// Only ever their own account (the session's, never the form's), only a small
// picture of a safe type, stored in the Blob store, and the photo it replaces
// deleted once the account points at the new one.

const h = vi.hoisted(() => ({
  me: null as { id: number; avatarUrl: string | null } | null,
  update: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/db", () => ({ prisma: { user: { update: h.update } } }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => h.me }));
vi.mock("@vercel/blob", async (orig) => ({ ...(await orig<typeof import("@vercel/blob")>()), put: h.put, del: h.del }));

import { BlobError } from "@vercel/blob";
import { removeAvatar, setAvatar } from "@/app/profile/actions";
import { forgetStoreKind } from "@/lib/server/uploads";

// a JPEG's first bytes, then zeros — what the server checks is the bytes,
// never the type the browser says
const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0];
const photo = (type = "image/jpeg", bytes = 2_000, head: readonly number[] = JPEG_HEAD) => {
  const b = new Uint8Array(bytes);
  b.set(head.slice(0, bytes));
  const fd = new FormData();
  fd.set("photo", new File([b], "photo", { type }));
  return fd;
};

const OLD = "https://store.public.blob.vercel-storage.com/avatars/u7-old.jpg";
const NEW_PATH = "avatars/123-abc-XYZ.jpg";
const NEW = `/files/${NEW_PATH}`; // the app's own address — a private store

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "token");
  h.me = { id: 7, avatarUrl: OLD };
  forgetStoreKind();
  h.put.mockResolvedValue({ url: `https://store.private.blob.vercel-storage.com/${NEW_PATH}`, pathname: NEW_PATH });
  h.update.mockResolvedValue({});
  h.del.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("setAvatar", () => {
  it("puts the photo on the signed-in account and deletes the one it replaces", async () => {
    expect(await setAvatar(photo())).toEqual({ ok: true });
    expect(h.put).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^avatars\/\d+-\w+\.jpg$/), expect.any(Buffer), expect.objectContaining({ access: "private", contentType: "image/jpeg", addRandomSuffix: true }));
    expect(h.update).toHaveBeenCalledExactlyOnceWith({ where: { id: 7 }, data: { avatarUrl: NEW } });
    expect(h.del).toHaveBeenCalledExactlyOnceWith(OLD);
    expect(h.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("deletes nothing on a first photo", async () => {
    h.me = { id: 7, avatarUrl: null };
    expect(await setAvatar(photo())).toEqual({ ok: true });
    expect(h.del).not.toHaveBeenCalled();
  });

  it("refuses without a session, a non-picture, an SVG and an oversized file — storing nothing", async () => {
    h.me = null;
    expect((await setAvatar(photo())).error).toMatch(/not logged in/);
    h.me = { id: 7, avatarUrl: OLD };
    expect((await setAvatar(new FormData())).error).toMatch(/Choose a photo/);
    expect((await setAvatar(photo("image/svg+xml", 200, [...new TextEncoder().encode("<svg onload=alert(1)>")]))).error).toMatch(/JPEG, PNG or WebP/);
    // a page or a program sent as "image/jpeg" — the bytes say otherwise
    expect((await setAvatar(photo("image/jpeg", 200, [...new TextEncoder().encode("<html><script>")]))).error).toMatch(/JPEG, PNG or WebP/);
    expect((await setAvatar(photo("image/jpeg", 600 * 1024))).error).toMatch(/too large/);
    expect(h.put).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
    expect(h.del).not.toHaveBeenCalled();
  });

  it("refuses on Vercel with no Blob store rather than lose the photo with the next deployment", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    vi.stubEnv("VERCEL", "1");
    expect((await setAvatar(photo())).error).toMatch(/not configured/);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("stores the photo by what its bytes are, whatever the browser called it", async () => {
    expect(await setAvatar(photo("image/png"))).toEqual({ ok: true });
    expect(h.put).toHaveBeenCalledWith(expect.stringMatching(/\.jpg$/), expect.any(Buffer), expect.objectContaining({ contentType: "image/jpeg" }));
  });

  it("falls back to a public blob only where the store refuses private ones", async () => {
    const PUBLIC = "https://store.public.blob.vercel-storage.com/avatars/x.jpg";
    h.put.mockRejectedValueOnce(new BlobError("Cannot use private access on a public store")).mockResolvedValue({ url: PUBLIC, pathname: "avatars/x.jpg" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await setAvatar(photo())).toEqual({ ok: true });
    expect(h.put).toHaveBeenNthCalledWith(1, expect.any(String), expect.any(Buffer), expect.objectContaining({ access: "private" }));
    expect(h.put).toHaveBeenNthCalledWith(2, expect.any(String), expect.any(Buffer), expect.objectContaining({ access: "public" }));
    expect(h.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { avatarUrl: PUBLIC } });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("fails the upload, not the privacy, when the store is only busy", async () => {
    h.put.mockRejectedValue(new Error("network down"));
    expect((await setAvatar(photo())).ok).toBe(false);
    expect(h.put).toHaveBeenCalledTimes(1);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("keeps the old photo when the account cannot be updated", async () => {
    h.update.mockRejectedValue(new Error("db down"));
    expect((await setAvatar(photo())).ok).toBe(false);
    expect(h.del).not.toHaveBeenCalled();
  });
});

describe("removeAvatar", () => {
  it("deletes a private blob by its path", async () => {
    h.me = { id: 7, avatarUrl: "/files/avatars/1-a.jpg" };
    expect(await removeAvatar()).toEqual({ ok: true });
    expect(h.del).toHaveBeenCalledExactlyOnceWith("avatars/1-a.jpg");
  });

  it("clears the account's photo and deletes the file", async () => {
    expect(await removeAvatar()).toEqual({ ok: true });
    expect(h.update).toHaveBeenCalledExactlyOnceWith({ where: { id: 7 }, data: { avatarUrl: null } });
    expect(h.del).toHaveBeenCalledExactlyOnceWith(OLD);
  });

  it("has nothing to do without a photo, and refuses without a session", async () => {
    h.me = { id: 7, avatarUrl: null };
    expect(await removeAvatar()).toEqual({ ok: true });
    expect(h.update).not.toHaveBeenCalled();
    h.me = null;
    expect((await removeAvatar()).error).toMatch(/not logged in/);
  });
});
