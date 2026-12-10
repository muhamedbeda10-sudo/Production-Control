import { z } from "zod";
import { AI_CONVERSATION_TITLE_MAX, chatIdsOf } from "@/lib/domain/aiAnswer";
import { id } from "./common";

// The person's own AI chats and approval cards (app/ai/actions.ts).

/** A list of chats: each a row id, at most a bulk's worth (chatIdsOf); none left is refused with `message`. */
const chats = (message: string) => z.unknown().transform(chatIdsOf).refine((l) => l.length > 0, { error: message });

export const conversationSchema = z.object({ id: id("That conversation is not there any more.") });

export const renameConversationSchema = z.object({
  id: id("Which chat?"),
  title: z.string().transform((t) => t.replace(/\s+/g, " ").trim())
    .refine((t) => t.length > 0, { error: "Give the chat a name." })
    .refine((t) => t.length <= AI_CONVERSATION_TITLE_MAX, { error: `Keep the name under ${AI_CONVERSATION_TITLE_MAX} characters.` }),
});

export const pinConversationsSchema = z.object({ ids: chats("Pick the chats first."), pinned: z.boolean() });

export const deleteConversationsSchema = z.object({ ids: chats("Pick the chats to delete.") });

export const decideCardSchema = z.object({ id: id("Which card?"), approve: z.boolean({ error: "Which card?" }) });
