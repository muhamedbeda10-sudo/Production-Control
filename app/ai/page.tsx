import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, denyScreen } from "@/lib/server/auth";
import { chatStatusFor, conversationsOf } from "@/lib/server/ai/panel";
import { chatTurnsOf } from "@/lib/server/ai/chatTurns";
import { AiWorkspacePage } from "@/components/AiWorkspace";

export const metadata = { title: "AI assistant — ATC" };
export const dynamic = "force-dynamic";

// The AI assistant at full size — the chat, with the list of chats beside it;
// a chat opened here keeps its address (?c=). Who may use it and how much is
// the owner's call (AI assistant settings).
export default async function AiPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const chat = await chatStatusFor(user);
  if (!chat.visible) denyScreen("/ai");

  const params = await searchParams;
  const wanted = Number(params.c);
  const [conversations, open] = await Promise.all([
    conversationsOf(user.id),
    Number.isInteger(wanted) && wanted > 0
      ? prisma.aiConversation.findFirst({ where: { id: wanted, userId: user.id }, include: { messages: { orderBy: { id: "asc" } } } })
      : null,
  ]);

  return (
    <>
      {/* the page's name for a screen reader: the workspace shows its chats, not a title (LIVE-8) */}
      <h1 className="sr-only">AI assistant</h1>
      <AiWorkspacePage
        initialChat={{
          isOwner: user.isOwner,
          status: chat.status,
          conversations,
          open: open ? { id: open.id, turns: await chatTurnsOf(open) } : null,
        }}
      />
    </>
  );
}
