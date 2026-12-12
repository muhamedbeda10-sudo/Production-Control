import { relayMessageSchema, RELAY_MAX_BASE64 } from "@/lib/schemas/whatsapp";
import { relayKey, relayKeyOk, relayMessage } from "@/lib/server/whatsapp/relay";

// The relay of a linked WhatsApp (ADR 0064): Hermes on the server posts each message a registered number sent Beda's
// own WhatsApp; the answer is the replies to send back ({"replies":[{"text"}]}, empty = nothing). No person is signed
// in (proxy.ts lets /api/whatsapp through): the relay's key is this route's one gate (tests/guards/access.test.ts,
// CHANNEL_ONLY); the person it then acts as is the account carrying the sender's number (lib/server/whatsapp/inbound.ts).
// Off (404) until WHATSAPP_INBOUND_KEY is set on the server.

export const dynamic = "force-dynamic";
// the answer is waited for: a question with look-ups can take minutes
export const maxDuration = 800;

/** A message with one photo as base64, and its words. */
const MAX_BODY = RELAY_MAX_BASE64 + 64 * 1024;

export async function POST(request: Request) {
  if (!relayKey()) return new Response("Not found.", { status: 404 });
  if (!relayKeyOk(request.headers.get("x-whatsapp-key"))) return new Response("Not allowed.", { status: 401 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return new Response("Too large.", { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return new Response("Too large.", { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad request.", { status: 400 });
  }
  const parsed = relayMessageSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Not a relayed message." }, { status: 400 });
  const replies = await relayMessage(parsed.data);
  return Response.json({ replies: replies.map((text) => ({ text })) });
}
