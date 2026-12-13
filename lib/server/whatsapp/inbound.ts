import "server-only";
import { prisma } from "@/lib/db";
import { actingAs } from "@/lib/server/auth";
import { flag } from "@/lib/server/flags";
import { isUniqueViolation } from "@/lib/server/errors";
import { keepWaitingPaper } from "@/lib/server/waitingPapers";
import { WA_TEXT, receivedText, textMessages, type WaInbound, type WaKind, type WaVia } from "@/lib/domain/whatsapp";
import { fetchMedia, markRead, sendMessage, type FetchedMedia, type WaConfig } from "./client";

// One message a WhatsApp number took (ADR 0079, #535, #592), from a person whose account carries the
// sending number: a paper's photo is kept as a waiting paper and the sender told its number; words sent to the
// factory's number are kept the same way; a voice note or a file is answered with what to send instead. On the relay
// (Beda's own number) only a photo is taken: anything else may be a personal chat, and nothing is kept or said. No model reads anything here: Hermes goes over the waiting papers every 5 minutes and records them through
// the API (lib/server/waitingPapers.ts). It came either from Meta's webhook (the factory number; replies sent through
// Meta's API) or from the relay of a linked WhatsApp (Hermes on Beda's own number; replies handed back in the response).

/** One message, whichever way it came. */
export interface Incoming {
  /** WhatsApp's id of the message: one answer per id. */
  id: string;
  /** The sender's number (digits with the country code). */
  from: string;
  via: WaVia;
  kind: WaKind;
  /** The text, or a photo's caption. */
  text: string;
  /** WhatsApp's own type, for an "other" (audio, document, sticker…). */
  type: string;
  /** A photo's bytes, fetched when the message is kept. */
  photo?: () => Promise<FetchedMedia>;
}

/** Where a message's replies go. */
export interface Outbox {
  say(text: string): Promise<void>;
  /** Read ticks, best effort. */
  seen(): void;
  /** The relay's: what was said, in order. Kept on the message, so a repeat of it is handed the same. */
  said?: string[];
}

/** A number in the server's log: its last four digits only. */
const masked = (n: string) => `…${n.slice(-4)}`;

/** The person a number belongs to, when the channel is open to them (an active account and the `whatsapp` flag). */
async function openAccountOf(from: string): Promise<{ id: number } | null> {
  const owner = await prisma.user.findUnique({ where: { whatsapp: from }, select: { id: true, isOwner: true, active: true } });
  return owner?.active && (await flag(owner, "whatsapp")) ? owner : null;
}

/** The numbers the channel answers now (the relay listens to these only). */
export async function openNumbers(): Promise<string[]> {
  const users = await prisma.user.findMany({ where: { active: true, whatsapp: { not: null } }, select: { id: true, isOwner: true, whatsapp: true } });
  const open = await Promise.all(users.map(async (u) => ((await flag(u, "whatsapp")) ? u.whatsapp! : null)));
  return open.filter((n): n is string => n !== null).sort();
}

/** Take one message. Never throws (the caller has answered already, or hands back what was said): what fails is
 *  logged and the sender told to send it again. False = not a number the channel answers. */
export async function receive(msg: Incoming, out: Outbox): Promise<boolean> {
  try {
    const owner = await openAccountOf(msg.from);
    if (!owner) {
      console.info(`whatsapp: ignored a ${msg.kind} from ${masked(msg.from)} (not an open account)`);
      return false;
    }
    // as that person, so Change history names who sent it
    await actingAs(owner.id, () => take(owner.id, msg, out));
  } catch (e) {
    console.error(`whatsapp: a message from ${masked(msg.from)} failed`, e instanceof Error ? e.message : e);
  }
  return true;
}

/** A message from Meta's webhook, answered through Meta's API. */
export async function handleInbound(cfg: WaConfig, msg: WaInbound): Promise<void> {
  if (msg.to && msg.to !== cfg.phoneNumberId) return; // another number of the same Meta app
  const image = msg.image;
  await receive(
    { id: msg.waId, from: msg.from, via: "meta", kind: msg.kind, text: msg.text, type: msg.type, photo: image && (() => fetchMedia(cfg, image.id)) },
    {
      say: async (t) => { for (const m of textMessages(msg.from, t, msg.waId)) await sendMessage(cfg, m); },
      seen: () => void markRead(cfg, msg.waId),
    },
  );
}

type Done = (status: "answered" | "ignored" | "failed", error?: string) => Promise<unknown>;

const OTHER_TEXT: Record<string, string> = { audio: WA_TEXT.voice, document: WA_TEXT.document };

async function take(userId: number, msg: Incoming, out: Outbox): Promise<void> {
  // one answer per message, whatever is repeated
  let rowId: number;
  try {
    rowId = (await prisma.whatsAppMessage.create({ data: { waId: msg.id, userId, kind: msg.kind, via: msg.via }, select: { id: true } })).id;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // a repeat (the relay retries a message it did not hear back on): the same replies again, nothing kept twice
    if (out.said) {
      const first = await prisma.whatsAppMessage.findUnique({ where: { waId: msg.id }, select: { replies: true } });
      if (Array.isArray(first?.replies)) out.said.push(...first.replies.filter((r): r is string => typeof r === "string"));
    }
    return;
  }
  const done: Done = (status, error) =>
    prisma.whatsAppMessage.update({ where: { id: rowId }, data: { status, error: error?.slice(0, 1000), ...(out.said ? { replies: out.said } : {}) } }).catch(() => undefined);
  out.seen();
  try {
    const words = msg.kind === "text" && msg.text.trim() !== "";
    // on the relay (Beda's own number) only a photo is the factory's: anything else may be a personal chat
    if (msg.via === "relay" && msg.kind !== "image") return void (await done("ignored"));
    if (!words && !(msg.kind === "image" && msg.photo)) {
      await out.say(OTHER_TEXT[msg.type] ?? WA_TEXT.other);
      return void (await done("ignored"));
    }
    const media = msg.kind === "image" && msg.photo ? await msg.photo() : null;
    if (media && !media.ok) {
      if (media.error) console.warn(`whatsapp: photo not fetched: ${media.error}`);
      await out.say(media.reason === "size" ? WA_TEXT.imageSize : WA_TEXT.failed);
      return void (await done("failed", `photo: ${media.reason}`));
    }
    const kept = await keepWaitingPaper({ messageId: rowId, senderId: userId, text: msg.text, photo: media?.bytes });
    if (kept === "imageType") {
      await out.say(WA_TEXT.imageType);
      return void (await done("failed", "photo: imageType"));
    }
    await out.say(receivedText(kept.id, media ? "image" : "text"));
    await done("answered");
  } catch (e) {
    await out.say(WA_TEXT.failed).catch(() => undefined);
    await done("failed", e instanceof Error ? e.message : String(e));
    throw e;
  }
}
