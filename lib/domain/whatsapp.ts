// The factory's WhatsApp (ADR 0079, #535, #592): what the number takes from Meta's webhook and what it
// sends back, as plain data. Pure: no fetch, no database (lib/server/whatsapp/ does those).
//
// Meta's Cloud API: a message a person sends reaches the app as a webhook (entry[].changes[].value.messages[]); the
// app answers inside the 24-hour window that message opens, as a free service message (text). The app never starts a
// conversation (that needs paid templates).
// The relay (Beda 12-12, while only his own number is there): a WhatsApp linked elsewhere (Hermes on the server, on
// Beda's own number) posts each message from a registered number to the app and sends back the replies it is given.
// No model reads a message in the app (ADR 0079): a paper waits for Hermes, who records it through the API.

/** WhatsApp's limits on what is sent (Cloud API): a text. */
export const WA_LIMITS = { text: 4096 } as const;

/** A number as kept on the account and as Meta writes `from`: the country code and the number, digits only. */
export const WA_NUMBER_RE = /^[1-9]\d{7,14}$/;

/** A number as the owner types it ("+966 55 123 4567", "00201001234567") → digits with the country code, or null
 *  for "none" (empty). A number that cannot be one throws its reason. A local number (05…, 01…) is refused: the
 *  country code must be in it, or the number would be another country's. */
export function normalizeWhatsapp(typed: string): string | null {
  const t = typed.trim();
  if (!t) return null;
  if (/[^\d+\s().-]/.test(t)) throw new Error("A WhatsApp number has digits only (spaces, +, -, brackets allowed).");
  let d = t.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) throw new Error("Write the number with its country code (+966… or +20…).");
  if (d.includes("+") || !WA_NUMBER_RE.test(d)) throw new Error("Not a WhatsApp number: the country code and the number, 8 to 15 digits.");
  return d;
}

/** A number as people read it: +966 551234567. */
export const whatsappText = (digits: string): string => `+${digits}`;

// ---- what comes in ----

export type WaKind = "text" | "image" | "other";

/** The way a message came: the factory number's webhook (Meta), or the relay of a linked WhatsApp. */
export type WaVia = "meta" | "relay";

/** A sender as the relay names it ("+20 100…", "20100…@s.whatsapp.net") → the digits, or null (an @lid id or a
 *  group is not a number). */
export function relaySender(raw: string): string | null {
  const t = raw.trim().replace(/@s\.whatsapp\.net$/, "").replace(/:\d+$/, "").replace(/^\+/, "").replace(/[\s-]/g, "");
  return WA_NUMBER_RE.test(t) ? t : null;
}

/** One message a person sent, as the app reads it. */
export interface WaInbound {
  /** Meta's id of the message ("wamid…"). */
  waId: string;
  /** The sender's number (digits). */
  from: string;
  /** The business number it was sent to (Meta's phone number id). */
  to: string;
  at: Date;
  kind: WaKind;
  /** The text, or a photo's caption. */
  text: string;
  /** A photo: Meta's media id and its type. */
  image?: { id: string; mimeType: string };
  /** Meta's own type, for an "other" (audio, video, sticker, location…). */
  type: string;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The messages a webhook carries (delivery statuses and anything else are left out). A message missing its id or
 *  sender is dropped. */
export function inboundMessages(payload: unknown): WaInbound[] {
  const out: WaInbound[] = [];
  const root = obj(payload);
  if (root?.object !== "whatsapp_business_account") return out;
  for (const entry of arr(root.entry)) {
    for (const change of arr(obj(entry)?.changes)) {
      const c = obj(change);
      if (c?.field !== "messages") continue;
      const value = obj(c.value);
      const to = str(obj(value?.metadata)?.phone_number_id);
      for (const raw of arr(value?.messages)) {
        const m = obj(raw);
        const waId = str(m?.id), from = str(m?.from), type = str(m?.type);
        if (!m || !waId || !WA_NUMBER_RE.test(from)) continue;
        const ts = Number(str(m.timestamp));
        const base = { waId, from, to, at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(), type };
        if (type === "text") {
          out.push({ ...base, kind: "text", text: str(obj(m.text)?.body) });
        } else if (type === "image") {
          const img = obj(m.image);
          const id = str(img?.id);
          out.push(id ? { ...base, kind: "image", text: str(img?.caption), image: { id, mimeType: str(img?.mime_type) } } : { ...base, kind: "other", text: "" });
        } else if (type === "document" && str(obj(m.document)?.mime_type).startsWith("image/") && str(obj(m.document)?.id)) {
          // a photo sent as a file (to keep it sharp) is read as a photo
          const doc = obj(m.document)!;
          out.push({ ...base, kind: "image", text: str(doc.caption), image: { id: str(doc.id), mimeType: str(doc.mime_type) } });
        } else {
          out.push({ ...base, kind: "other", text: "" });
        }
      }
    }
  }
  return out;
}

// ---- what goes out ----

/** A text message, as the Cloud API takes it. */
export interface WaTextOut {
  messaging_product: "whatsapp";
  recipient_type: "individual";
  to: string;
  type: "text";
  text: { preview_url: false; body: string };
  context?: { message_id: string };
}

/** A long answer in WhatsApp-sized messages, split at paragraph, then line, then word ends. */
export function splitText(text: string, max: number = WA_LIMITS.text): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const at = [window.lastIndexOf("\n\n"), window.lastIndexOf("\n"), window.lastIndexOf(" ")].find((i) => i > max / 2) ?? max;
    parts.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function textMessages(to: string, text: string, replyTo?: string): WaTextOut[] {
  return splitText(text).map((body, i) => ({
    messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body },
    ...(i === 0 && replyTo ? { context: { message_id: replyTo } } : {}),
  }));
}

/** The fixed answers the number gives (no model reads a message in the app, ADR 0079). */
export const WA_TEXT = {
  voice: "لسه مش بسمع رسايل صوتية. ابعت صورة الورقة.",
  other: "ابعت صورة الورقة.",
  failed: "حصلت مشكلة ومقدرتش أستلم الورقة. ابعتها تاني بعد شوية.",
  imageType: "الصورة لازم تكون JPG أو PNG.",
  imageSize: "الصورة كبيرة قوي (أقصى حد 3.5 ميجا). ابعتها كصورة عادية مش كملف.",
  document: "ابعت الورقة كصورة، مش كملف.",
} as const;

/** What the sender is told when a paper's photo is kept: its number, and that it is recorded within the hour (Hermes
 *  goes over the waiting papers every hour). */
export const paperReceivedText = (id: number): string => `✅ استلمت الورقة رقم ${id}، هتتسجل في التطبيق خلال ساعة.`;

/** The same for words sent to the factory's number (rows typed in the message). */
export const wordsReceivedText = (id: number): string => `✅ استلمت رسالتك رقم ${id}، هتتسجل في التطبيق خلال ساعة.`;
