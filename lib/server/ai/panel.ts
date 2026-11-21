import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { aiStatusFor, type AiStatus } from "./access";
import { AI_DENY_TEXT } from "@/lib/domain/ai";
import { INBOX_TABS, tabOfKind, type InboxKind, type InboxTab } from "@/lib/domain/inbox";

// What the chat and the inbox show — read the same way for their pages and
// for the side panels, which load when they are opened.

/** The chat's allowance as its box shows it. */
export interface AiChatStatus {
  ok: boolean;
  reason: string | null;
  userSpent: number;
  userCap: number;
  userSpentToday: number;
  userDayCap: number;
  plantSpent: number;
  plantCap: number;
  plantSpentToday: number;
  plantDayCap: number;
}

export function chatStatusOf(s: AiStatus): AiChatStatus {
  return {
    ok: s.ok,
    reason: s.reason ? AI_DENY_TEXT[s.reason] : null,
    userSpent: s.userSpent,
    userCap: s.userCap,
    userSpentToday: s.userSpentToday,
    userDayCap: s.userDayCap,
    plantSpent: s.plantSpent,
    plantCap: s.plantCap,
    plantSpentToday: s.plantSpentToday,
    plantDayCap: s.plantDayCap,
  };
}

export interface AiConversationItem {
  id: number;
  title: string;
  updatedAt: string;
  pinned: boolean;
}

/** A person's latest conversations, the pinned ones first, then newest first. */
export async function conversationsOf(userId: number): Promise<AiConversationItem[]> {
  const rows = await prisma.aiConversation.findMany({
    where: { userId },
    orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
    take: 80,
    select: { id: true, title: true, updatedAt: true, pinned: true },
  });
  return rows.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString(), pinned: c.pinned }));
}

export interface InboxItemView {
  id: number;
  kind: InboxKind;
  title: string;
  body: string;
  fromName: string | null;
  createdAt: string;
  readAt: string | null;
}

const INBOX_SHOWN = 100;

/** What is not read yet, by the inbox's tabs. */
export async function inboxCounts(userId: number): Promise<Record<InboxTab, number>> {
  const rows = await prisma.aiInboxItem.groupBy({ by: ["kind"], where: { userId, readAt: null }, _count: { _all: true } });
  const out = Object.fromEntries(INBOX_TABS.map((t) => [t, 0])) as Record<InboxTab, number>;
  for (const r of rows) out[tabOfKind(r.kind as InboxKind)] += r._count._all;
  return out;
}

/** A person's inbox, newest first. */
export async function inboxData(userId: number): Promise<{ items: InboxItemView[]; unread: Record<InboxTab, number> }> {
  const [rows, unread] = await Promise.all([
    prisma.aiInboxItem.findMany({ where: { userId }, orderBy: { id: "desc" }, take: INBOX_SHOWN }),
    inboxCounts(userId),
  ]);
  const items: InboxItemView[] = rows.map((r) => ({
    id: r.id, kind: r.kind as InboxKind, title: r.title, body: r.body, fromName: r.fromName,
    createdAt: r.createdAt.toISOString(), readAt: r.readAt?.toISOString() ?? null,
  }));
  return { items, unread };
}

/** Whether this person may open the assistant's chat, and its allowance. */
export async function chatStatusFor(me: User): Promise<{ visible: boolean; status: AiChatStatus }> {
  const s = await aiStatusFor(me);
  return { visible: s.visible, status: chatStatusOf(s) };
}
