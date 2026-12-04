"use server";

import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { chatTurnsOf } from "@/lib/server/ai/chatTurns";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS } from "@/lib/server/ai/tools";
import type { AiActionCard } from "@/lib/domain/aiActions";
import type { AiChatTurn } from "@/lib/domain/ai";
import { AI_CONVERSATION_TITLE_MAX, chatIdsOf } from "@/lib/domain/aiAnswer";

// A person's own AI conversations — read, named, pinned and deleted by them
// alone, and the approval cards in them decided. Asking goes through the
// streaming route (app/api/ai/chat).

const NOT_LOGGED_IN = "You are not logged in — refresh the page.";

export async function loadAiConversation(id: number): Promise<{ ok: boolean; turns?: AiChatTurn[]; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: NOT_LOGGED_IN };
  const c = await prisma.aiConversation.findFirst({ where: { id, userId: user.id }, include: { messages: { orderBy: { id: "asc" } } } });
  if (!c) return { ok: false, error: "That conversation is not there any more." };
  return { ok: true, turns: await chatTurnsOf(c) };
}

/** A chat's name, as the person wants it in the list. */
export async function renameAiConversation(id: number, title: string): Promise<{ ok: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: NOT_LOGGED_IN };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Which chat?" };
  const clean = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
  if (!clean) return { ok: false, error: "Give the chat a name." };
  if (clean.length > AI_CONVERSATION_TITLE_MAX) return { ok: false, error: `Keep the name under ${AI_CONVERSATION_TITLE_MAX} characters.` };
  const r = await prisma.aiConversation.updateMany({ where: { id, userId: user.id }, data: { title: clean } });
  return r.count > 0 ? { ok: true } : { ok: false, error: "That conversation is not there any more." };
}

/** Of these chats, the ones that are the person's own. */
async function ownChatIds(userId: number, ids: unknown): Promise<number[]> {
  const wanted = chatIdsOf(ids);
  if (wanted.length === 0) return [];
  return (await prisma.aiConversation.findMany({ where: { id: { in: wanted }, userId }, select: { id: true } })).map((c) => c.id);
}

/** Pin or unpin chats — only the person's own — at the top of the list, or back in order. */
export async function pinAiConversations(ids: number[], pinned: boolean): Promise<{ ok: boolean; changed?: number[]; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: NOT_LOGGED_IN };
  if (chatIdsOf(ids).length === 0) return { ok: false, error: "Pick the chats first." };
  const own = await ownChatIds(user.id, ids);
  // raw: an update through the client would stamp updatedAt, and pinning is not using the chat
  if (own.length > 0) await prisma.$executeRaw`UPDATE "AiConversation" SET "pinned" = ${!!pinned} WHERE "id" = ANY(${own}::int[]) AND "userId" = ${user.id}`;
  return { ok: true, changed: own };
}

/** Delete several chats at once — only the person's own, with the ratings
 *  that quoted them, together. What they cost stays in the usage log. */
export async function deleteAiConversations(ids: number[]): Promise<{ ok: boolean; deleted?: number[]; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: NOT_LOGGED_IN };
  if (chatIdsOf(ids).length === 0) return { ok: false, error: "Pick the chats to delete." };
  const own = await ownChatIds(user.id, ids);
  if (own.length > 0) {
    await prisma.$transaction([
      prisma.aiFeedback.deleteMany({ where: { conversationId: { in: own } } }),
      prisma.aiConversation.deleteMany({ where: { id: { in: own }, userId: user.id } }),
    ]);
  }
  return { ok: true, deleted: own };
}

/** The person's tap on one of their approval cards: Approve runs the change as them, Reject closes it. */
export async function decideAiActionCard(id: number, approve: boolean): Promise<{ ok: boolean; card?: AiActionCard; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: NOT_LOGGED_IN };
  if (!Number.isInteger(id) || id <= 0 || typeof approve !== "boolean") return { ok: false, error: "Which card?" };
  const r = await decideAiAction(user, id, approve, AI_ACTIONS);
  return r.ok ? { ok: true, card: r.card } : { ok: false, error: r.error };
}
