import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { actingAs } from "@/lib/server/auth";
import { flag } from "@/lib/server/flags";
import { ownLine, withLine } from "@/lib/server/line";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS } from "@/lib/server/ai/tools";
import { abandonTurn, answerTurn, openTurn, prepareTurn, type TurnImage } from "@/lib/server/ai/turn";
import { factoryDayISO, factoryDayStart } from "@/lib/domain/dates";
import type { AiActionCard } from "@/lib/domain/aiActions";
import {
  WA_CHANNEL_NOTE, WA_TEXT, cardMessage, cardOutcomeText, plainAnswer, textMessages, type WaInbound,
} from "@/lib/domain/whatsapp";
import { fetchMedia, markReadTyping, sendMessage, type WaConfig } from "./client";

// One message the factory's WhatsApp number took (ADR 0062, #535), answered as the person whose account carries the
// sending number: a question or a paper goes to the assistant (the same turn as the app's chat, lib/server/ai/turn.ts)
// and its answer and cards come back; a tap on a card's button decides that card (decideAiAction, as in the app).
// Nothing here judges a figure or a row: the assistant's tools and the cards' own checks do.

/** The photo types the model reads. */
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** What the question is when a photo comes with no words. */
const PHOTO_QUESTION = "سجّل الورقة دي.";

/** A number in the server's log: its last four digits only. */
const masked = (n: string) => `…${n.slice(-4)}`;

/** A person's messages are answered one after another, in the order they came (each webhook is its own request):
 *  the next waits for the last one's answer. One app server runs this (Coolify); a question of theirs running in the
 *  app's chat is waited out in `ask`. */
const queue = new Map<number, Promise<void>>();

function inTurn(userId: number, fn: () => Promise<void>): Promise<void> {
  const next = (queue.get(userId) ?? Promise.resolve()).then(fn, fn);
  const settled = next.catch(() => undefined);
  queue.set(userId, settled);
  void settled.then(() => { if (queue.get(userId) === settled) queue.delete(userId); });
  return next;
}

/** How long a message waits for a question of theirs already being answered (in the app's chat), and how often it looks. */
const WAIT_MS = 12 * 60_000;
const WAIT_STEP_MS = 5_000;

/** Handle one message. Never throws (the webhook has answered Meta already): what fails is logged and, where the
 *  person can do something about it, told to them. */
export async function handleInbound(cfg: WaConfig, msg: WaInbound): Promise<void> {
  try {
    if (msg.to && msg.to !== cfg.phoneNumberId) return; // another number of the same Meta app
    const owner = await prisma.user.findUnique({ where: { whatsapp: msg.from }, select: { id: true, isOwner: true, active: true } });
    // a number on no account (or a deactivated one, or one the channel is not open to yet) gets nothing
    if (!owner?.active || !(await flag(owner, "whatsapp"))) {
      console.info(`whatsapp: ignored a ${msg.kind} from ${masked(msg.from)} (not an open account)`);
      return;
    }
    // as that person, on their own line (the address of a screen gives the app's chat its line; here there is none)
    await inTurn(owner.id, async () => { await actingAs(owner.id, (user) => withLine(ownLine(user), () => answer(cfg, user, msg))); });
  } catch (e) {
    console.error(`whatsapp: a message from ${masked(msg.from)} failed`, e instanceof Error ? e.message : e);
  }
}

async function answer(cfg: WaConfig, user: User, msg: WaInbound): Promise<void> {
  // one answer per message, whatever Meta repeats
  const row = await prisma.whatsAppMessage.create({ data: { waId: msg.waId, userId: user.id, kind: msg.kind } }).catch((e: unknown) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
    throw e;
  });
  if (!row) return;
  const send = (texts: string) => sendAll(cfg, textMessages(msg.from, texts, msg.waId));
  const done = (status: "answered" | "ignored" | "failed", data: { conversationId?: number; actionId?: number; error?: string } = {}) =>
    prisma.whatsAppMessage.update({ where: { id: row.id }, data: { status, ...data, ...(data.error ? { error: data.error.slice(0, 1000) } : {}) } }).catch(() => undefined);
  await markReadTyping(cfg, msg.waId);
  try {
    if (msg.kind === "button" && msg.button) {
      const r = await decideAiAction(user, msg.button.actionId, msg.button.approve, AI_ACTIONS);
      await send(r.ok ? cardOutcomeText(r.card) : r.error);
      return void (await done(r.ok ? "answered" : "failed", { actionId: msg.button.actionId, ...(r.ok ? {} : { error: r.error }) }));
    }
    if (msg.kind === "other" || (msg.kind === "text" && !msg.text.trim())) {
      await send(msg.type === "audio" ? WA_TEXT.voice : msg.type === "document" ? WA_TEXT.document : WA_TEXT.other);
      return void (await done("ignored"));
    }
    await ask(cfg, user, msg, send, done);
  } catch (e) {
    await done("failed", { error: e instanceof Error ? e.message : String(e) });
    await send(WA_TEXT.failed).catch(() => undefined);
    throw e;
  }
}

/** Today's WhatsApp chat of this person (one per factory day), or none yet. */
async function todaysChat(userId: number, now = new Date()): Promise<number | null> {
  const since = factoryDayStart(factoryDayISO(now)) ?? new Date(now.getTime() - 86_400_000);
  const c = await prisma.aiConversation.findFirst({ where: { userId, channel: "whatsapp", createdAt: { gte: since } }, orderBy: { id: "desc" }, select: { id: true } });
  return c?.id ?? null;
}

type Done = (status: "answered" | "ignored" | "failed", data?: { conversationId?: number; error?: string }) => Promise<unknown>;

async function ask(cfg: WaConfig, user: User, msg: WaInbound, send: (t: string) => Promise<void>, done: Done): Promise<void> {
  const question = msg.text.trim() || PHOTO_QUESTION;
  const open = async () => openTurn({ user, conversationId: await todaysChat(user.id), question, channel: "whatsapp" });
  let opened = await open();
  // a question of theirs is being answered (in the app's chat): this one waits its turn rather than being dropped
  for (const until = Date.now() + WAIT_MS; !opened.ok && opened.status === 429 && Date.now() < until;) {
    await new Promise((r) => setTimeout(r, WAIT_STEP_MS));
    opened = await open();
  }
  if (!opened.ok) {
    // the person is told what they can act on; the server's own trouble stays in its log
    if (opened.status !== 429 && opened.status !== 403) console.warn(`whatsapp: the question could not open (${opened.status}): ${opened.error}`);
    await send(opened.status === 429 ? WA_TEXT.busy : opened.status === 403 ? `${WA_TEXT.noAssistant}\n${opened.error}` : WA_TEXT.failed);
    return void (await done("ignored", { error: opened.error }));
  }
  const conversationId = opened.conversation.id;
  let images: TurnImage[] = [];
  let prepared: Awaited<ReturnType<typeof prepareTurn>>;
  try {
    if (msg.kind === "image" && msg.image) {
      const photo = await keepPhoto(cfg, user, conversationId, msg.image.id);
      if (typeof photo === "string") {
        await abandonTurn(opened, photo);
        await send(photo === "size" ? WA_TEXT.imageSize : photo === "type" ? WA_TEXT.imageType : WA_TEXT.failed);
        return void (await done("failed", { conversationId, error: `photo: ${photo}` }));
      }
      images = [photo];
    }
    const photoNote = images.map((i) => `The photo with this question is kept as the chat's file #${i.fileId}.`).join("\n");
    prepared = await prepareTurn(opened, { question, channelNote: [WA_CHANNEL_NOTE, photoNote].filter(Boolean).join("\n"), images });
  } catch (e) {
    await abandonTurn(opened, e);
    throw e;
  }
  const cards: AiActionCard[] = [];
  const outcome = await answerTurn(prepared, { events: { status: () => {}, text: () => {}, action: (card) => cards.push(card) } });
  const words = plainAnswer(outcome.text);
  await send(words ? (outcome.error ? `${words}\n\n${WA_TEXT.partial}` : words) : outcome.error ? WA_TEXT.failed : WA_TEXT.emptyAnswer);
  // a card Meta refuses is still in the app's chat: the person is sent there, the answer stands
  let unsent = 0;
  for (const card of cards.filter((c) => c.status === "proposed")) {
    try {
      await sendMessage(cfg, cardMessage(msg.from, card));
    } catch (e) {
      unsent++;
      console.warn(`whatsapp: card #${card.id} not sent: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (unsent > 0) await send(WA_TEXT.cardNotSent);
  await done(outcome.error && !words ? "failed" : "answered", { conversationId, ...(outcome.error ? { error: outcome.error } : {}) });
}

/** The photo kept as the chat's file (as a photo sent in the app is), and as the model sees it: its id, or why not. */
async function keepPhoto(cfg: WaConfig, user: User, conversationId: number, mediaId: string): Promise<TurnImage | "size" | "type" | "failed"> {
  const media = await fetchMedia(cfg, mediaId);
  if (!media.ok) {
    if (media.error) console.warn(`whatsapp: photo not fetched: ${media.error}`);
    return media.reason;
  }
  if (!IMAGE_TYPES.has(media.mimeType)) return "type";
  const file = await prisma.aiFile.create({
    data: {
      userId: user.id, conversationId, name: `whatsapp-${mediaId}.${media.mimeType.split("/")[1]}`, kind: "image", type: media.mimeType,
      size: media.bytes.length, sha256: createHash("sha256").update(media.bytes).digest("hex"), data: new Uint8Array(media.bytes),
    },
    select: { id: true },
  });
  return { fileId: file.id, mediaType: media.mimeType as TurnImage["mediaType"], base64: media.bytes.toString("base64") };
}

async function sendAll(cfg: WaConfig, messages: Parameters<typeof sendMessage>[1][]): Promise<void> {
  for (const m of messages) await sendMessage(cfg, m);
}
