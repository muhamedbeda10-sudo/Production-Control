import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { chatStatusFor, conversationsOf, quickIdsOf } from "@/lib/server/ai/panel";
import { openedChatOf } from "@/lib/server/ai/chatTurns";
import { quickReportsOf } from "@/lib/server/ai/reports";
import { AiWorkspacePage, type AiTab } from "@/components/AiWorkspace";
import { getSettings } from "@/lib/server/data";
import { parseAiHeadTools } from "@/lib/domain/aiHeadTools";

export const metadata = { title: "AI assistant — ATC" };
export const dynamic = "force-dynamic";
// an approved change runs in this page's action — an import or a plan for
// every machine can take a while
export const maxDuration = 300;

// The AI assistant at full size — the same tabs as the side panel (the chat,
// the inbox, the automations, the playbook, the tables it keeps, the saved reports); a chat opened here keeps its
// address (?c=). Who may use it, how much and for what is the owner's call
// (AI assistant settings, Users & Permissions).
export default async function AiPage({ searchParams }: { searchParams: Promise<{ c?: string; store?: string; pane?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const chat = await chatStatusFor(user);
  if (!chat.visible) redirect("/");

  const params = await searchParams;
  const wanted = Number(params.c);
  const store = Number(params.store);
  const [settings, conversations, reports, quick, open] = await Promise.all([
    getSettings(),
    conversationsOf(user.id),
    quickReportsOf(user.id),
    quickIdsOf(user),
    Number.isInteger(wanted) && wanted > 0
      ? prisma.aiConversation.findFirst({ where: { id: wanted, userId: user.id }, include: { messages: { orderBy: { id: "asc" } } } })
      : null,
  ]);
  const storeId = Number.isInteger(store) && store > 0 ? store : null;
  const tabs: AiTab[] = ["chat", ...(hasPerm(user, "ai.automations") ? (["automations"] as const) : []), "playbook", "stores", "reports"];

  return (
    <AiWorkspacePage
      tabs={tabs}
      headTools={parseAiHeadTools(settings.aiHeadTools)}
      settings={user.isOwner}
      initialStore={storeId}
      initialPane={storeId ? "stores" : params.pane === "reports" ? "reports" : null}
      initialChat={{
        isOwner: user.isOwner,
        status: chat.status,
        conversations,
        reports,
        quick,
        open: open ? { id: open.id, ...(await openedChatOf(open)) } : null,
      }}
    />
  );
}
