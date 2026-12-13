import { after } from "next/server";
import { inboundMessages } from "@/lib/domain/whatsapp";
import { signatureOk, verifyTokenOk, waConfig } from "@/lib/server/whatsapp/client";
import { handleInbound } from "@/lib/server/whatsapp/inbound";

// The factory's WhatsApp number (ADR 0079, #535): Meta's webhook, with no sign-in (proxy.ts lets it through).
//   GET  — Meta's check when the webhook is set up: it sends the verify token and gets its challenge back.
//   POST — the messages people send. Meta's signature over the raw body is checked before anything is read; the
//          answer is 200 at once (Meta repeats a webhook that is slow or fails) and each message is taken after it, as
//          the person whose account carries the sending number: a paper waits for Hermes (lib/server/whatsapp/inbound.ts,
//          ADR 0079).
// The channel is off (404) until its four settings are on the server (docs/features/whatsapp.md), and for each
// account until the owner opens the `whatsapp` flag to it.

export const dynamic = "force-dynamic";
// the messages are taken after the response: a photo is fetched from Meta first
export const maxDuration = 60;

/** A webhook's body is a few kilobytes; a photo comes as an id, never in the body. */
const MAX_BODY = 512 * 1024;

const gone = () => new Response("Not found.", { status: 404 });

export async function GET(request: Request) {
  const cfg = waConfig();
  if (!cfg) return gone();
  const q = new URL(request.url).searchParams;
  if (q.get("hub.mode") !== "subscribe" || !verifyTokenOk(q.get("hub.verify_token"), cfg.verifyToken)) return new Response("Not allowed.", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: Request) {
  const cfg = waConfig();
  if (!cfg) return gone();
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return new Response("Too large.", { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return new Response("Too large.", { status: 413 });
  // Meta's signature is this route's one gate: no person is signed in (tests/guards/access.test.ts, CHANNEL_ONLY)
  if (!signatureOk(raw, request.headers.get("x-hub-signature-256"), cfg.appSecret)) return new Response("Not allowed.", { status: 401 });
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad request.", { status: 400 });
  }
  const messages = inboundMessages(payload);
  // one after another here; a person's messages in other webhooks wait their turn (lib/server/whatsapp/inbound.ts)
  if (messages.length > 0) after(async () => {
    for (const m of messages) await handleInbound(cfg, m);
  });
  return new Response("OK", { status: 200 });
}
