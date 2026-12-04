import "server-only";
import { prisma } from "@/lib/db";
import { READ_TOOL_TITLES } from "./tools";
import { chatActions } from "./actions";
import { displayTurns, withModelsByTime, type AiChatTurn } from "@/lib/domain/ai";

type KeptChat = { id: number; messages: readonly { role: string; content: unknown; createdAt: Date }[] };

/** A kept chat as people read it, each answer with the model that wrote it —
 *  every question runs on the model picked for it — and the approval cards it made. */
export async function chatTurnsOf(c: KeptChat): Promise<AiChatTurn[]> {
  const [asked, cards] = await Promise.all([
    prisma.aiUsage.findMany({ where: { conversationId: c.id }, orderBy: { id: "asc" }, select: { at: true, model: true } }),
    chatActions(c.id),
  ]);
  return displayTurns(withModelsByTime(c.messages, asked), READ_TOOL_TITLES, cards);
}
