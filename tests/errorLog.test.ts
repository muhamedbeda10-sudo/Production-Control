import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const upsert = vi.fn<(args: { create: Record<string, unknown> }) => Promise<{ id: number; times: number }>>();
const deleteMany = vi.fn<() => Promise<unknown>>();
vi.mock("@/lib/db", () => ({ prisma: { errorLog: { upsert, deleteMany } } }));

const tick = () => new Promise((r) => setTimeout(r, 20));

// The app's own errors go to ErrorLog and never touch what failed (ADR 0136).
describe("logError", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", "postgresql://unused");
    vi.stubEnv("APP_VERSION", "v1");
    vi.spyOn(console, "error").mockImplementation(() => {});
    upsert.mockReset().mockResolvedValue({ id: 1, times: 1 });
    deleteMany.mockReset().mockResolvedValue({});
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("keeps an error with its version and place, and clears the old ones", async () => {
    const { logError } = await import("@/lib/server/errorLog");
    logError("GET /orders", new TypeError("x is not a function"));
    await vi.waitFor(() => expect(deleteMany).toHaveBeenCalledTimes(1));
    expect(upsert.mock.calls[0][0].create).toMatchObject({ version: "v1", place: "GET /orders", kind: "TypeError", message: "x is not a function" });
  });
  it("a refusal written for the person is not kept; a failure is", async () => {
    const { userMessage, UserError } = await import("@/lib/server/errors");
    userMessage(new UserError("Pick a machine."), "save");
    userMessage(new Error("That day is not recorded yet."), "save");
    await tick();
    expect(upsert).not.toHaveBeenCalled();
    userMessage(new Error("connection lost"), "save");
    await vi.waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
  });
  it("never throws when the table cannot be written, and stops at 5 of one error and 60 in all a minute", async () => {
    upsert.mockRejectedValue(new Error("down"));
    vi.useFakeTimers({ now: 0, toFake: ["Date"] });
    const { logError } = await import("@/lib/server/errorLog");
    for (let i = 0; i < 80; i++) expect(() => logError("x", new Error("down"))).not.toThrow();
    await vi.waitFor(() => expect(upsert).toHaveBeenCalled());
    await tick();
    expect(upsert).toHaveBeenCalledTimes(5);
    for (let i = 0; i < 80; i++) logError(`place ${i}`, new Error("down"));
    await tick();
    expect(upsert).toHaveBeenCalledTimes(60);
    vi.useRealTimers();
  });
});
