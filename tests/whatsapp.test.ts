import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WaInbound } from "@/lib/domain/whatsapp";

// The factory's WhatsApp number (ADR 0064, #535): the webhook's gate (Meta's signature), the settings, and one
// message answered as the person whose account carries the sending number — through the same assistant turn and the
// same card decision as the app's chat.

const h = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  waMsg: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
  aiAction: { findMany: vi.fn() },
  conv: { findFirst: vi.fn() },
  aiFile: { create: vi.fn() },
  flag: vi.fn(),
  acting: vi.fn(),
  decide: vi.fn(),
  open: vi.fn(), prepare: vi.fn(), answer: vi.fn(), abandon: vi.fn(),
  sent: [] as unknown[],
  after: vi.fn(),
  fetch: vi.fn(),
  errors: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: h.after }));
vi.mock("@/lib/db", () => ({ prisma: { user: h.user, whatsAppMessage: h.waMsg, aiConversation: h.conv, aiFile: h.aiFile, aiAction: h.aiAction } }));
vi.mock("@/lib/server/auth", () => ({ actingAs: h.acting }));
vi.mock("@/lib/server/flags", () => ({ flag: h.flag }));
vi.mock("@/lib/server/ai/actions", () => ({ decideAiAction: h.decide }));
vi.mock("@/lib/server/ai/tools", () => ({ AI_ACTIONS: new Map([["propose_record_papers", {}]]) }));
vi.mock("@/lib/server/ai/turn", () => ({ openTurn: h.open, prepareTurn: h.prepare, answerTurn: h.answer, abandonTurn: h.abandon }));

const { signatureOk, waConfig } = await import("@/lib/server/whatsapp/client");
const { handleInbound } = await import("@/lib/server/whatsapp/inbound");
const route = await import("@/app/api/whatsapp/route");
const relayRoute = await import("@/app/api/whatsapp/relay/route");
const sendersRoute = await import("@/app/api/whatsapp/relay/senders/route");

const SECRET = "0123456789abcdef0123456789abcdef";
const ENV = {
  WHATSAPP_ACCESS_TOKEN: `EAA${"x".repeat(60)}`, WHATSAPP_APP_SECRET: SECRET, WHATSAPP_VERIFY_TOKEN: "v".repeat(32), WHATSAPP_PHONE_NUMBER_ID: "1234567",
};
const cfg = waConfig(ENV)!;
const sign = (body: string) => `sha256=${createHmac("sha256", SECRET).update(body, "utf8").digest("hex")}`;
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const sara = { id: 7, name: "Sara", isOwner: false, active: true };
const msg = (over: Partial<WaInbound> = {}): WaInbound => ({ waId: "wamid.1", from: "966551234567", to: "1234567", at: new Date(), kind: "text", text: "كام قطعة اتقصت النهارده؟", type: "text", ...over });
/** What the number sent: each message's text body or button body. */
const said = () => h.sent.map((m) => (m as { text?: { body: string }; interactive?: { body: { text: string } } }).text?.body ?? (m as { interactive: { body: { text: string } } }).interactive?.body.text);

beforeEach(() => {
  vi.resetAllMocks();
  h.sent = [];
  h.errors = [];
  Object.assign(process.env, ENV);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { h.errors.push(a.map(String).join(" ")); });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  // Meta's Graph API: every message sent is recorded; a read mark answers ok
  h.fetch.mockImplementation(async (_url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body && body.status !== "read") h.sent.push(body);
    return new Response("{}", { status: 200 });
  });
  vi.stubGlobal("fetch", h.fetch);
  h.user.findUnique.mockResolvedValue(sara);
  h.flag.mockResolvedValue(true);
  h.acting.mockImplementation(async (_id: number, fn: (u: unknown) => Promise<unknown>) => fn(sara));
  h.waMsg.create.mockResolvedValue({ id: 1 });
  h.waMsg.update.mockResolvedValue({});
  h.conv.findFirst.mockResolvedValue({ id: 31 });
  h.open.mockResolvedValue({ ok: true, conversation: { id: 31 }, usage: { id: 5 } });
  h.prepare.mockResolvedValue({ prepared: true });
  h.answer.mockResolvedValue({ costUsd: 0.01, totalMs: 900, text: "**40** قطعة." });
});

describe("ADR 0064: the webhook's gate is Meta's signature", () => {
  it("takes only a body signed with the app's secret", () => {
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    expect(signatureOk(body, sign(body), SECRET)).toBe(true);
    expect(signatureOk(`${body} `, sign(body), SECRET)).toBe(false);
    expect(signatureOk(body, sign(body).replace("sha256=", "sha1="), SECRET)).toBe(false);
    expect(signatureOk(body, null, SECRET)).toBe(false);
  });
  it("is off until the four settings are on the server, and each looks right", () => {
    expect(waConfig(ENV)).toEqual({ token: ENV.WHATSAPP_ACCESS_TOKEN, appSecret: SECRET, verifyToken: ENV.WHATSAPP_VERIFY_TOKEN, phoneNumberId: "1234567" });
    for (const k of Object.keys(ENV)) expect(waConfig({ ...ENV, [k]: "" }), k).toBeNull();
    expect(waConfig({ ...ENV, WHATSAPP_VERIFY_TOKEN: "short" })).toBeNull();
  });
  it("answers Meta's set-up check with the challenge only for the verify token", async () => {
    const url = (token: string) => `https://atc.example/api/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=777`;
    const ok = await route.GET(new Request(url(ENV.WHATSAPP_VERIFY_TOKEN)));
    expect([ok.status, await ok.text()]).toEqual([200, "777"]);
    expect((await route.GET(new Request(url("wrong")))).status).toBe(403);
  });
  it("refuses an unsigned or wrongly signed body before reading it, and answers a signed one at once, the work after", async () => {
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "1234567" }, messages: [{ from: "966551234567", id: "wamid.9", type: "text", text: { body: "hi" } }] } }] }] });
    const post = (sig: string | null) => route.POST(new Request("https://atc.example/api/whatsapp", { method: "POST", body, headers: sig ? { "x-hub-signature-256": sig } : {} }));
    expect((await post(null)).status).toBe(401);
    expect((await post(sign("other"))).status).toBe(401);
    expect(h.after).not.toHaveBeenCalled();
    expect((await post(sign(body))).status).toBe(200);
    expect(h.after).toHaveBeenCalledTimes(1);
    await h.after.mock.calls[0][0]();
    expect(h.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { whatsapp: "966551234567" } }));
  });
  it("is not there at all while the channel is not set up", async () => {
    delete process.env.WHATSAPP_APP_SECRET;
    expect((await route.POST(new Request("https://atc.example/api/whatsapp", { method: "POST", body: "{}" }))).status).toBe(404);
    expect((await route.GET(new Request("https://atc.example/api/whatsapp"))).status).toBe(404);
  });
});

describe("ADR 0064: a message is answered as the person whose account carries the number", () => {
  it("gives nothing to a number on no account, a deactivated one, or one the flag is not open to", async () => {
    h.user.findUnique.mockResolvedValueOnce(null);
    await handleInbound(cfg, msg());
    h.user.findUnique.mockResolvedValueOnce({ ...sara, active: false });
    await handleInbound(cfg, msg());
    h.flag.mockResolvedValueOnce(false);
    await handleInbound(cfg, msg());
    expect(h.acting).not.toHaveBeenCalled();
    expect(h.sent).toEqual([]);
    expect(h.waMsg.create).not.toHaveBeenCalled();
  });
  it("asks the assistant as that person on today's WhatsApp chat, and sends the answer plain, quoting the message", async () => {
    await handleInbound(cfg, msg());
    expect(h.errors).toEqual([]);
    expect(h.acting).toHaveBeenCalledWith(7, expect.any(Function));
    expect(h.open).toHaveBeenCalledWith({ user: sara, conversationId: 31, question: "كام قطعة اتقصت النهارده؟", channel: "whatsapp" });
    expect(h.prepare.mock.calls[0][1]).toMatchObject({ channelNote: expect.stringContaining("WhatsApp"), images: [] });
    expect(said()).toEqual(["*40* قطعة."]);
    expect((h.sent[0] as { context: unknown }).context).toEqual({ message_id: "wamid.1" });
    expect(h.waMsg.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { status: "answered", conversationId: 31 } });
  });
  it("sends each card the answer proposed with its Confirm / Reject buttons", async () => {
    h.answer.mockImplementation(async (_p: unknown, o: { events: { action: (c: object) => void } }) => {
      o.events.action({ id: 42, title: "Record 3 rows", summary: "From the paper", changes: [{ label: "MO 1234 part 12", after: "40" }], status: "proposed" });
      return { costUsd: 0.02, totalMs: 1000, text: "جهزت كارت بـ 3 صفوف." };
    });
    await handleInbound(cfg, msg());
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1]).toMatchObject({ type: "interactive", interactive: { action: { buttons: [{ reply: { id: "ai:approve:42" } }, { reply: { id: "ai:reject:42" } }] } } });
  });
  it("decides a card from its button as that person, and tells the outcome", async () => {
    h.decide.mockResolvedValue({ ok: true, card: { id: 42, title: "Record 3 rows", status: "executed", result: "3 rows recorded", error: null } });
    await handleInbound(cfg, msg({ kind: "button", text: "", type: "interactive", button: { approve: true, actionId: 42 } }));
    expect(h.decide).toHaveBeenCalledWith(sara, 42, true, expect.any(Map));
    expect(h.open).not.toHaveBeenCalled();
    expect(said()).toEqual(["✅ تم: «Record 3 rows» (#42)\n3 rows recorded"]);
    h.decide.mockResolvedValue({ ok: false, error: "That card is not there any more." });
    await handleInbound(cfg, msg({ waId: "wamid.2", kind: "button", text: "", type: "interactive", button: { approve: false, actionId: 99 } }));
    expect(said()[1]).toBe("That card is not there any more.");
  });
  it("answers a message Meta repeats once", async () => {
    const { Prisma } = await import("@prisma/client");
    h.waMsg.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6" }));
    await handleInbound(cfg, msg());
    expect(h.open).not.toHaveBeenCalled();
    expect(h.sent).toEqual([]);
  });
  it("says a voice note is not heard yet, and tells a person whose question in the app is still running to wait", async () => {
    await handleInbound(cfg, msg({ kind: "other", text: "", type: "audio" }));
    expect(said()[0]).toContain("رسايل صوتية");
    h.open.mockResolvedValue({ ok: false, status: 429, error: "One question at a time" });
    await handleInbound(cfg, msg({ waId: "wamid.3" }));
    expect(said()[1]).toContain("استنى الرد");
    expect(h.answer).not.toHaveBeenCalled();
  });
  it("hands a photo to the model and keeps it as the chat's file; refuses a type the model cannot read", async () => {
    h.fetch.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith("https://lookaside.fbsbx.com/")) return new Response(new Uint8Array(JPEG));
      if (u.endsWith("/1001")) return Response.json({ url: "https://lookaside.fbsbx.com/whatsapp/1001", mime_type: "image/png", file_size: 4 });
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (body && body.status !== "read") h.sent.push(body);
      return new Response("{}");
    });
    h.aiFile.create.mockResolvedValue({ id: 88 });
    await handleInbound(cfg, msg({ kind: "image", text: "", type: "image", image: { id: "1001", mimeType: "image/jpeg" } }));
    expect(h.open.mock.calls[0][0].question).toBe("سجّل الورقة دي.");
    // the type is the bytes', not what Meta said
    expect(h.aiFile.create.mock.calls[0][0].data).toMatchObject({ userId: 7, conversationId: 31, kind: "image", type: "image/jpeg", size: 4 });
    expect(h.prepare.mock.calls[0][1].images).toEqual([{ fileId: 88, mediaType: "image/jpeg", base64: "/9j/4A==" }]);
    h.fetch.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/1002")) return Response.json({ url: "https://evil.example/x", mime_type: "image/jpeg", file_size: 3 });
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (body && body.status !== "read") h.sent.push(body);
      return new Response("{}");
    });
    await handleInbound(cfg, msg({ waId: "wamid.4", kind: "image", text: "", type: "image", image: { id: "1002", mimeType: "image/jpeg" } }));
    expect(h.abandon).toHaveBeenCalled();
    expect(h.prepare).toHaveBeenCalledTimes(1);
  });
  it("answers a person's messages in the order they came, the next after the last's answer", async () => {
    const order: string[] = [];
    let release!: () => void;
    h.answer.mockImplementationOnce(async () => { order.push("first starts"); await new Promise<void>((r) => { release = r; }); order.push("first ends"); return { costUsd: 0, totalMs: 1, text: "1" }; });
    h.answer.mockImplementationOnce(async () => { order.push("second"); return { costUsd: 0, totalMs: 1, text: "2" }; });
    const a = handleInbound(cfg, msg({ waId: "wamid.a" }));
    const b = handleInbound(cfg, msg({ waId: "wamid.b" }));
    await vi.waitFor(() => expect(order).toEqual(["first starts"]));
    release();
    await Promise.all([a, b]);
    expect(order).toEqual(["first starts", "first ends", "second"]);
  });
  it("keeps the server's own trouble from the person, says when an answer stopped early, and sends them to the app for a card Meta refused", async () => {
    h.open.mockResolvedValueOnce({ ok: false, status: 503, error: "The server has no Claude API key — set ANTHROPIC_API_KEY" });
    await handleInbound(cfg, msg({ waId: "wamid.k" }));
    expect(said()[0]).not.toContain("ANTHROPIC");
    h.answer.mockImplementationOnce(async (_p: unknown, o: { events: { action: (c: object) => void } }) => {
      o.events.action({ id: 43, title: "Record", summary: "", changes: [], status: "proposed" });
      return { costUsd: 0, totalMs: 1, text: "نص الرد", error: "The answer took too long." };
    });
    h.fetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (body?.type === "interactive") return new Response(JSON.stringify({ error: { message: "bad", code: 100 } }), { status: 400 });
      if (body && body.status !== "read") h.sent.push(body);
      return new Response("{}");
    });
    await handleInbound(cfg, msg({ waId: "wamid.p" }));
    expect(said().slice(1)).toEqual(["نص الرد\n\n⚠️ الرد ده ماكملش للآخر.", "الكارت متبعتش هنا، افتحه في شات المساعد في التطبيق."]);
    expect(h.waMsg.update).toHaveBeenLastCalledWith({ where: { id: 1 }, data: { status: "answered", conversationId: 31, error: "The answer took too long." } });
  });
});

describe("ADR 0064: the relay of a linked WhatsApp (Hermes on the owner's own number)", () => {
  const KEY = "k".repeat(40);
  const relay = (body: unknown, key: string | null = KEY) =>
    relayRoute.POST(new Request("http://atc-app:3000/api/whatsapp/relay", { method: "POST", body: JSON.stringify(body), headers: key ? { "x-whatsapp-key": key } : {} }));
  const replies = async (r: Response) => ((await r.json()) as { replies: { text: string }[] }).replies.map((x) => x.text);
  beforeEach(() => { process.env.WHATSAPP_INBOUND_KEY = KEY; });

  it("is off with no key on the server, and takes only its key", async () => {
    delete process.env.WHATSAPP_INBOUND_KEY;
    expect((await relay({ messageId: "m1", from: "966551234567", text: "hi" })).status).toBe(404);
    process.env.WHATSAPP_INBOUND_KEY = KEY;
    expect((await relay({ messageId: "m1", from: "966551234567", text: "hi" }, null)).status).toBe(401);
    expect((await relay({ messageId: "m1", from: "966551234567", text: "hi" }, "x".repeat(40))).status).toBe(401);
    expect((await relay({ from: "966551234567" })).status).toBe(400);
    expect(h.user.findUnique).not.toHaveBeenCalled();
  });
  it("lists the numbers it passes on: active accounts with a number the flag is open to", async () => {
    h.user.findMany.mockResolvedValue([{ id: 7, isOwner: false, whatsapp: "966551234567" }, { id: 8, isOwner: false, whatsapp: "201001234567" }]);
    h.flag.mockImplementation(async (u: { id: number }) => u.id === 7);
    const r = await sendersRoute.GET(new Request("http://atc-app:3000/api/whatsapp/relay/senders", { headers: { "x-whatsapp-key": KEY } }));
    expect(await r.json()).toEqual({ numbers: ["966551234567"] });
    expect((await sendersRoute.GET(new Request("http://atc-app:3000/api/whatsapp/relay/senders"))).status).toBe(401);
  });
  it("answers as the person and hands the replies back (a card as text, confirmed in words); nothing for an unknown number", async () => {
    h.answer.mockImplementation(async (_p: unknown, o: { events: { action: (c: object) => void } }) => {
      o.events.action({ id: 42, title: "Record 3 rows", summary: "", changes: [{ label: "MO 1234 part 12", after: "40" }], status: "proposed" });
      return { costUsd: 0.02, totalMs: 1000, text: "جهزت كارت." };
    });
    const r = await relay({ messageId: "m2", from: "966551234567@s.whatsapp.net", text: "سجل 40 قطعة" });
    expect(await replies(r)).toEqual(["جهزت كارت.", expect.stringContaining("اكتب «تأكيد 42»")]);
    expect(h.prepare.mock.calls[0][1].channelNote).toContain("[silent]");
    expect(h.waMsg.create).toHaveBeenCalledWith({ data: { waId: "m2", userId: 7, kind: "text", via: "relay" }, select: { id: true } });
    expect(h.waMsg.update.mock.calls.at(-1)![0].data.replies).toHaveLength(2);
    h.user.findUnique.mockResolvedValueOnce(null);
    expect(await replies(await relay({ messageId: "m3", from: "201009999999", text: "ازيك" }))).toEqual([]);
    expect(await replies(await relay({ messageId: "m4", from: "123@lid", text: "ازيك" }))).toEqual([]);
  });
  it("decides the person's one open card from «تأكيد», and asks which when there are two", async () => {
    h.aiAction.findMany.mockResolvedValueOnce([{ id: 42 }]);
    h.decide.mockResolvedValue({ ok: true, card: { id: 42, title: "Record 3 rows", status: "executed", result: "3 rows recorded", error: null } });
    expect(await replies(await relay({ messageId: "m5", from: "966551234567", text: "تأكيد" }))).toEqual(["✅ تم: «Record 3 rows» (#42)\n3 rows recorded"]);
    expect(h.decide).toHaveBeenCalledWith(sara, 42, true, expect.any(Map));
    h.aiAction.findMany.mockResolvedValueOnce([{ id: 44 }, { id: 43 }]);
    expect(await replies(await relay({ messageId: "m6", from: "966551234567", text: "تأكيد" }))).toEqual([expect.stringContaining("أكتر من كارت")]);
    expect(await replies(await relay({ messageId: "m7", from: "966551234567", text: "إلغاء ٤٣" }))).toHaveLength(1);
    expect(h.decide).toHaveBeenLastCalledWith(sara, 43, false, expect.any(Map));
    expect(h.open).not.toHaveBeenCalled();
  });
  it("sends nothing back for a chat that is not about the factory's work", async () => {
    h.answer.mockResolvedValue({ costUsd: 0.001, totalMs: 300, text: "[silent]" });
    expect(await replies(await relay({ messageId: "m8", from: "966551234567", text: "ازيك يا هندسة" }))).toEqual([]);
    expect(h.waMsg.update).toHaveBeenLastCalledWith({ where: { id: 1 }, data: { status: "ignored", conversationId: 31, replies: [] } });
  });
  it("hands a repeat of a message the same replies, without asking again", async () => {
    const { Prisma } = await import("@prisma/client");
    h.waMsg.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6" }));
    h.waMsg.findUnique.mockResolvedValue({ replies: ["*40* قطعة."] });
    expect(await replies(await relay({ messageId: "m2", from: "966551234567", text: "سجل 40 قطعة" }))).toEqual(["*40* قطعة."]);
    expect(h.open).not.toHaveBeenCalled();
  });
  it("reads a relayed photo by its bytes", async () => {
    h.aiFile.create.mockResolvedValue({ id: 90 });
    const b64 = Buffer.from(JPEG).toString("base64");
    await relay({ messageId: "m9", from: "966551234567", text: "", media: [{ mimeType: "image/png", dataBase64: b64 }] });
    expect(h.prepare.mock.calls[0][1].images).toEqual([{ fileId: 90, mediaType: "image/jpeg", base64: b64 }]);
    await relay({ messageId: "m10", from: "966551234567", text: "", media: [{ mimeType: "image/jpeg", dataBase64: Buffer.from("%PDF-1.4").toString("base64") }] });
    expect(h.prepare).toHaveBeenCalledTimes(1);
  });
});
