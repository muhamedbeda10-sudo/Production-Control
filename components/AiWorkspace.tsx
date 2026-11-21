"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Bot, History, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, Plus, Settings, X } from "lucide-react";
import { AiChat, type ChatListApi } from "@/components/AiChat";
import { ChatList } from "@/components/AiChatList";
import { AiSidebar, useAiSide } from "@/components/AiSidebar";
import { loadAiChat } from "@/app/ai/panel/actions";
import { Loading, useTabData } from "@/components/useTabData";
import { usePhone } from "@/components/floatWindow";
import { FloatHead, HeadBtn } from "@/components/FloatDock";
import type { AiChatTurn } from "@/lib/domain/ai";

// The assistant's window: one head — New chat and the list of chats as
// coloured tiles in the middle (AI settings too, for the owner), expand and
// close at its end, its name read to a screen reader only — over the chat.
// The assistant is a chat that answers questions, with tables and charts:
// nothing more. In the large window a sidebar lists the chats beside it —
// dragged wider or narrower, hidden and shown from the head (AiSidebar); in
// the docked window and on a phone the chats open in place of the chat, with
// Back. The chat stays mounted through every switch (an answer being written
// keeps coming, a typed question is kept). The inbox is a window of its own
// (InboxPanel).

/** What the body shows: the chat, or the list of chats (the docked window and the phone). */
export type AiView = "chat" | "history";
export type AiLayout = "compact" | "large" | "phone";

export interface InitialChat {
  isOwner: boolean;
  status: Parameters<typeof AiChat>[0]["status"];
  conversations: Parameters<typeof AiChat>[0]["conversations"];
  open: { id: number; turns: AiChatTurn[] } | null;
}

/** A pane that is not the chat: Back to it, its name, then its content. */
function Pane({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="flex flex-col h-full">
      <div className="ai-pane-head">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          <ArrowLeft size={15} aria-hidden /> Back
        </button>
        <span className="text-sm font-semibold">{title}</span>
      </div>
      <div className="flex-1 min-h-0 flex flex-col">{children}</div>
    </div>
  );
}

export function AiWorkspace({
  view: asked,
  onView,
  layout,
  visible = true,
  isOwner,
  onExpand,
  onClose,
  initialChat,
  syncUrl = false,
}: {
  view: AiView;
  onView: (v: AiView) => void;
  layout: AiLayout;
  /** The window is open: a hidden one loads nothing new. */
  visible?: boolean;
  isOwner: boolean;
  /** Expand to the large window or back to the side — absent on the assistant's own page. */
  onExpand?: (large: boolean) => void;
  onClose?: () => void;
  initialChat?: InitialChat;
  syncUrl?: boolean;
}) {
  const large = layout === "large";
  // the large window has the chats beside the chat: "history" (left open in
  // the docked window or on a phone) is the chat there
  const view: AiView = large && asked === "history" ? "chat" : asked;
  const [chat, setChat] = useState<ChatListApi | null>(null);
  const [side, setSide] = useAiSide();

  // the chat's list of conversations, read fresh when it first shows
  const chatData = useTabData(loadAiChat, visible && !initialChat, false);
  const chatInit = initialChat ?? (chatData.data ? { isOwner, status: chatData.data.status, conversations: chatData.data.conversations, open: null } : null);

  // the list of chats, once opened, stays mounted
  const [historySeen, setHistorySeen] = useState(view === "history");
  if (visible && view === "history" && !historySeen) setHistorySeen(true);

  const back = () => onView("chat");
  const pickChat = (id: number) => {
    chat?.open(id);
    onView("chat");
  };
  const newChat = () => {
    chat?.newChat();
    onView("chat");
  };
  const subtitle = view === "chat" ? chat?.activeTitle ?? "Ask about the plant" : "Your chats";

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface">
      <FloatHead
        icon={Bot}
        tone="ai"
        title="AI assistant"
        sub={subtitle}
        busy={!!chat?.busy}
        center={[
          <HeadBtn key="new" tone={1} icon={Plus} label="New chat" onClick={newChat} disabled={!!chat?.busy} />,
          // beside the chat in the large window, in its place in the docked one and on a phone
          large ? (
            <HeadBtn
              key="chats"
              tone={2}
              icon={side.open ? PanelLeftClose : PanelLeftOpen}
              label="List of chats"
              on={side.open}
              onClick={() => setSide({ ...side, open: !side.open })}
            />
          ) : (
            <HeadBtn key="chats" tone={2} icon={History} label="Chats" on={view === "history"} onClick={() => onView(view === "history" ? "chat" : "history")} />
          ),
          isOwner && (
            <Link key="settings" href="/admin/ai" className="icon-btn ai-tool tone-8" title="AI settings" aria-label="AI settings">
              <Settings size={17} aria-hidden />
            </Link>
          ),
        ].filter(Boolean)}
      >
        {onExpand && layout !== "phone" && (
          <HeadBtn icon={large ? Minimize2 : Maximize2} label={large ? "Back to the side" : "Fill screen"} onClick={() => onExpand(!large)} />
        )}
        {onClose && <HeadBtn icon={X} label="Close" onClick={onClose} />}
      </FloatHead>

      <div className="flex flex-1 min-h-0">
        {large && (
          <AiSidebar key="side" side={side} onChange={setSide}>
            <ChatList api={chat} onPick={pickChat} onNew={newChat} />
          </AiSidebar>
        )}

        <div key="main" className="flex-1 min-w-0 relative">
          <div role="tabpanel" hidden={view !== "chat"} className="absolute inset-0">
            {chatInit ? (
              <AiChat
                isOwner={chatInit.isOwner}
                status={chatInit.status}
                conversations={chatInit.conversations}
                initial={chatInit.open}
                compact={!large}
                syncUrl={syncUrl}
                onApi={setChat}
              />
            ) : (
              <Loading error={chatData.error} onRetry={chatData.reload} />
            )}
          </div>
          {historySeen && (
            <div role="tabpanel" hidden={view !== "history"} className="absolute inset-0">
              <Pane title="Chats" onBack={back}>
                <ChatList api={chat} onPick={pickChat} onNew={newChat} heading={false} />
              </Pane>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The /ai page: the large window laid into the page, the chat in the address
 *  bar — on a phone the chats open in place of the chat, as in the window. */
export function AiWorkspacePage({ initialChat }: { initialChat: InitialChat }) {
  const [view, setView] = useState<AiView>("chat");
  const phone = usePhone();
  return (
    <div className="h-[var(--page-fill)] min-h-[420px] bg-surface border rounded-xl overflow-hidden shadow-[var(--shadow-sm)]">
      <AiWorkspace view={view} onView={setView} layout={phone ? "phone" : "large"} isOwner={initialChat.isOwner} initialChat={initialChat} syncUrl />
    </div>
  );
}
