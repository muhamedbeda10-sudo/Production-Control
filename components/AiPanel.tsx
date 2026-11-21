"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import type { AiLayout, AiView } from "@/components/AiWorkspace";
import { announceOpen, floatStore, isPhone, parseStored, useCloseWhenOtherOpens, usePhone, useWindowChrome } from "@/components/floatWindow";
import { handToAssistant } from "@/lib/aiAsk";
import type { AiTarget } from "@/lib/domain/aiExplain";
import { clampDockWidth } from "@/lib/domain/aiDock";
import { FloatWindow } from "@/components/FloatDock";

// The workspace (the chat, its Markdown and its charts) is the heaviest thing
// this layout could ship, and every page carries its button in the bar. So it is split
// into its own chunk and fetched the first time the window opens — a page
// that never opens it never downloads it. The window is only ever made in
// the browser (see `made` below), so there is nothing to prerender.
const AiWorkspace = dynamic(() => import("./AiWorkspace").then((m) => m.AiWorkspace), {
  ssr: false,
  loading: () => <div className="h-full grid place-items-center text-sm text-muted" role="status">Opening the assistant…</div>,
});

// The AI assistant on every page: its button in the bar (AppNav) opens it
// docked down the right of the screen, top to bottom, and the whole app —
// its bar and the page — moves left into the rest, so both are seen at once;
// its left edge is dragged to make it wider or narrower. One click fills
// the viewport with the chats down its side; on a phone it is always the
// whole screen. It stays open — and a chat being answered
// keeps going — while the person moves between pages, steps back to the
// side when a link in it opens a page, closes on Escape, and reopens as it
// was left. The inbox is a window of its own (components/InboxPanel); one of
// the two is open at a time. It sits inside <main>, where the app's control
// and table styles live, but is fixed to the window above the bar.

export interface AiPanelConfig {
  /** The assistant is open to this person. */
  ai: boolean;
  isOwner: boolean;
}

interface PanelState {
  open: boolean;
  large: boolean;
  view: AiView;
  /** Docked: how wide it was dragged (lib/domain/aiDock). */
  width: number;
}

interface PanelApi {
  /** The window shows now (open, and not on the assistant's own page). */
  shown: boolean;
  /** On the assistant's own page, which is the window at full size already. */
  aiPage: boolean;
  state: PanelState;
  /** Open on a view — or, already open on it, close. */
  toggle: (view?: AiView) => void;
  openTab: (view: AiView) => void;
  /** Open where it was left. */
  open: () => void;
  /** Open a new chat with this question in its box, for the person to send.
   *  Nothing for someone without the chat. */
  ask: (question: string) => void;
  /** "Ask AI": open a new chat about what was clicked — a chip over an empty
   *  box, for the person to type what they want to know and send. */
  askAbout: (target: AiTarget, page?: string) => void;
  /** The chat is open to this person. */
  canAsk: boolean;
  close: () => void;
  setLarge: (v: boolean) => void;
  /** Docked: keep this width. */
  setWidth: (width: number) => void;
  setView: (view: AiView) => void;
}

const Ctx = createContext<PanelApi | null>(null);

/** The window's switches — null where there is none (signed out, or nothing to show). */
export function useAiPanel(): PanelApi | null {
  return useContext(Ctx);
}

const store = floatStore("ai-panel:v2");
const serverRaw = () => "";

/** The assistant's own pages show it full size; the window stays out of their way. */
const onAiPage = (path: string) => path === "/ai" || path.startsWith("/ai/");

const VIEWS: AiView[] = ["chat", "history"];

export function AiPanelProvider({ config, children }: { config: AiPanelConfig; children: ReactNode }) {
  const on = config.ai;

  const raw = useSyncExternalStore(store.subscribe, store.read, serverRaw);
  const phone = usePhone();
  // opened since this page loaded: on a phone a window left open is not
  // reopened over the page by a reload — only by a tap (which may store
  // nothing new, so this is what shows it)
  const [openedNow, setOpenedNow] = useState(false);
  const state = useMemo<PanelState>(() => {
    const s = parseStored<PanelState>(raw);
    const view: AiView = s.view && VIEWS.includes(s.view) ? s.view : "chat";
    return { open: !!s.open && (openedNow || !isPhone()), large: !!s.large, view, width: clampDockWidth(s.width) };
  }, [raw, openedNow]);
  const pathname = usePathname();
  const aiPage = onAiPage(pathname);

  // a page opened from the window (a link in an answer) is shown: the large
  // window steps back to the side, and on a phone it closes
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (pathname === lastPath.current) return;
    lastPath.current = pathname;
    const cur = parseStored<PanelState>(store.read());
    if (cur.open && (cur.large || isPhone())) store.write({ ...cur, open: !isPhone(), large: false, view: cur.view && VIEWS.includes(cur.view) ? cur.view : "chat" });
  }, [pathname]);

  const shown = state.open && on && !aiPage;

  const put = useCallback(
    (next: Partial<PanelState>) => {
      if (next.open) {
        setOpenedNow(true);
        if (!state.open) announceOpen("ai");
      }
      store.write({ ...state, ...next });
    },
    [state],
  );
  const close = useCallback(() => put({ open: false }), [put]);

  useWindowChrome("ai", shown, shown && (state.large || phone), close);
  useCloseWhenOtherOpens("ai", shown, close);

  const api = useMemo<PanelApi>(() => {
    const fix = (v: AiView | undefined, cur: AiView): AiView => (v && VIEWS.includes(v) ? v : cur);
    return {
      shown,
      aiPage,
      state,
      toggle: (view) => {
        const v = fix(view, state.view);
        if (shown && (view === undefined || state.view === v)) put({ open: false });
        else put({ open: true, view: v });
      },
      openTab: (view) => put({ open: true, view: fix(view, state.view) }),
      open: () => put({ open: true, view: fix(undefined, state.view) }),
      ask: (question) => {
        if (!on) return;
        put({ open: true, view: "chat" });
        handToAssistant(question);
      },
      askAbout: (target, page) => {
        if (!on) return;
        put({ open: true, view: "chat" });
        handToAssistant("", { about: { target, page } });
      },
      canAsk: on,
      close,
      setLarge: (v) => put({ large: v }),
      setWidth: (width) => put({ width }),
      setView: (view) => put({ view: fix(view, state.view) }),
    };
  }, [on, shown, aiPage, state, put, close]);

  if (!on) return <>{children}</>;
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

/** The window itself — placed inside <main>; its button is in the bar
 *  (AppNav). The window is made the first time it opens, then kept (hidden
 *  when closed), so what it was doing carries on. */
export function AiPanel({ isOwner }: { isOwner: boolean }) {
  const p = useAiPanel();
  const phone = usePhone();
  const [made, setMade] = useState(false);
  if (p?.shown && !made) setMade(true);
  if (!p || p.aiPage || !made) return null;
  const { state } = p;
  const layout: AiLayout = phone ? "phone" : state.large ? "large" : "compact";

  return (
    <FloatWindow name="ai" label="AI assistant" edgeLabel="Resize the assistant" layout={layout} shown={p.shown} width={state.width} onWidth={p.setWidth} onClose={p.close}>
      <AiWorkspace
        view={state.view}
        onView={p.setView}
        layout={layout}
        visible={p.shown}
        isOwner={isOwner}
        onExpand={p.setLarge}
        onClose={p.close}
      />
    </FloatWindow>
  );
}
