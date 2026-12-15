import { beforeEach, describe, expect, it, vi } from "vitest";

// Signing out of this device (lib/signOut.ts): the session ends; a refusal from the server is thrown, the session
// still live.

const h = vi.hoisted(() => ({ logoutAction: vi.fn() }));

vi.mock("@/app/login/actions", () => ({ logoutAction: h.logoutAction }));

import { signOut } from "@/lib/signOut";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("signOut", () => {
  it("ends the session", async () => {
    h.logoutAction.mockResolvedValue(undefined);
    await expect(signOut()).resolves.toBeUndefined();
    expect(h.logoutAction).toHaveBeenCalledTimes(1);
  });

  it("throws when the server could not end it", async () => {
    h.logoutAction.mockResolvedValue({ ok: false, error: "Try again" });
    await expect(signOut()).rejects.toThrow("Try again");
  });
});
