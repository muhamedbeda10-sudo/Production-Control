import "server-only";
import { prisma } from "@/lib/db";
import { READ_TOOL_TITLES } from "./tools";
import { displayTurns, withModelsByTime, type AiChatTurn } from "@/lib/domain/ai";

type KeptChat = { id: number; messages: readonly { role: string; content: unknown; createdAt: Date }[] };

/** A kept chat as people read it, each answer with the model that wrote it —
 *  every question runs on the model picked for it. */
export async function chatTurnsOf(c: KeptChat): Promise<AiChatTurn[]> {
  const asked = await prisma.aiUsage.findMany({ where: { conversationId: c.id }, orderBy: { id: "asc" }, select: { at: true, model: true } });
  return displayTurns(withModelsByTime(c.messages, asked), READ_TOOL_TITLES);
}
