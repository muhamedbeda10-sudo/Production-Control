import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The app's clock: the server cron's secret checked on every tick, and the
// tick route — the cron's, or a page's at most once a minute — answering at
// once and running the clock after the answer.

const h = vi.hoisted(() => ({
  prisma: {
    aiSettings: { updateMany: vi.fn() },
  },
  me: null as unknown,
  after: [] as (() => Promise<void>)[],
  runClock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => h.me }));
vi.mock("next/server", () => ({ after: (f: () => Promise<void>) => h.after.push(f) }));
vi.mock("@/lib/server/clock", () => ({ runClock: h.runClock }));

import { tickSecretOk } from "@/lib/server/scheduler";
import { POST } from "@/app/api/automations/tick/route";

const SECRET = "A".repeat(43);

beforeEach(() => {
  vi.clearAllMocks();
  h.after.length = 0;
  h.me = null;
  vi.stubEnv("AUTOMATIONS_TICK_SECRET", SECRET);
  h.prisma.aiSettings.updateMany.mockResolvedValue({ count: 1 });
});

afterEach(() => vi.unstubAllEnvs());

describe("the tick's secret", () => {
  it("is the server's, sent as a bearer token", () => {
    expect(tickSecretOk(`Bearer ${SECRET}`)).toBe(true);
    expect(tickSecretOk(`Bearer ${"B".repeat(43)}`)).toBe(false);
    expect(tickSecretOk(SECRET)).toBe(false);
    expect(tickSecretOk(null)).toBe(false);
  });

  it("lets nothing in while the server has none, or one too short to trust", () => {
    vi.stubEnv("AUTOMATIONS_TICK_SECRET", "");
    expect(tickSecretOk(`Bearer ${SECRET}`)).toBe(false);
    vi.stubEnv("AUTOMATIONS_TICK_SECRET", "short-secret-short-secret");
    expect(tickSecretOk("Bearer short-secret-short-secret")).toBe(false);
  });
});

describe("the tick route", () => {
  const post = (auth?: string) => POST(new Request("https://x/api/automations/tick", { method: "POST", headers: auth ? { authorization: auth } : {} }));

  it("refuses a caller with neither the secret nor a session", async () => {
    expect((await post()).status).toBe(401);
    expect((await post("Bearer wrong-wrong-wrong-wrong-wrong")).status).toBe(401);
  });

  it("answers at once and runs the clock after the answer", async () => {
    const r = await post(`Bearer ${SECRET}`);
    expect(r.status).toBe(202);
    expect(await r.json()).toEqual({ ok: true, ran: true });
    expect(h.runClock).not.toHaveBeenCalled();
    await h.after[0]();
    expect(h.runClock).toHaveBeenCalledWith(expect.any(Date));
  });

  it("takes one tick a minute for the whole plant — a page's included", async () => {
    h.me = { id: 4 };
    vi.stubEnv("AUTOMATIONS_TICK_SECRET", "");
    h.prisma.aiSettings.updateMany.mockResolvedValue({ count: 0 });
    expect(await (await post()).json()).toEqual({ ok: true, ran: false, pages: true });
    expect(h.after).toHaveLength(0);
  });

  it("tells pages they are not needed once the server's cron is set up, and needed while it is not", async () => {
    h.me = { id: 4 };
    expect(await (await post()).json()).toMatchObject({ pages: false });
    vi.stubEnv("AUTOMATIONS_TICK_SECRET", "");
    expect(await (await post()).json()).toMatchObject({ pages: true });
  });
});
