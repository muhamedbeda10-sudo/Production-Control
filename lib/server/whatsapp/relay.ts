import "server-only";
import { envSecret, secretOk } from "@/lib/server/scheduler";
import { cardText, relaySender, splitText, type WaKind } from "@/lib/domain/whatsapp";
import type { RelayMessage } from "@/lib/schemas/whatsapp";
import { type FetchedMedia } from "./client";
import { AI_PHOTO_MAX_BYTES } from "@/lib/domain/photoOutput";
import { receive, type Outbox } from "./inbound";

// The relay of a linked WhatsApp (ADR 0064; Beda 12-12, while only his own number is there): Hermes, beside the app
// on the server, holds Beda's WhatsApp as a linked device and posts each message a registered number sends him to
// app/api/whatsapp/relay; the replies go back in the response and Hermes sends them. Hermes never writes the
// database and its own agent never sees these messages: the app answers as the person, as on the factory number.

/** The relay's shared key (`WHATSAPP_INBOUND_KEY` on the server and in Hermes's settings); none = the relay is off. */
export const relayKey = (): string | null => envSecret("WHATSAPP_INBOUND_KEY");

/** Whether a request carries the relay's key (`X-WhatsApp-Key`). */
export const relayKeyOk = (sent: string | null): boolean => secretOk(sent, relayKey());

/** One relayed message answered: the replies to send, in order (none = send nothing: a number the channel does not
 *  answer, or a chat that is not about the factory's work). */
export async function relayMessage(m: RelayMessage): Promise<string[]> {
  const from = relaySender(m.from);
  if (!from) return [];
  const photo = m.media.find((x) => x.dataBase64);
  const kind: WaKind = photo ? "image" : m.text.trim() ? "text" : "other";
  const said: string[] = [];
  const out: Outbox = {
    say: async (t) => { said.push(...splitText(t)); },
    card: async (c) => { said.push(cardText(c)); },
    seen: () => undefined,
    said,
  };
  const known = await receive(
    { id: m.messageId, from, via: "relay", kind, text: m.text, type: m.type ?? (m.media[0]?.mimeType.split("/")[0] || "text"), photo: photo && (async () => photoOf(photo.dataBase64!)) },
    out,
  );
  return known ? said : [];
}

function photoOf(base64: string): FetchedMedia {
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > AI_PHOTO_MAX_BYTES) return { ok: false, reason: "size" };
  return { ok: true, bytes, mimeType: "" };
}
