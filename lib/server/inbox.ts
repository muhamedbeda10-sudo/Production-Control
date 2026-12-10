import "server-only";
import { prisma } from "@/lib/db";
import {
  INBOX_POPUP_PREVIEW, INBOX_POPUP_SHOWN, NO_INBOX_HEAD, inboxPreview, type InboxHead, type InboxKind, type InboxPopupItem,
} from "@/lib/domain/inbox";

/** The bar's poll: the unread count and the newest unread item, in one query. */
export async function inboxHead(userId: number): Promise<InboxHead> {
  const r = await prisma.aiInboxItem.aggregate({ where: { userId, readAt: null }, _count: { _all: true }, _max: { id: true } });
  return { unread: r._count._all, latestId: r._max.id ?? 0 };
}

/** What may pop up on the screen: the newest unread items but what the
 *  person sent themselves (a reply kept from their own chat) and a Floor
 *  reminder's message (its own popup shows it — components/FloorReminders.tsx).
 *  The page shows each once, for a few seconds (components/InboxAlerts.tsx). */
export async function inboxPopups(userId: number): Promise<InboxPopupItem[]> {
  const rows = await prisma.aiInboxItem.findMany({
    where: { userId, readAt: null, reminderId: null, OR: [{ fromUserId: null }, { fromUserId: { not: userId } }] },
    orderBy: { id: "desc" }, take: INBOX_POPUP_SHOWN,
    select: { id: true, kind: true, title: true, body: true, fromName: true, createdAt: true },
  });
  return rows.map((r) => ({
    id: r.id, kind: r.kind as InboxKind, title: r.title, preview: inboxPreview(r.body, INBOX_POPUP_PREVIEW), fromName: r.fromName,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** What the bell shows: the unread count, the newest unread item, and
 *  whether there is anything at all (a person nothing was ever sent to has no
 *  bell). Never throws — the bar on every page reads it. */
export async function inboxState(userId: number): Promise<InboxHead & { any: boolean }> {
  try {
    const [head, first] = await Promise.all([inboxHead(userId), prisma.aiInboxItem.findFirst({ where: { userId }, select: { id: true } })]);
    return { ...head, any: !!first };
  } catch (e) {
    console.error("inbox: could not read the bell's count", e);
    return { ...NO_INBOX_HEAD, any: false };
  }
}
