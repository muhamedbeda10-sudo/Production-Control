import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---- a person's own photo ---------------------------------------------------
// Only ever their own account (the session's, never the form's), only a small
// picture of a safe type, stored in the app's own uploads folder, and the
// photo it replaces deleted once the account points at the new one.

const h = vi.hoisted(() => ({
  me: null as { id: number; avatarUrl: string | null } | null,
  update: vi.fn(),
  writeFile: vi.fn(),
  mkdir: vi.fn(),
  rm: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/db", () => ({ prisma: { user: { update: h.update } } }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => h.me }));
vi.mock("node:fs/promises", async (orig) => ({ ...(await orig<typeof import("node:fs/promises")>()), writeFile: h.writeFile, mkdir: h.mkdir, rm: h.rm }));

import path from "node:path";
import { removeAvatar, setAvatar } from "@/app/profile/actions";
import type { Result } from "@/lib/domain/result";

const errOf = (r: Result<unknown>) => (r.ok ? "" : r.error);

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

const OLD = "/uploads/avatars/1-old.jpg";
const OLD_FILE = path.join(process.cwd(), "uploads", "avatars", "1-old.jpg");
const NEW = /^\/uploads\/avatars\/\d+-\w+\.jpg$/;

beforeEach(() => {
  vi.resetAllMocks();
  h.me = { id: 7, avatarUrl: OLD };
  h.writeFile.mockResolvedValue(undefined);
  h.mkdir.mockResolvedValue(undefined);
  h.rm.mockResolvedValue(undefined);
  h.update.mockResolvedValue({});
});
afterEach(() => vi.unstubAllEnvs());

describe("setAvatar", () => {
  it("puts the photo on the signed-in account and deletes the one it replaces", async () => {
    expect(await setAvatar(photo())).toEqual({ ok: true, data: undefined });
    expect(h.writeFile).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/avatars[\\/]\d+-\w+\.jpg$/), expect.any(Buffer));
    expect(h.update).toHaveBeenCalledExactlyOnceWith({ where: { id: 7 }, data: { avatarUrl: expect.stringMatching(NEW) } });
    expect(h.rm).toHaveBeenCalledExactlyOnceWith(OLD_FILE);
    expect(h.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("deletes nothing on a first photo", async () => {
    h.me = { id: 7, avatarUrl: null };
    expect(await setAvatar(photo())).toEqual({ ok: true, data: undefined });
    expect(h.rm).not.toHaveBeenCalled();
  });

  it("refuses without a session, a non-picture, an SVG and an oversized file — storing nothing", async () => {
    h.me = null;
    expect(errOf(await setAvatar(photo()))).toMatch(/not logged in/);
    h.me = { id: 7, avatarUrl: OLD };
    expect(errOf(await setAvatar(new FormData()))).toMatch(/Choose a photo/);
    expect(errOf(await setAvatar(photo("image/svg+xml", 200, [...new TextEncoder().encode("<svg onload=alert(1)>")])))).toMatch(/JPEG, PNG or WebP/);
    // a page or a program sent as "image/jpeg" — the bytes say otherwise
    expect(errOf(await setAvatar(photo("image/jpeg", 200, [...new TextEncoder().encode("<html><script>")])))).toMatch(/JPEG, PNG or WebP/);
    expect(errOf(await setAvatar(photo("image/jpeg", 600 * 1024)))).toMatch(/too large/);
    expect(h.writeFile).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
    expect(h.rm).not.toHaveBeenCalled();
  });

  it("stores the photo by what its bytes are, whatever the browser called it", async () => {
    expect(await setAvatar(photo("image/png"))).toEqual({ ok: true, data: undefined });
    expect(h.writeFile).toHaveBeenCalledWith(expect.stringMatching(/\.jpg$/), expect.any(Buffer));
  });

  it("fails the upload when the disk refuses it, keeping the account as it was", async () => {
    h.writeFile.mockRejectedValue(new Error("ENOSPC"));
    expect((await setAvatar(photo())).ok).toBe(false);
    expect(h.update).not.toHaveBeenCalled();
    expect(h.rm).not.toHaveBeenCalled();
  });

  it("replaces a photo left at an old Blob address without trying to delete it there", async () => {
    for (const old of ["/files/avatars/1-a.jpg", "https://store.public.blob.vercel-storage.com/avatars/x.jpg"]) {
      h.me = { id: 7, avatarUrl: old };
      expect(await setAvatar(photo())).toEqual({ ok: true, data: undefined });
    }
    expect(h.update).toHaveBeenCalledTimes(2);
    expect(h.rm).not.toHaveBeenCalled();
  });

  it("keeps the old photo when the account cannot be updated", async () => {
    h.update.mockRejectedValue(new Error("db down"));
    expect((await setAvatar(photo())).ok).toBe(false);
    expect(h.rm).not.toHaveBeenCalled();
  });
});

describe("removeAvatar", () => {
  it("clears a photo left at an old Blob address, deleting nothing on disk", async () => {
    h.me = { id: 7, avatarUrl: "/files/avatars/1-a.jpg" };
    expect(await removeAvatar()).toEqual({ ok: true, data: undefined });
    expect(h.update).toHaveBeenCalledExactlyOnceWith({ where: { id: 7 }, data: { avatarUrl: null } });
    expect(h.rm).not.toHaveBeenCalled();
  });

  it("deletes only a safe name inside the uploads folder", async () => {
    h.me = { id: 7, avatarUrl: "/uploads/avatars/..%2F..%2Fetc" };
    expect(await removeAvatar()).toEqual({ ok: true, data: undefined });
    h.me = { id: 7, avatarUrl: "/uploads/secrets/a.jpg" };
    expect(await removeAvatar()).toEqual({ ok: true, data: undefined });
    expect(h.rm).not.toHaveBeenCalled();
  });

  it("clears the account's photo and deletes the file", async () => {
    expect(await removeAvatar()).toEqual({ ok: true, data: undefined });
    expect(h.update).toHaveBeenCalledExactlyOnceWith({ where: { id: 7 }, data: { avatarUrl: null } });
    expect(h.rm).toHaveBeenCalledExactlyOnceWith(OLD_FILE);
  });

  it("has nothing to do without a photo, and refuses without a session", async () => {
    h.me = { id: 7, avatarUrl: null };
    expect(await removeAvatar()).toEqual({ ok: true, data: undefined });
    expect(h.update).not.toHaveBeenCalled();
    h.me = null;
    expect(errOf(await removeAvatar())).toMatch(/not logged in/);
  });
});
