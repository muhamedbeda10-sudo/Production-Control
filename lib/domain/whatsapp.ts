// The assistant on WhatsApp (ADR 0062, #535): what the factory's number takes from Meta's webhook and what it sends
// back, as plain data. Pure: no fetch, no database (lib/server/whatsapp/ does those).
//
// Meta's Cloud API: a message a person sends reaches the app as a webhook (entry[].changes[].value.messages[]); the
// app answers inside the 24-hour window that message opens, as free service messages (text, or a message with up to
// three reply buttons). The app never starts a conversation (that needs paid templates; not in v1).

import type { AiActionCard, AiActionStatus } from "@/lib/domain/aiActions";

/** WhatsApp's limits on what is sent (Cloud API): a text, a button message's body, a reply button's title and id. */
export const WA_LIMITS = { text: 4096, body: 1024, buttonTitle: 20, buttonId: 256 } as const;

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

export type WaKind = "text" | "image" | "button" | "other";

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
  /** A tap on a card's button. */
  button?: CardButton;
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
        } else if (type === "interactive" && obj(m.interactive)?.type === "button_reply") {
          const button = parseButtonId(str(obj(obj(m.interactive)?.button_reply)?.id));
          out.push(button ? { ...base, kind: "button", text: "", button } : { ...base, kind: "other", text: "" });
        } else {
          out.push({ ...base, kind: "other", text: "" });
        }
      }
    }
  }
  return out;
}

// ---- a card's buttons ----

export interface CardButton {
  approve: boolean;
  actionId: number;
}

export const buttonId = (b: CardButton): string => `ai:${b.approve ? "approve" : "reject"}:${b.actionId}`;

export function parseButtonId(id: string): CardButton | null {
  const m = /^ai:(approve|reject):([1-9]\d{0,9})$/.exec(id);
  return m ? { approve: m[1] === "approve", actionId: Number(m[2]) } : null;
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

/** A message with reply buttons. */
export interface WaButtonsOut {
  messaging_product: "whatsapp";
  recipient_type: "individual";
  to: string;
  type: "interactive";
  interactive: { type: "button"; body: { text: string }; action: { buttons: { type: "reply"; reply: { id: string; title: string } }[] } };
}

export type WaOut = WaTextOut | WaButtonsOut;

/** Cut to `max` characters, marked when cut. */
const cut = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

/** The assistant's answer as WhatsApp shows it: its Markdown made plain (WhatsApp has its own few marks), links
 *  given as their words, the follow-up block left out. */
export function plainAnswer(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, (b) => b.replace(/```\w*\n?/g, ""))
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
    .replace(/^#{1,6}\s+(.*)$/gm, "*$1*")
    .replace(/\*\*([^*]+)\*\*/g, "*$1*")
    .replace(/__([^_]+)__/g, "_$1_")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/^\|?\s*:?-{3,}.*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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

/** The words of a card's two buttons (a title is at most 20 characters). */
export const CARD_BUTTONS = { approve: "✅ تأكيد Confirm", reject: "❌ رفض Reject" } as const;

/** An approval card as a WhatsApp message: what it changes in its body, Confirm / Reject under it. The body names the
 *  card's number, so a person can find it in the app's chat too. */
export function cardMessage(to: string, card: Pick<AiActionCard, "id" | "title" | "summary" | "changes">): WaButtonsOut {
  const lines = card.changes.map((c) => `• ${c.label}: ${c.before ? `${c.before} → ` : ""}${c.after}`);
  const head = `*${card.title}* (#${card.id})`;
  const summary = card.summary.trim();
  // the changes are what the person checks: the summary gives way first
  let body = [head, summary, lines.join("\n")].filter(Boolean).join("\n\n");
  if (body.length > WA_LIMITS.body) body = [head, lines.join("\n")].join("\n\n");
  const text = cut(body, WA_LIMITS.body - 40) + (body.length > WA_LIMITS.body - 40 ? "\n(the whole card is in the app's chat)" : "");
  return {
    messaging_product: "whatsapp", recipient_type: "individual", to, type: "interactive",
    interactive: {
      type: "button",
      body: { text },
      action: {
        buttons: [
          { type: "reply", reply: { id: buttonId({ approve: true, actionId: card.id }), title: CARD_BUTTONS.approve } },
          { type: "reply", reply: { id: buttonId({ approve: false, actionId: card.id }), title: CARD_BUTTONS.reject } },
        ],
      },
    },
  };
}

/** What a tap on a card did, told back in short Egyptian Arabic (the card's own result or reason after it). */
export function cardOutcomeText(card: Pick<AiActionCard, "id" | "title" | "status" | "result" | "error">): string {
  const of = `«${card.title}» (#${card.id})`;
  const words: Record<AiActionStatus, string> = {
    executed: `✅ تم: ${of}${card.result ? `\n${card.result}` : ""}`,
    executing: `⏳ ${of} لسه شغال، هقولك لما يخلص لو سألتني.`,
    rejected: `اتلغى ${of}، ومفيش حاجة اتغيرت.`,
    stale: `⚠️ ماتنفذش ${of}: البيانات اتغيرت من ساعة ما اتعمل الكارت. ابعت تاني.${card.error ? `\n${card.error}` : ""}`,
    expired: `⌛ ${of} انتهى (الكارت صالح لآخر اليوم بس). ابعت تاني.`,
    failed: `❌ ماتنفذش ${of}.${card.error ? `\n${card.error}` : ""}`,
    proposed: `${of} مستني تأكيدك.`,
    undone: `↩️ ${of} اترجع.`,
  };
  return words[card.status];
}

/** The fixed answers the number gives without asking the assistant. */
export const WA_TEXT = {
  voice: "لسه مش بسمع رسايل صوتية. ابعت صورة الورقة أو اكتبها.",
  other: "ابعت صورة الورقة أو اكتب رسالة.",
  busy: "لسه بجاوب على رسالتك اللي قبلها، استنى الرد وابعت تاني.",
  noAssistant: "حسابك مالوش المساعد. كلم صاحب التطبيق.",
  failed: "حصلت مشكلة ومقدرتش أكمل. جرّب تاني بعد شوية.",
  imageType: "الصورة لازم تكون JPG أو PNG.",
  imageSize: "الصورة كبيرة قوي (أقصى حد 3.5 ميجا). ابعتها كصورة عادية مش كملف.",
  document: "ابعت الورقة كصورة، مش كملف.",
  cardNotSent: "الكارت متبعتش هنا، افتحه في شات المساعد في التطبيق.",
  partial: "⚠️ الرد ده ماكملش للآخر.",
  emptyAnswer: "مفيش رد. جرّب تكتب السؤال بشكل تاني.",
} as const;

/** The line the assistant is given about the channel: how a WhatsApp answer should look. */
export const WA_CHANNEL_NOTE =
  "This question came from the person's WhatsApp (the factory's number), not the app. Answer short, in Egyptian Arabic, as plain text: no tables, no links, no headings; a few lines at most. " +
  "A photo with the question is the paper to record: read its lines and propose them with propose_record_papers, as you would typed lines (the photo's file id is given below). A card you propose is sent to them on WhatsApp with Confirm / Reject buttons; say in one line what it will do. " +
  "Today's date and the shift running now are the default when the message names none; say which you took.";
