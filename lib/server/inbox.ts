import "server-only";
import { prisma } from "@/lib/db";
import {
  INBOX_POPUP_PREVIEW, INBOX_POPUP_SHOWN, INBOX_TABS, NO_INBOX_HEAD, inboxPreview, tabOfKind, type InboxHead, type InboxKind, type InboxPopupItem, type InboxTab,
} from "@/lib/domain/inbox";

/** The bar's poll: the unread count and the newest unread item, in one query. */
export async function inboxHead(userId: number): Promise<InboxHead> {
  const r = await prisma.aiInboxItem.aggregate({ where: { userId, readAt: null }, _count: { _all: true }, _max: { id: true } });
  return { unread: r._count._all, latestId: r._max.id ?? 0 };
}

/** What may pop up on the screen: the newest unread items but what the
 *  person sent themselves (a reply kept from their own chat). The page shows each once, for a few seconds (components/InboxAlerts.tsx). */
export async function inboxPopups(userId: number): Promise<InboxPopupItem[]> {
  const rows = await prisma.aiInboxItem.findMany({
    where: { userId, readAt: null, OR: [{ fromUserId: null }, { fromUserId: { not: userId } }] },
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
