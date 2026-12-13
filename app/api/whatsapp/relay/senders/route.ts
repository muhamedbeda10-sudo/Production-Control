import { relayKey, relayKeyOk } from "@/lib/server/whatsapp/relay";
import { openNumbers } from "@/lib/server/whatsapp/inbound";

// The numbers the relay passes on (ADR 0079): the active accounts with a WhatsApp number that the `whatsapp` flag is
// open to. Hermes reads it every few minutes and relays these only; every other chat stays Beda's own. Gated by the
// relay's key alone (tests/guards/access.test.ts, CHANNEL_ONLY); off (404) until WHATSAPP_INBOUND_KEY is set.

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!relayKey()) return new Response("Not found.", { status: 404 });
  if (!relayKeyOk(request.headers.get("x-whatsapp-key"))) return new Response("Not allowed.", { status: 401 });
  return Response.json({ numbers: await openNumbers() });
}
