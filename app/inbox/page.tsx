import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { InboxPage } from "@/components/InboxPage";
import { isInboxTab, tabOfKind, type InboxKind, type InboxTab } from "@/lib/domain/inbox";

export const metadata = { title: "Inbox — ATC" };
export const dynamic = "force-dynamic";

// The inbox at full size — the window the bell opens, laid into the page:
// Alerts and Reports. A notification opens it here, on what it is about: an
// item (read by opening it) on its tab.

export default async function Inbox({ searchParams }: { searchParams: Promise<{ item?: string; tab?: string }> }) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const sp = await searchParams;
  const n = Number(sp.item);
  const itemId = Number.isInteger(n) && n > 0 ? n : null;

  let tab: InboxTab = sp.tab && isInboxTab(sp.tab) ? sp.tab : "alerts";
  if (itemId) {
    const item = await prisma.aiInboxItem.findFirst({ where: { id: itemId, userId: me.id }, select: { kind: true } });
    if (item) {
      // the item a notification opened is read by opening it
      await prisma.aiInboxItem.updateMany({ where: { id: itemId, userId: me.id, readAt: null }, data: { readAt: new Date() } });
      tab = tabOfKind(item.kind as InboxKind);
    }
  }
  // the page's name for a screen reader: the inbox shows its tabs, not a title (LIVE-8)
  return <><h1 className="sr-only">Inbox</h1><InboxPage tab={tab} openItem={itemId} /></>;
}
