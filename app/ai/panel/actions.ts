"use server";

import { getCurrentUser } from "@/lib/server/auth";
import { chatStatusFor, conversationsOf, inboxData, type AiChatStatus, type AiConversationItem, type InboxItemView } from "@/lib/server/ai/panel";
import type { InboxTab } from "@/lib/domain/inbox";

// What the AI and inbox windows load when they are opened — each the
// person's own, read as the pages read it (lib/server/ai/panel).

type Loaded<T> = ({ ok: true } & T) | { ok: false; error: string };

const NOT_LOGGED_IN = { ok: false as const, error: "You are not logged in — refresh the page." };
const CLOSED = { ok: false as const, error: "The assistant is not opened for your account." };

export async function loadAiChat(): Promise<Loaded<{ status: AiChatStatus; conversations: AiConversationItem[] }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  const [chat, conversations] = await Promise.all([chatStatusFor(me), conversationsOf(me.id)]);
  if (!chat.visible) return CLOSED;
  return { ok: true, status: chat.status, conversations };
}

export async function loadInbox(): Promise<Loaded<{ items: InboxItemView[]; unread: Record<InboxTab, number> }>> {
  const me = await getCurrentUser();
  if (!me) return NOT_LOGGED_IN;
  return { ok: true, ...(await inboxData(me.id)) };
}
