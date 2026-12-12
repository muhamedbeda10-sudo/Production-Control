import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { SECRET_RE } from "@/lib/server/scheduler";
import type { WaOut } from "@/lib/domain/whatsapp";

// The factory's WhatsApp number on Meta's Cloud API (ADR 0062): its settings from the server's environment, the
// webhook's signature check, and the three calls the app makes (send a message, mark one read, fetch a photo).
// The secrets live in the server's environment only (Coolify); none is ever logged or sent back.

/** Meta's Graph API version the app speaks (a version lives about two years; docs/features/whatsapp.md). */
export const GRAPH = "https://graph.facebook.com/v23.0";

export interface WaConfig {
  /** The system user's permanent token (whatsapp_business_messaging). */
  token: string;
  /** The Meta app's secret: what Meta signs each webhook with. */
  appSecret: string;
  /** The word Meta sends back when the webhook is set up. */
  verifyToken: string;
  /** The factory number's id at Meta (WhatsApp → API Setup). */
  phoneNumberId: string;
}

/** The settings when all four are set and look right, else null (the channel is off: the route answers 404). */
export function waConfig(env: Readonly<Record<string, string | undefined>> = process.env): WaConfig | null {
  const token = env.WHATSAPP_ACCESS_TOKEN ?? "";
  const appSecret = env.WHATSAPP_APP_SECRET ?? "";
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID ?? "";
  // a word the owner makes up: as long and as plain as the app's other secrets (lib/server/scheduler.ts envSecret)
  const verifyToken = SECRET_RE.test(env.WHATSAPP_VERIFY_TOKEN ?? "") ? env.WHATSAPP_VERIFY_TOKEN! : null;
  if (!/^[A-Za-z0-9_-]{40,1000}$/.test(token) || !/^[0-9a-f]{32}$/i.test(appSecret) || !/^\d{6,20}$/.test(phoneNumberId) || !verifyToken) return null;
  return { token, appSecret, verifyToken, phoneNumberId };
}

/** Whether Meta signed this body (`X-Hub-Signature-256: sha256=<hex>`, HMAC-SHA256 of the raw body with the app's
 *  secret), compared in constant time. */
export function signatureOk(rawBody: string, header: string | null, appSecret: string): boolean {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header ?? "");
  if (!m) return false;
  const want = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return timingSafeEqual(Buffer.from(m[1], "hex"), want);
}

/** Whether the verify token Meta sent is ours, compared in constant time (as hashes: equal lengths). */
export function verifyTokenOk(sent: string | null, ours: string): boolean {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return sent !== null && timingSafeEqual(h(sent), h(ours));
}

const TIMEOUT_MS = 20_000;

async function graph(cfg: WaConfig, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${GRAPH}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${cfg.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** Meta's own reason for a refused call (its error's message and code), never the token. */
async function refusal(r: Response): Promise<string> {
  const e = ((await r.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null)?.error;
  return `WhatsApp ${r.status}${e?.code ? ` (${e.code})` : ""}: ${(e?.message ?? r.statusText).slice(0, 300)}`;
}

/** Send one message; throws Meta's reason when refused. */
export async function sendMessage(cfg: WaConfig, message: WaOut): Promise<void> {
  const r = await graph(cfg, `${cfg.phoneNumberId}/messages`, { method: "POST", body: JSON.stringify(message) });
  if (!r.ok) throw new Error(await refusal(r));
}

/** Mark a message read (blue ticks) and show "typing…" while the answer is made (up to 25 s, or until the answer).
 *  Best effort: a failure here changes nothing. */
export async function markReadTyping(cfg: WaConfig, waId: string): Promise<void> {
  await graph(cfg, `${cfg.phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: waId, typing_indicator: { type: "text" } }),
  }).catch(() => undefined);
}

/** The largest photo taken: the Claude API's limit for one image is 5 MB as base64, which is 4/3 of the file. */
export const MAX_IMAGE_BYTES = Math.floor((5 * 1024 * 1024 * 3) / 4);

export type FetchedMedia = { ok: true; bytes: Buffer; mimeType: string } | { ok: false; reason: "size" | "failed"; error?: string };

/** A photo a person sent: its address from Meta, then its bytes (both with the token). Bigger than the limit is
 *  refused before it is downloaded where Meta says its size. */
export async function fetchMedia(cfg: WaConfig, mediaId: string): Promise<FetchedMedia> {
  if (!/^\d{1,30}$/.test(mediaId)) return { ok: false, reason: "failed", error: "bad media id" };
  const meta = await graph(cfg, mediaId);
  if (!meta.ok) return { ok: false, reason: "failed", error: await refusal(meta) };
  const info = (await meta.json()) as { url?: string; mime_type?: string; file_size?: number };
  if ((info.file_size ?? 0) > MAX_IMAGE_BYTES) return { ok: false, reason: "size" };
  // the file is only ever on Meta's own media host
  const url = new URL(info.url ?? "");
  if (url.protocol !== "https:" || !/(^|\.)(fbcdn\.net|whatsapp\.net|facebook\.com|fbsbx\.com)$/.test(url.hostname)) return { ok: false, reason: "failed", error: "media URL not on Meta's host" };
  const file = await fetch(url, { headers: { Authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!file.ok) return { ok: false, reason: "failed", error: `media download ${file.status}` };
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, reason: "size" };
  return { ok: true, bytes, mimeType: (info.mime_type ?? "").split(";")[0].trim() };
}
