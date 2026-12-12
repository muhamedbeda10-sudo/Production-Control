import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { actingAs } from "@/lib/server/auth";
import { flag } from "@/lib/server/flags";
import { ownLine, withLine } from "@/lib/server/line";
import { isUniqueViolation } from "@/lib/server/errors";
import { sha256Hex } from "@/lib/server/importFiles";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS } from "@/lib/server/ai/tools";
import { abandonTurn, answerTurn, openTurn, prepareTurn, type TurnImage } from "@/lib/server/ai/turn";
import { factoryDayISO, factoryDayStart } from "@/lib/domain/dates";
import { isPhotoMediaType } from "@/lib/domain/photoOutput";
import { sniffImage } from "@/lib/domain/uploadFiles";
import type { AiActionCard } from "@/lib/domain/aiActions";
import {
  WA_CHANNEL_NOTE, WA_RELAY_NOTE, WA_SILENT, WA_TEXT, cardMessage, cardOutcomeText, parseDecision, plainAnswer, textMessages,
  type CardButton, type WaInbound, type WaKind, type WaVia,
} from "@/lib/domain/whatsapp";
import { fetchMedia, markReadTyping, sendMessage, type FetchedMedia, type WaConfig } from "./client";

// One message a WhatsApp number took (ADR 0063, #535), answered as the person whose account carries the sending
// number: a question or a paper goes to the assistant (the same turn as the app's chat, lib/server/ai/turn.ts) and its
// answer and cards go back; a card is decided by a tap on its button or in words («تأكيد 12»), as in the app
// (decideAiAction). It came either from Meta's webhook (the factory number; answers sent through Meta's API) or from
// the relay of a linked WhatsApp (Hermes on Beda's own number; answers handed back in the response). Nothing here
// judges a figure or a row: the assistant's tools and the cards' own checks do.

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
  button?: CardButton;
  /** A photo's bytes, fetched when the question runs. */
  photo?: () => Promise<FetchedMedia>;
}

/** Where a message's answers go. `card` throws when the channel refuses it. */
export interface Outbox {
  say(text: string): Promise<void>;
  card(card: AiActionCard): Promise<void>;
  /** Read ticks and "typing…", best effort. */
  seen(): void;
  /** The relay's: what was said, in order. Kept on the message, so a repeat of it is handed the same. */
  said?: string[];
}

/** What the question is when a photo comes with no words. */
const PHOTO_QUESTION = "سجّل الورقة دي.";

/** A number in the server's log: its last four digits only. */
const masked = (n: string) => `…${n.slice(-4)}`;

/** A person's messages are answered one after another, in the order they came (each one is its own request): the
 *  next waits for the last one's answer. One app server runs this (Coolify). */
const queue = new Map<number, Promise<void>>();

function inTurn(userId: number, fn: () => Promise<void>): Promise<void> {
  const next = (queue.get(userId) ?? Promise.resolve()).then(fn, fn);
  const settled = next.catch(() => undefined);
  queue.set(userId, settled);
  void settled.then(() => { if (queue.get(userId) === settled) queue.delete(userId); });
  return next;
}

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

/** Answer one message. Never throws (the caller has answered already, or hands back what was said): what fails is
 *  logged and, where the person can do something about it, told to them. False = not a number the channel answers. */
export async function receive(msg: Incoming, out: Outbox): Promise<boolean> {
  try {
    const owner = await openAccountOf(msg.from);
    if (!owner) {
      console.info(`whatsapp: ignored a ${msg.kind} from ${masked(msg.from)} (not an open account)`);
      return false;
    }
    // as that person, on their own line (the address of a screen gives the app's chat its line; here there is none)
    await inTurn(owner.id, async () => { await actingAs(owner.id, (user) => withLine(ownLine(user), () => answer(user, msg, out))); });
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
    { id: msg.waId, from: msg.from, via: "meta", kind: msg.kind, text: msg.text, type: msg.type, button: msg.button, photo: image && (() => fetchMedia(cfg, image.id)) },
    {
      say: async (t) => { for (const m of textMessages(msg.from, t, msg.waId)) await sendMessage(cfg, m); },
      card: (c) => sendMessage(cfg, cardMessage(msg.from, c)),
      seen: () => void markReadTyping(cfg, msg.waId),
    },
  );
}

type Done = (status: "answered" | "ignored" | "failed", data?: { conversationId?: number; actionId?: number; error?: string }) => Promise<unknown>;

const OTHER_TEXT: Record<string, string> = { audio: WA_TEXT.voice, document: WA_TEXT.document };

async function answer(user: User, msg: Incoming, out: Outbox): Promise<void> {
  // one answer per message, whatever is repeated
  let rowId: number;
  try {
    rowId = (await prisma.whatsAppMessage.create({ data: { waId: msg.id, userId: user.id, kind: msg.kind, via: msg.via }, select: { id: true } })).id;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // a repeat (the relay retries a message it did not hear back on): the same replies again, nothing run twice
    if (out.said) {
      const first = await prisma.whatsAppMessage.findUnique({ where: { waId: msg.id }, select: { replies: true } });
      if (Array.isArray(first?.replies)) out.said.push(...first.replies.filter((r): r is string => typeof r === "string"));
    }
    return;
  }
  const done: Done = (status, data = {}) =>
    prisma.whatsAppMessage.update({
      where: { id: rowId }, data: { status, ...data, error: data.error?.slice(0, 1000), ...(out.said ? { replies: out.said } : {}) },
    }).catch(() => undefined);
  out.seen();
  try {
    const decision = msg.kind === "button" ? msg.button : msg.kind === "text" ? parseDecision(msg.text) : null;
    if (decision) return await decide(user, decision, out, done);
    if (msg.kind === "other" || (msg.kind === "text" && !msg.text.trim())) {
      await out.say(OTHER_TEXT[msg.type] ?? WA_TEXT.other);
      return void (await done("ignored"));
    }
    await ask(user, msg, out, done);
  } catch (e) {
    await out.say(WA_TEXT.failed).catch(() => undefined);
    await done("failed", { error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/** A card decided by a tap or in words. In words with no number: the person's one open card from WhatsApp. */
async function decide(user: User, d: { approve: boolean; actionId: number | null }, out: Outbox, done: Done): Promise<void> {
  let actionId = d.actionId;
  if (actionId === null) {
    const open = await prisma.aiAction.findMany({
      where: { userId: user.id, status: "proposed", conversation: { channel: "whatsapp" } }, orderBy: { id: "desc" }, take: 2, select: { id: true },
    });
    if (open.length !== 1) {
      await out.say(open.length === 0 ? WA_TEXT.noOpenCard : WA_TEXT.whichCard);
      return void (await done("ignored"));
    }
    actionId = open[0].id;
  }
  const r = await decideAiAction(user, actionId, d.approve, AI_ACTIONS);
  await out.say(r.ok ? cardOutcomeText(r.card) : r.error);
  await done(r.ok ? "answered" : "failed", { actionId, ...(r.ok ? {} : { error: r.error }) });
}

/** Today's WhatsApp chat of this person (one per factory day), or none yet. */
async function todaysChat(userId: number, now = new Date()): Promise<number | null> {
  const since = factoryDayStart(factoryDayISO(now)) ?? new Date(now.getTime() - 86_400_000);
  const c = await prisma.aiConversation.findFirst({ where: { userId, channel: "whatsapp", createdAt: { gte: since } }, orderBy: { id: "desc" }, select: { id: true } });
  return c?.id ?? null;
}

async function ask(user: User, msg: Incoming, out: Outbox, done: Done): Promise<void> {
  const question = msg.text.trim() || PHOTO_QUESTION;
  const opened = await openTurn({ user, conversationId: await todaysChat(user.id), question, channel: "whatsapp" });
  if (!opened.ok) {
    // the person is told what they can act on (a question of theirs still being answered, no assistant); the
    // server's own trouble stays in its log
    if (opened.status !== 429 && opened.status !== 403) console.warn(`whatsapp: the question could not open (${opened.status}): ${opened.error}`);
    await out.say(opened.status === 429 ? WA_TEXT.busy : opened.status === 403 ? `${WA_TEXT.noAssistant}\n${opened.error}` : WA_TEXT.failed);
    return void (await done("ignored", { error: opened.error }));
  }
  const conversationId = opened.conversation.id;
  let image: TurnImage | null = null;
  let prepared;
  try {
    if (msg.kind === "image" && msg.photo) {
      const photo = await keepPhoto(user, conversationId, await msg.photo());
      if (typeof photo === "string") {
        await abandonTurn(opened, photo);
        await out.say(WA_TEXT[photo]);
        return void (await done("failed", { conversationId, error: `photo: ${photo}` }));
      }
      image = photo;
    }
    const notes = [WA_CHANNEL_NOTE, msg.via === "relay" ? WA_RELAY_NOTE : "", image ? `The photo with this question is kept as the chat's file #${image.fileId}.` : ""];
    prepared = await prepareTurn(opened, { question, channelNote: notes.filter(Boolean).join("\n"), images: image ? [image] : [] });
  } catch (e) {
    await abandonTurn(opened, e);
    throw e;
  }
  const cards: AiActionCard[] = [];
  const outcome = await answerTurn(prepared, { events: { status: () => {}, text: () => {}, action: (card) => cards.push(card) } });
  const proposed = cards.filter((c) => c.status === "proposed");
  const said = plainAnswer(outcome.text);
  // not about the factory's work, on the owner's own number: nothing is sent
  if (said === WA_SILENT && proposed.length === 0 && !outcome.error) return void (await done("ignored", { conversationId }));
  const words = said === WA_SILENT ? "" : said;
  await out.say(words ? (outcome.error ? `${words}\n\n${WA_TEXT.partial}` : words) : outcome.error ? WA_TEXT.failed : WA_TEXT.emptyAnswer);
  // a card the channel refuses is still in the app's chat: the person is sent there, the answer stands
  let unsent = 0;
  for (const card of proposed) {
    try {
      await out.card(card);
    } catch (e) {
      unsent++;
      console.warn(`whatsapp: card #${card.id} not sent: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (unsent > 0) await out.say(WA_TEXT.cardNotSent);
  await done(outcome.error && !words ? "failed" : "answered", { conversationId, ...(outcome.error ? { error: outcome.error } : {}) });
}

/** The photo kept as the chat's file (as a photo sent in the app is), and as the model sees it; or why not. Its type
 *  is read from its bytes, never taken from the sender. */
async function keepPhoto(user: User, conversationId: number, media: FetchedMedia): Promise<TurnImage | "imageSize" | "imageType" | "failed"> {
  if (!media.ok) {
    if (media.error) console.warn(`whatsapp: photo not fetched: ${media.error}`);
    return media.reason === "size" ? "imageSize" : "failed";
  }
  const type = sniffImage(media.bytes);
  if (!isPhotoMediaType(type)) return "imageType";
  const sha256 = sha256Hex(media.bytes);
  const file = await prisma.aiFile.create({
    data: { userId: user.id, conversationId, name: `whatsapp-${sha256.slice(0, 12)}.${type.split("/")[1]}`, kind: "image", type, size: media.bytes.length, sha256, data: new Uint8Array(media.bytes) },
    select: { id: true },
  });
  return { fileId: file.id, mediaType: type, base64: media.bytes.toString("base64") };
}
