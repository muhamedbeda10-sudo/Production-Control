"use server";

import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { chatTurnsOf } from "@/lib/server/ai/chatTurns";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS } from "@/lib/server/ai/tools";
import { conversationSchema, decideCardSchema, deleteConversationsSchema, pinConversationsSchema, renameConversationSchema } from "@/lib/schemas/ai";

// A person's own AI conversations — read, named, pinned and deleted by them
// alone, and the approval cards in them decided. Asking goes through the
// streaming route (app/api/ai/chat).

const GONE = "That conversation is not there any more.";

/** A chat's turns. */
export const loadAiConversation = action(conversationSchema, "signedIn", async ({ id }, { user }) => {
  const c = await prisma.aiConversation.findFirst({ where: { id, userId: user.id }, include: { messages: { orderBy: { id: "asc" } } } });
  if (!c) throw new UserError(GONE);
  return chatTurnsOf(c);
}, "open the chat");

/** A chat's name, as the person wants it in the list. */
export const renameAiConversation = action(renameConversationSchema, "signedIn", async ({ id, title }, { user }) => {
  const r = await prisma.aiConversation.updateMany({ where: { id, userId: user.id }, data: { title } });
  if (r.count === 0) throw new UserError(GONE);
}, "rename the chat");

/** Of these chats, the ones that are the person's own. */
async function ownChatIds(userId: number, wanted: number[]): Promise<number[]> {
  return (await prisma.aiConversation.findMany({ where: { id: { in: wanted }, userId }, select: { id: true } })).map((c) => c.id);
}

/** Pin or unpin chats — only the person's own — at the top of the list, or back in order. Answers the chats changed. */
export const pinAiConversations = action(pinConversationsSchema, "signedIn", async ({ ids, pinned }, { user }) => {
  const own = await ownChatIds(user.id, ids);
  // raw: an update through the client would stamp updatedAt, and pinning is not using the chat
  if (own.length > 0) await prisma.$executeRaw`UPDATE "AiConversation" SET "pinned" = ${pinned} WHERE "id" = ANY(${own}::int[]) AND "userId" = ${user.id}`;
  return own;
}, "pin the chats");

/** Delete several chats at once — only the person's own, with the ratings
 *  that quoted them, together. What they cost stays in the usage log. Answers the chats deleted. */
export const deleteAiConversations = action(deleteConversationsSchema, "signedIn", async ({ ids }, { user }) => {
  const own = await ownChatIds(user.id, ids);
  if (own.length > 0) {
    await prisma.$transaction([
      prisma.aiFeedback.deleteMany({ where: { conversationId: { in: own } } }),
      prisma.aiConversation.deleteMany({ where: { id: { in: own }, userId: user.id } }),
    ]);
  }
  return own;
}, "delete the chats");

/** The person's tap on one of their approval cards: Approve runs the change as them, Reject closes it. Answers the card. */
export const decideAiActionCard = action(decideCardSchema, "signedIn", async ({ id, approve }, { user }) => {
  const r = await decideAiAction(user, id, approve, AI_ACTIONS);
  if (!r.ok) throw new UserError(r.error);
  return r.card;
}, "decide the card");
