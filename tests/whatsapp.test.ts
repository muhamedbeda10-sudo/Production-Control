import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WaInbound } from "@/lib/domain/whatsapp";

// The factory's WhatsApp number (ADR 0079, #535): the webhook's gate (Meta's signature), the settings, and one
// message taken from the person whose account carries the sending number: a paper's photo or words kept as a
// waiting paper for Hermes, no model in the app (ADR 0079, #592).

const h = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  waMsg: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
  paper: { create: vi.fn() },
  flag: vi.fn(),
  acting: vi.fn(),
  sent: [] as unknown[],
  after: vi.fn(),
  fetch: vi.fn(),
  errors: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: h.after }));
vi.mock("@/lib/db", () => ({ prisma: { user: h.user, whatsAppMessage: h.waMsg, waitingPaper: h.paper } }));
vi.mock("@/lib/server/auth", () => ({ actingAs: h.acting }));
vi.mock("@/lib/server/flags", () => ({ flag: h.flag }));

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
const msg = (over: Partial<WaInbound> = {}): WaInbound => ({ waId: "wamid.1", from: "966551234567", to: "1234567", at: new Date(), kind: "text", text: "BOD1 صبح 40 قطعة", type: "text", ...over });
/** What the number sent: each message's text. */
const said = () => h.sent.map((m) => (m as { text: { body: string } }).text.body);
const photoMsg = (id: string, over: Partial<WaInbound> = {}) => msg({ kind: "image", text: "", type: "image", image: { id, mimeType: "image/jpeg" }, ...over });
/** Meta's Graph API with one photo (media id → its bytes at a lookaside address). */
const withPhoto = (id: string, bytes: number[], url = "https://lookaside.fbsbx.com/whatsapp/1") =>
  h.fetch.mockImplementation(async (u: string | URL, init?: RequestInit) => {
    const s = String(u);
    if (s === url) return new Response(new Uint8Array(bytes));
    if (s.endsWith(`/${id}`)) return Response.json({ url, mime_type: "image/png", file_size: bytes.length });
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body && body.status !== "read") h.sent.push(body);
    return new Response("{}");
  });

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
  h.paper.create.mockResolvedValue({ id: 12 });
});

describe("ADR 0079: the webhook's gate is Meta's signature", () => {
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

describe("ADR 0079: a message is kept as a waiting paper of the person whose account carries the number", () => {
  it("takes nothing from a number on no account, a deactivated one, or one the flag is not open to", async () => {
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
  it("keeps a photo as a waiting paper, its type read from its bytes, and tells the sender its number", async () => {
    withPhoto("1001", JPEG);
    await handleInbound(cfg, photoMsg("1001", { text: "الوردية الصبح" }));
    expect(h.errors).toEqual([]);
    expect(h.acting).toHaveBeenCalledWith(7, expect.any(Function));
    const data = h.paper.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ messageId: 1, senderId: 7, kind: "image", text: "الوردية الصبح", photoType: "image/jpeg", size: 4 });
    expect(data.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(said()).toEqual(["✅ استلمت الورقة رقم 12، هتتسجل في التطبيق خلال دقايق."]);
    expect((h.sent[0] as { context: unknown }).context).toEqual({ message_id: "wamid.1" });
    expect(h.waMsg.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { status: "answered", error: undefined } });
  });
  it("refuses a file that is no photo, and one Meta keeps elsewhere, without keeping anything", async () => {
    withPhoto("1002", [0x25, 0x50, 0x44, 0x46]);
    await handleInbound(cfg, photoMsg("1002"));
    expect(said()).toEqual(["الصورة لازم تكون JPG أو PNG."]);
    withPhoto("1003", JPEG, "https://evil.example/x");
    await handleInbound(cfg, photoMsg("1003", { waId: "wamid.3" }));
    expect(said()[1]).toContain("مقدرتش أستلم");
    expect(h.paper.create).not.toHaveBeenCalled();
  });
  it("keeps words sent to the factory's number as a waiting paper too, and says a voice note is not heard", async () => {
    await handleInbound(cfg, msg());
    expect(h.paper.create).toHaveBeenCalledWith({ data: { messageId: 1, senderId: 7, kind: "text", text: "BOD1 صبح 40 قطعة" }, select: { id: true } });
    expect(said()).toEqual(["✅ استلمت رسالتك رقم 12، هتتسجل في التطبيق خلال دقايق."]);
    await handleInbound(cfg, msg({ waId: "wamid.2", kind: "other", text: "", type: "audio" }));
    expect(said()[1]).toContain("رسايل صوتية");
    expect(h.paper.create).toHaveBeenCalledTimes(1);
  });
  it("takes a message Meta repeats once", async () => {
    const { Prisma } = await import("@prisma/client");
    h.waMsg.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6" }));
    await handleInbound(cfg, msg());
    expect(h.paper.create).not.toHaveBeenCalled();
    expect(h.sent).toEqual([]);
  });
  it("tells the sender to send it again when keeping it fails, the reason in the server's log only", async () => {
    withPhoto("1004", JPEG);
    h.paper.create.mockRejectedValueOnce(new Error("database down"));
    await handleInbound(cfg, photoMsg("1004"));
    expect(said()).toEqual([expect.stringContaining("ابعتها تاني")]);
    expect(said()[0]).not.toContain("database");
    expect(h.waMsg.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { status: "failed", error: "database down" } });
  });
});

describe("ADR 0079: the relay of a linked WhatsApp (Hermes on the owner's own number)", () => {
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
  it("keeps a relayed photo by its bytes and hands back the reply; keeps no words (a personal chat); nothing for an unknown number", async () => {
    const b64 = Buffer.from(JPEG).toString("base64");
    expect(await replies(await relay({ messageId: "m2", from: "966551234567@s.whatsapp.net", text: "", media: [{ mimeType: "image/png", dataBase64: b64 }] })))
      .toEqual(["✅ استلمت الورقة رقم 12، هتتسجل في التطبيق خلال دقايق."]);
    expect(h.paper.create.mock.calls[0][0].data).toMatchObject({ kind: "image", photoType: "image/jpeg" });
    expect(h.waMsg.create).toHaveBeenCalledWith({ data: { waId: "m2", userId: 7, kind: "image", via: "relay" }, select: { id: true } });
    expect(h.waMsg.update.mock.calls.at(-1)![0].data.replies).toHaveLength(1);
    expect(await replies(await relay({ messageId: "m3", from: "966551234567", text: "ازيك يا هندسة" }))).toEqual([]);
    expect(h.waMsg.update.mock.calls.at(-1)![0].data).toMatchObject({ status: "ignored", replies: [] });
    // nor a voice note or a file: nothing is said back on Beda's own number
    expect(await replies(await relay({ messageId: "m3b", from: "966551234567", text: "", type: "audio", media: [{ mimeType: "audio/ogg" }] }))).toEqual([]);
    h.user.findUnique.mockResolvedValueOnce(null);
    expect(await replies(await relay({ messageId: "m4", from: "201009999999", text: "ازيك" }))).toEqual([]);
    expect(await replies(await relay({ messageId: "m5", from: "123@lid", text: "ازيك" }))).toEqual([]);
    expect(h.paper.create).toHaveBeenCalledTimes(1);
  });
  it("hands a repeat of a message the same replies, without keeping it again", async () => {
    const { Prisma } = await import("@prisma/client");
    h.waMsg.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6" }));
    h.waMsg.findUnique.mockResolvedValue({ replies: ["✅ استلمت الورقة رقم 12، هتتسجل في التطبيق خلال دقايق."] });
    expect(await replies(await relay({ messageId: "m2", from: "966551234567", text: "" }))).toHaveLength(1);
    expect(h.paper.create).not.toHaveBeenCalled();
  });
});
