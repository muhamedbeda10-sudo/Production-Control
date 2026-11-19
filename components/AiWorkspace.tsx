"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Bot, ClipboardList, Maximize2, MessageSquare, Minimize2, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { AiChat, type ChatListApi } from "@/components/AiChat";
import { ChatList } from "@/components/AiChatList";
import { AiSidebar, useAiSide } from "@/components/AiSidebar";
import { AutomationsView } from "@/components/AutomationsView";
import { PlaybookView } from "@/components/PlaybookView";
import { AiStoresView } from "@/components/AiStoresView";
import { AiReportsView } from "@/components/AiReportsView";
import { AiReportStudio } from "@/components/AiReportStudio";
import { reportStudioQuestion } from "@/lib/domain/aiQuickActions";
import { handToAssistant } from "@/lib/aiAsk";
import { MemoryDialog } from "@/components/AiFeedback";
import type { AiFeedbackRating } from "@/lib/domain/aiLearn";
import { loadAiChat, loadAutomations, loadPlaybook, loadReports, loadStores } from "@/app/ai/panel/actions";
import { Loading, useTabData } from "@/components/useTabData";
import { usePhone } from "@/components/floatWindow";
import { FloatHead, HeadBtn } from "@/components/FloatDock";
import { AI_HEAD_TOOL_ICON } from "@/components/AiHeadToolIcons";
import { AI_HEAD_TOOL, AI_HEAD_TOOLS, type AiHeadTool } from "@/lib/domain/aiHeadTools";
import type { AiChatTurn } from "@/lib/domain/ai";
import type { AiActionView } from "@/lib/domain/aiActions";

// The assistant's window: one head — its tools as coloured tiles in the
// middle (the ones the plant shows, in its order — lib/domain/aiHeadTools, AI settings), expand and
// close at its end, its name read to a screen reader only — over the chat.
// In the large window a sidebar lists the chats beside it —
// dragged wider or narrower, hidden and shown from the head (AiSidebar); in
// the docked window and on a phone the chats open in place of the chat, with
// Back. The chat stays mounted through every switch (an answer being written
// keeps coming, a typed question is kept); the automations read again each
// time they are opened. The inbox is a window of its own (InboxPanel).
//
// A saved report can be open BESIDE the chat (components/AiReportStudio.tsx,
// from the Reports pane's "Change with AI"): the report on one side, the chat
// on the other — one over the other's place in the docked window and on a
// phone, with a switch — and the report is read again whenever an answer
// changed it, so what the person asks for lands in front of them.

export type AiTab = "chat" | "automations" | "playbook" | "stores" | "reports";
/** What the body shows: a tab, or the list of chats (the docked window and the phone). */
export type AiView = AiTab | "history";
export type AiLayout = "compact" | "large" | "phone";

export interface InitialChat {
  isOwner: boolean;
  status: Parameters<typeof AiChat>[0]["status"];
  conversations: Parameters<typeof AiChat>[0]["conversations"];
  /** The saved reports the chat's tile offers. */
  reports: Parameters<typeof AiChat>[0]["reports"];
  /** The tiles this person's assistant can do (lib/domain/aiQuickActions quickIdsFor). */
  quick?: Parameters<typeof AiChat>[0]["quick"];
  open: { id: number; turns: AiChatTurn[]; actions: AiActionView[]; ratings?: Record<number, AiFeedbackRating> } | null;
}

/** A pane that is not the chat: Back to it, its name, then its content. */
export function Pane({ title, onBack, children, padded = true, scroll = true }: { title: string; onBack: () => void; children: ReactNode; padded?: boolean; /** Off: the content scrolls its own parts. */ scroll?: boolean }) {
  return (
    <div className="flex flex-col h-full">
      <div className="ai-pane-head">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          <ArrowLeft size={15} aria-hidden /> Back
        </button>
        <span className="text-sm font-semibold">{title}</span>
      </div>
      <div className={`flex-1 min-h-0 ${scroll ? "overflow-y-auto" : "flex flex-col"} ${padded ? "p-3 md:p-4" : ""}`}>{children}</div>
    </div>
  );
}

export function AiWorkspace({
  tabs,
  view: asked,
  onView,
  layout,
  visible = true,
  isOwner,
  onExpand,
  onClose,
  initialChat,
  syncUrl = false,
  initialStore = null,
  headTools = AI_HEAD_TOOLS,
}: {
  tabs: AiTab[];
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
  /** The table the Tables pane opens on (a link from the chat: /ai?store=). */
  initialStore?: number | null;
  /** The head's tiles the plant shows, in order (lib/domain/aiHeadTools) — all of them when left out. */
  headTools?: readonly AiHeadTool[];
}) {
  const hasChat = tabs.includes("chat");
  const large = layout === "large";
  // the large window has the chats beside the chat: "history" (left open in
  // the docked window or on a phone) is the chat there
  const view: AiView = large && asked === "history" ? "chat" : asked;
  const [chat, setChat] = useState<ChatListApi | null>(null);
  const [side, setSide] = useAiSide();

  // the chat's list of conversations, read fresh when it first shows
  const chatData = useTabData(loadAiChat, hasChat && visible && !initialChat, false);
  const chatInit = initialChat ?? (chatData.data ? { isOwner: chatData.data.isOwner, status: chatData.data.status, conversations: chatData.data.conversations, reports: chatData.data.reports, quick: chatData.data.quick, open: null } : null);

  const automations = useTabData(loadAutomations, tabs.includes("automations") && visible && view === "automations", true);
  const playbook = useTabData(loadPlaybook, tabs.includes("playbook") && visible && view === "playbook", false);
  const stores = useTabData(loadStores, tabs.includes("stores") && visible && view === "stores", true);
  // read again on every showing: a report saved in the chat is on the pane the next time it opens
  const reports = useTabData(loadReports, tabs.includes("reports") && visible && view === "reports", true);
  // the chat's "Run a saved report" tile follows the pane's list as it is read — one kept, renamed or deleted there
  const paneReports = reports.data?.reports;
  const setQuickReports = chat?.setReports;
  useEffect(() => {
    if (paneReports && setQuickReports) setQuickReports(paneReports.map(({ id, name }) => ({ id, name })));
  }, [paneReports, setQuickReports]);
  // the report open beside the chat, the answers that changed it so far, and the last file an answer made
  const [studio, setStudio] = useState<{ id: number; name: string; form: string | null } | null>(null);
  const [studioRev, setStudioRev] = useState(0);
  const [filled, setFilled] = useState<number | null>(null);
  // where there is no room for both (the docked window, a phone): which of the two shows
  const [studioSide, setStudioSide] = useState<"form" | "chat">("form");
  const refreshReports = reports.refresh;
  /** Open a saved report beside the chat, with the question that starts the work in the chat's box. */
  const workOnReport = (r: { id: number; name: string; form: string | null }) => {
    setStudio(r);
    setFilled(null);
    setStudioSide("form");
    handToAssistant(reportStudioQuestion(r));
    onView("chat");
  };
  /** A question of the Reports pane: in the chat's box, in a new chat, for the person to send. */
  const askFromReports = (question: string) => {
    if (!question) return;
    handToAssistant(question);
    onView("chat");
  };

  // the panes opened so far stay mounted; the rest are not made yet
  const [visited, setVisited] = useState<Set<AiView>>(() => new Set([view]));
  if (visible && !visited.has(view)) setVisited(new Set(visited).add(view));

  const [memoryOpen, setMemoryOpen] = useState(false);
  const back = () => onView("chat");
  const pickChat = (id: number) => {
    chat?.open(id);
    onView("chat");
  };
  const newChat = () => {
    chat?.newChat();
    onView("chat");
  };
  const subtitle =
    view === "chat" ? chat?.activeTitle ?? "Ask about the plant" : view === "history" ? "Your chats" : view === "automations" ? "Automations" : view === "stores" ? "Tables" : view === "reports" ? "Saved reports" : "Playbook";

  // the head's tiles: the ones the plant shows, in its order (AI settings), less what is not open to this person
  const tile = (id: AiHeadTool): ReactNode => {
    const { label, tone } = AI_HEAD_TOOL[id];
    const icon = AI_HEAD_TOOL_ICON[id];
    switch (id) {
      case "new":
        return hasChat && <HeadBtn key={id} tone={tone} icon={icon} label={label} onClick={newChat} disabled={!!chat?.busy} />;
      case "chats":
        if (!hasChat) return null;
        // beside the chat in the large window, in its place in the docked one and on a phone
        return large ? (
          <HeadBtn
            key={id}
            tone={tone}
            icon={side.open ? PanelLeftClose : PanelLeftOpen}
            label="List of chats"
            on={side.open}
            // from the playbook or the automations it brings the chat back, with its list
            onClick={() => {
              if (view !== "chat") {
                onView("chat");
                if (!side.open) setSide({ ...side, open: true });
              } else setSide({ ...side, open: !side.open });
            }}
          />
        ) : (
          <HeadBtn key={id} tone={tone} icon={icon} label={label} on={view === "history"} onClick={() => onView(view === "history" ? "chat" : "history")} />
        );
      case "memory":
        return hasChat && <HeadBtn key={id} tone={tone} icon={icon} label={label} on={memoryOpen} onClick={() => setMemoryOpen(true)} />;
      case "reports":
      case "playbook":
      case "stores":
      case "automations":
        return tabs.includes(id) && <HeadBtn key={id} tone={tone} icon={icon} label={label} on={view === id} onClick={() => onView(id)} />;
      case "settings": {
        const Icon = icon;
        return (
          isOwner && (
            <Link key={id} href="/admin/ai" className={`icon-btn ai-tool tone-${tone}`} title={label} aria-label={label}>
              <Icon size={17} aria-hidden />
            </Link>
          )
        );
      }
    }
  };
  const tiles = headTools.map(tile).filter(Boolean);

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface">
      {memoryOpen && <MemoryDialog onClose={() => setMemoryOpen(false)} />}
      <FloatHead
        icon={Bot}
        tone="ai"
        title="AI assistant"
        sub={subtitle}
        busy={!!chat?.busy}
        center={tiles.length > 0 ? tiles : undefined}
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
          {hasChat && (
            <div role="tabpanel" hidden={view !== "chat"} className={`absolute inset-0 ${studio ? `ai-studio ${large ? "ai-studio-wide" : ""}` : ""}`} data-side={studio ? studioSide : undefined}>
              {studio && !large && (
                <div key="switch" className="ai-studio-switch">
                  <div className="seg" role="group" aria-label="Report or chat">
                    <button type="button" className={`seg-icon ${studioSide === "form" ? "on" : ""}`} aria-pressed={studioSide === "form"} onClick={() => setStudioSide("form")} title="The report" aria-label="The report"><ClipboardList size={15} aria-hidden /></button>
                    <button type="button" className={`seg-icon ${studioSide === "chat" ? "on" : ""}`} aria-pressed={studioSide === "chat"} onClick={() => setStudioSide("chat")} title="The chat" aria-label="The chat"><MessageSquare size={15} aria-hidden /></button>
                  </div>
                </div>
              )}
              {studio && (
                <div key="form" className="ai-studio-form">
                  <AiReportStudio key={studio.id} report={studio} rev={studioRev} made={filled} onClose={() => setStudio(null)} onChanged={refreshReports} />
                </div>
              )}
              {/* the chat keeps its place among the children whether a form is open or not: it is never made again */}
              <div key="chat" className={studio ? "ai-studio-chat" : "h-full"}>
                {chatInit ? (
                  <AiChat
                    isOwner={chatInit.isOwner}
                    status={chatInit.status}
                    conversations={chatInit.conversations}
                    reports={chatInit.reports}
                    quick={chatInit.quick}
                    initial={chatInit.open}
                    compact={!large || !!studio}
                    syncUrl={syncUrl}
                    canAutomate={tabs.includes("automations")}
                    onApi={setChat}
                    // (the Reports pane reads again by itself the next time it shows, the chat's own list as the answer lands)
                    onChanged={() => setStudioRev((n) => n + 1)}
                    onFile={setFilled}
                  />
                ) : (
                  <Loading error={chatData.error} onRetry={chatData.reload} />
                )}
              </div>
            </div>
          )}
          {hasChat && visited.has("history") && (
            <div role="tabpanel" hidden={view !== "history"} className="absolute inset-0">
              <Pane title="Chats" onBack={back} padded={false} scroll={false}>
                <ChatList api={chat} onPick={pickChat} onNew={newChat} heading={false} />
              </Pane>
            </div>
          )}
          {tabs.includes("automations") && visited.has("automations") && (
            <div role="tabpanel" hidden={view !== "automations"} className="absolute inset-0">
              <Pane title="Automations" onBack={back}>
                {automations.data ? (
                  <div className={large ? "max-w-4xl mx-auto" : ""}>
                    <AutomationsView
                      automations={automations.data.automations}
                      canTime={automations.data.allowed}
                      onChanged={automations.reload}
                      status={{ paused: automations.data.paused, inHours: automations.data.inHours, hours: automations.data.hours, stale: automations.data.stale, allowed: automations.data.allowed }}
                      builder={{ meId: automations.data.meId, people: automations.data.people }}
                    />
                  </div>
                ) : (
                  <Loading error={automations.error} onRetry={automations.reload} />
                )}
              </Pane>
            </div>
          )}
          {tabs.includes("playbook") && visited.has("playbook") && (
            <div role="tabpanel" hidden={view !== "playbook"} className="absolute inset-0">
              <Pane title="Playbook" onBack={back}>
                {playbook.data ? (
                  <div className={large ? "max-w-4xl mx-auto" : ""}>
                    <PlaybookView rules={playbook.data.rules} canEdit={playbook.data.canEdit} left={playbook.data.left} onChanged={playbook.reload} />
                  </div>
                ) : (
                  <Loading error={playbook.error} onRetry={playbook.reload} />
                )}
              </Pane>
            </div>
          )}
          {tabs.includes("reports") && visited.has("reports") && (
            <div role="tabpanel" hidden={view !== "reports"} className="absolute inset-0">
              <Pane title="Saved reports" onBack={back}>
                {reports.data ? (
                  <AiReportsView data={reports.data} canAutomate={tabs.includes("automations")} onAsk={askFromReports} onWork={hasChat ? workOnReport : undefined} onChanged={reports.refresh} />
                ) : (
                  <Loading error={reports.error} onRetry={reports.reload} />
                )}
              </Pane>
            </div>
          )}
          {tabs.includes("stores") && visited.has("stores") && (
            <div role="tabpanel" hidden={view !== "stores"} className="absolute inset-0">
              <Pane title="Tables" onBack={back}>
                {stores.data ? (
                  <AiStoresView stores={stores.data.stores} initial={initialStore} onReload={stores.reload} />
                ) : (
                  <Loading error={stores.error} onRetry={stores.reload} />
                )}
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
export function AiWorkspacePage({ tabs, initialChat, settings, initialStore = null, initialPane = null, headTools }: { tabs: AiTab[]; initialChat: InitialChat; settings: boolean; /** The head's tiles the plant shows, in order. */ headTools?: readonly AiHeadTool[]; /** The table the Tables pane opens on. */ initialStore?: number | null; /** The pane the page opens on (a link: /ai?pane=reports, /ai?store=N) — the chat when left out. */ initialPane?: AiTab | null }) {
  const [view, setView] = useState<AiView>(initialPane && tabs.includes(initialPane) ? initialPane : "chat");
  // a link to a pane followed while the page is open (What's new → /ai?pane=reports, a table's link in an answer) opens it too
  const [linked, setLinked] = useState(initialPane);
  if (linked !== initialPane) {
    setLinked(initialPane);
    if (initialPane && tabs.includes(initialPane)) setView(initialPane);
  }
  const phone = usePhone();
  return (
    <div className="h-[var(--page-fill)] min-h-[420px] bg-surface border rounded-xl overflow-hidden shadow-[var(--shadow-sm)]">
      <AiWorkspace tabs={tabs} view={view} onView={setView} layout={phone ? "phone" : "large"} isOwner={settings} initialChat={initialChat} syncUrl initialStore={initialStore} headTools={headTools} />
    </div>
  );
}
