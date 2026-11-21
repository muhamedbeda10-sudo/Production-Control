import { beforeEach, describe, expect, it, vi } from "vitest";

// The weekly plan by e-mail (lib/server/emailPlanImport.ts and its route):
// who may call, what becomes a card for the owner, what is told instead, and
// that nothing is ever imported without the owner — against mocks of the
// database, the assistant's card machinery and Claude.

const h = vi.hoisted(() => {
  const state = {
    owners: [{ id: 1, name: "Owner", isOwner: true, active: true }] as Record<string, unknown>[],
    plans: [{ planNo: 27, startDate: new Date("2026-11-15T00:00:00Z") }],
    waiting: null as Record<string, unknown> | null,
    sheets: ["week-28"],
    claude: null as Record<string, unknown> | null,
    aiOk: true,
    fileKind: "excel",
  };
  return {
    state,
    inbox: vi.fn(async (items: unknown[]) => items.map((_, i) => i + 1)),
    write: vi.fn(async (...a: [unknown, Record<string, unknown>, unknown?, unknown?]) => ({ text: "ok", isError: false, view: { id: 77, input: a[1] } })),
    claudeCall: vi.fn(),
    deleteFile: vi.fn(async () => ({ count: 1 })),
    usage: vi.fn(async () => ({ id: 5 })),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findMany: vi.fn(async () => h.state.owners) },
    aiFile: { findUniqueOrThrow: vi.fn(async () => ({ sha256: "abc", data: Buffer.from("x") })), deleteMany: h.deleteFile },
    aiAction: { findFirst: vi.fn(async () => h.state.waiting) },
    aiConversation: { create: vi.fn(async () => ({ id: 9 })) },
    aiUsage: { create: h.usage, update: vi.fn(async () => ({})) },
    plan: {
      findFirst: vi.fn(async () => [...h.state.plans].sort((a, b) => b.planNo - a.planNo)[0] ?? null),
      findUnique: vi.fn(async ({ where }: { where: { planNo: number } }) => h.state.plans.find((p) => p.planNo === where.planNo) ?? null),
    },
  },
}));
vi.mock("@/lib/server/auth", () => ({ effectiveUser: (u: unknown) => u, hasPerm: () => true }));
vi.mock("@/lib/server/auditActor", () => ({ runAsSystem: (_: string, fn: () => unknown) => fn() }));
vi.mock("@/lib/server/inbox", () => ({ deliverToInbox: h.inbox }));
vi.mock("@/lib/server/ai/access", () => ({
  aiStatusFor: vi.fn(async () => ({ ok: h.state.aiOk })),
  getAiSettings: vi.fn(async () => ({ chatModel: "m", actionsPaused: false, apiKeyEnc: "k" })),
  apiKeyOf: () => "key",
}));
vi.mock("@/lib/server/ai/agent", () => ({ apiErrorText: (e: unknown) => String(e), usageTokens: () => ({ inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }) }));
vi.mock("@/lib/server/ai/changes", () => ({ handleWriteCall: h.write, ctxFor: (user: unknown, o: unknown) => ({ user, ...(o as object) }) }));
vi.mock("@/lib/server/ai/files", () => ({
  storeAiFile: vi.fn(async (_u: unknown, f: File) => ({ ok: true, file: { id: 3, name: f.name, kind: h.state.fileKind, size: f.size } })),
  linkFiles: vi.fn(async () => {}),
  sheetsOf: () => h.state.sheets,
}));
vi.mock("@/lib/server/ai/tools/imports", () => ({ importWeeklyPlanTool: { name: "import_weekly_plan" } }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: h.claudeCall };
  },
}));

import { emailPlanImport } from "@/lib/server/emailPlanImport";
import { POST } from "@/app/api/integrations/email-plan/route";

const NOW = new Date("2026-11-21T10:00:00Z");
const file = (name = "plan.xlsx") => new File([new Uint8Array([80, 75, 3, 4])], name);
const input = (o: Partial<{ subject: string; body: string; from: string; fileName: string }> = {}) => ({ subject: "", body: "", from: "planner@x.com", file: file(o.fileName), fileName: o.fileName ?? "plan.xlsx", ...o });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h.state, { waiting: null, sheets: ["week-28"], claude: null, aiOk: true, fileKind: "excel" });
  h.claudeCall.mockImplementation(async () => ({ usage: {}, content: [{ type: "tool_use", input: h.state.claude }] }));
});

describe("emailPlanImport", () => {
  it("makes a card for the owner from the subject, without Claude", async () => {
    const r = await emailPlanImport(input({ subject: "Plan 28 - 22/11/2026" }), NOW);
    expect(r).toMatchObject({ ok: true, planNo: 28, startDate: "2026-11-22", by: "rule", actionId: 77 });
    expect(h.claudeCall).not.toHaveBeenCalled();
    // a proposal only — never allowed to run on its own
    expect(h.write.mock.calls[0][1]).toEqual({ fileId: 3, planNo: 28, startDate: "2026-11-22" });
    expect(h.write.mock.calls[0][3]).toMatchObject({ allowAuto: false, toolUseId: null });
    const item = h.inbox.mock.calls[0][0][0] as { userId: number; actionIds: number[]; title: string };
    expect(item).toMatchObject({ userId: 1, actionIds: [77], title: "Weekly plan 28 arrived by e-mail" });
  });

  it("asks Claude for what the rules leave open, keeping the rules' number", async () => {
    h.state.claude = { planNo: 99, startDate: "2026-11-22", sure: true, note: "date in the body" };
    const r = await emailPlanImport(input({ subject: "this week's plan", body: "starts Sunday 22 Nov" }), NOW);
    expect(r).toMatchObject({ ok: true, planNo: 28, startDate: "2026-11-22", by: "claude" });
    expect(h.claudeCall).toHaveBeenCalledOnce();
    expect(h.usage).toHaveBeenCalledOnce();
  });

  it("tells the owner instead when Claude is not sure", async () => {
    h.state.sheets = ["Sheet1"];
    h.state.claude = { planNo: null, startDate: null, sure: false, note: "no week named" };
    const r = await emailPlanImport(input({ subject: "plan" }), NOW);
    expect(r).toMatchObject({ ok: false, status: 422 });
    expect(h.write).not.toHaveBeenCalled();
    expect((h.inbox.mock.calls[0][0][0] as { title: string }).title).toBe("A weekly plan e-mail needs you");
  });

  it("does not call Claude when the assistant is off — tells the owner", async () => {
    h.state.aiOk = false;
    const r = await emailPlanImport(input({ subject: "Plan 28" }), NOW);
    expect(r.ok).toBe(false);
    expect(h.claudeCall).not.toHaveBeenCalled();
    expect(h.inbox).toHaveBeenCalledOnce();
  });

  it("refuses a week far from today", async () => {
    const r = await emailPlanImport(input({ subject: "Plan 28 - 01/03/2027" }), NOW);
    expect(r).toMatchObject({ ok: false });
    expect(h.write).not.toHaveBeenCalled();
  });

  it("warns on the card when the plan is already imported", async () => {
    const r = await emailPlanImport(input({ subject: "Plan 27 - 15/11/2026" }), NOW);
    expect(r).toMatchObject({ ok: true });
    expect((r as { warnings: string[] }).warnings[0]).toMatch(/already imported/);
  });

  it("answers with the waiting card when the same file comes twice", async () => {
    h.state.waiting = { id: 50, input: { planNo: 28, startDate: "2026-11-22" } };
    const r = await emailPlanImport(input({ subject: "Plan 28 - 22/11/2026" }), NOW);
    expect(r).toMatchObject({ ok: true, duplicate: true, actionId: 50 });
    expect(h.write).not.toHaveBeenCalled();
    expect(h.inbox).not.toHaveBeenCalled();
    expect(h.deleteFile).toHaveBeenCalled();
  });

  it("refuses a file that is not a workbook", async () => {
    h.state.fileKind = "pdf";
    const r = await emailPlanImport(input({ subject: "Plan 28 - 22/11/2026", fileName: "plan.pdf" }), NOW);
    expect(r).toMatchObject({ ok: false, status: 422 });
    expect(h.deleteFile).toHaveBeenCalled();
  });

  it("does nothing without an owner", async () => {
    const owners = h.state.owners;
    h.state.owners = [];
    const r = await emailPlanImport(input({ subject: "Plan 28 - 22/11/2026" }), NOW);
    h.state.owners = owners;
    expect(r).toMatchObject({ ok: false, status: 409 });
  });
});

describe("the route", () => {
  const KEY = "k".repeat(40);
  const req = (auth: string | null, withFile = true) => {
    const fd = new FormData();
    fd.set("subject", "Plan 28 - 22/11/2026");
    if (withFile) fd.set("file", file());
    return new Request("https://atc/api/integrations/email-plan", { method: "POST", body: fd, headers: auth ? { authorization: auth } : {} });
  };

  it("is off while the key is not set", async () => {
    vi.stubEnv("EMAIL_IMPORT_KEY", "");
    expect((await POST(req(`Bearer ${KEY}`))).status).toBe(503);
    vi.unstubAllEnvs();
  });

  it("refuses a wrong or missing key", async () => {
    vi.stubEnv("EMAIL_IMPORT_KEY", KEY);
    expect((await POST(req(null))).status).toBe(401);
    expect((await POST(req(`Bearer ${"x".repeat(40)}`))).status).toBe(401);
    expect(h.write).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("asks for the attachment, then makes the card", async () => {
    vi.stubEnv("EMAIL_IMPORT_KEY", KEY);
    expect((await POST(req(`Bearer ${KEY}`, false))).status).toBe(400);
    const res = await POST(req(`Bearer ${KEY}`));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ ok: true, planNo: 28 });
    vi.unstubAllEnvs();
  });
});
