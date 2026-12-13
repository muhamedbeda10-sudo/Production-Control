"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  AlertCircle, ArrowDown, BarChart3, Bot, Boxes, Camera, Check, ChevronRight, Clock, Copy, CornerDownRight, Factory,
  Layers, ListChecks, Loader2, MessageCircleQuestion, Mic, MicOff, MousePointerClick, Paperclip, FileText, RotateCcw, Search, Send, Sparkles, Square, X,
} from "lucide-react";
import { AiMarkdown } from "@/components/AiMarkdown";
import { AiPrintButton } from "@/components/AiPrint";
import { AiQuestionsDialog } from "@/components/AiQuestions";
import { useAsk, useConfirm } from "@/components/DataTable";
import { deleteAiConversations, loadAiConversation, pinAiConversations, renameAiConversation } from "@/app/ai/actions";
import { loadAiChat } from "@/app/ai/panel/actions";
import { useSpeechInput } from "@/lib/speechInput";
import { useAutoGrow } from "@/lib/autoGrow";
import { AI_PHOTO_QUESTION } from "@/lib/domain/photoOutput";
import { AI_FILE_ACCEPT, AI_FILE_MAX_BYTES, AI_FILE_QUESTION } from "@/lib/domain/chatFiles";
import { AI_MAX_QUESTION, aiModel, usdText, type AiChatTurn, type AiStep } from "@/lib/domain/ai";
import { AI_CONVERSATION_TITLE_MAX, followupsOf, hasPageSuggestions, questionsOf, suggestionsFor, withoutFollowups } from "@/lib/domain/aiAnswer";
import { durationText } from "@/lib/domain/format";
import { onHandedQuestion, takeHandedQuestion, type HandedAbout } from "@/lib/aiAsk";
import { AI_ASK_MAX, explainQuestion, splitExplain, targetLabel } from "@/lib/domain/aiExplain";
import type { AiChatStatus } from "@/lib/server/ai/panel";
import { captureAiPage } from "@/lib/domain/aiScreen";
import { tabForPath } from "@/lib/domain/tabs";
import { useActiveLine, useCarryLine } from "@/components/LineContext";
import { readAiStream } from "@/lib/aiStream";
import { AiActionCard } from "@/components/AiActionCard";
import type { AiActionCard as ActionCard } from "@/lib/domain/aiActions";
import { Badge, badgeClass } from "@/components/Badge";

// The AI assistant's chat: the person asks, it answers. The open conversation
// (whoever holds the chat draws the list of them — components/AiChatList —
// from `onApi`), the answer streaming in as it is written, in words, tables
// and charts (components/AiMarkdown) — the look-ups it makes as a timeline
// (each with its time and its rows, folded once the answer is in), the next
// questions it offers as chips, and a bar under it naming the model, the time
// and (for the owner) the cost, with Copy and Print. The assistant reads the
// plant's figures; a change it prepares is an approval card under the answer
// (components/AiActionCard) that the person approves or rejects. Stop halts an answer — the server
// stops too and keeps what was written; Retry asks a failed question again;
// ↑ in the empty box brings the last question back. The model and the effort
// are the owner's, the same for everyone (AI assistant settings → Models).
// A question handed over from elsewhere on the page (a cockpit decision's
// "Ask") lands in the box, for the person to send. A right-click's "Ask AI"
// lands as a chip over the box naming what was clicked: the person types what
// they want to know about it (or sends it as it is, to have it explained),
// and what the screen showed goes with their words — folded under the same
// chip on the question after. An empty chat opens on questions worth asking
// about the page on screen (lib/domain/aiAnswer's suggestionsFor).

interface Turn extends AiChatTurn {
  error?: string;
  /** The steps of a live answer — each look-up with its timing. */
  steps?: AiStep[];
  /** How long it took and what it cost — a live answer's. */
  ms?: number;
  cost?: number;
  /** Stopped by the person before it finished. */
  stopped?: boolean;
  /** When the question went — the live line counts from it. */
  startedAt?: number;
  /** The photo sent with a live question, as the box showed it. */
  photoUrl?: string;
}

/** A file read off the person's device for the next question (ADR 0075): its name and its bytes as base64. */
interface BoxFile { name: string; data: string }

/** The file's bytes as base64 (what the chat route reads). */
const fileBase64 = (f: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
  r.onerror = () => reject(new Error("The file could not be opened."));
  r.readAsDataURL(f);
});

export interface Conv {
  id: number;
  title: string;
  updatedAt: string;
  pinned?: boolean;
}

/** The chat's list of conversations and what moves it — handed to whoever
 *  draws the list outside the chat (the popup's sidebar, its History pane). */
export interface ChatListApi {
  convs: Conv[];
  activeId: number | null;
  activeTitle: string | null;
  busy: boolean;
  open: (id: number) => void;
  newChat: () => void;
  /** Delete these chats, once the person confirms — whether they went, and why not when it failed. */
  removeMany: (list: Conv[]) => Promise<ListResult>;
  rename: (c: Conv) => Promise<ListResult>;
  /** Pin (or unpin) these chats together — whether it worked. */
  pinMany: (list: Conv[], pinned: boolean) => Promise<ListResult>;
}

/** What a move on the list came to: done, or the reason it failed (none when the person cancelled). */
export interface ListResult {
  ok: boolean;
  error?: string;
}

export type { AiChatStatus };

const SUGGESTION_ICONS = [ListChecks, Clock, Factory, Boxes, BarChart3, Layers];

/** "Opus 5.5" — the model as the answer's bar names it. */
const modelShort = (id: string) => aiModel(id).label.replace(/^Claude\s+/, "");

export function AiChat({
  isOwner,
  status,
  conversations,
  initial,
  compact = false,
  syncUrl = true,
  onApi,
}: {
  isOwner: boolean;
  status: AiChatStatus;
  conversations: Conv[];
  initial: { id: number; turns: AiChatTurn[] } | null;
  /** Narrow (the docked window, a phone): the suggestions and questions in fewer columns. */
  compact?: boolean;
  /** Keep the open chat in the address bar (the /ai page). */
  syncUrl?: boolean;
  /** Told the list and its moves whenever they change. */
  onApi?: (api: ChatListApi) => void;
}) {
  const pathname = usePathname() ?? "/ai";
  const line = useActiveLine();
  const carryLine = useCarryLine();
  const [convs, setConvs] = useState<Conv[]>(conversations);
  const [activeId, setActiveId] = useState<number | null>(initial?.id ?? null);
  const [turns, setTurns] = useState<Turn[]>(initial?.turns ?? []);
  const [input, setInput] = useState("");
  // what an "Ask AI" was picked on, waiting over the box for the person's question
  const [about, setAbout] = useState<HandedAbout | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<string | null>(null);
  const [spent, setSpent] = useState({ user: status.userSpent, plant: status.plantSpent, userToday: status.userSpentToday, plantToday: status.plantSpentToday });
  const [loadErr, setLoadErr] = useState<string | null>(null);
  // what went wrong with the box itself (a dictation, a question too long)
  const [boxErr, setBoxErr] = useState<string | null>(null);
  // a photo going with the next question (a paper to record, a part, a screen): shrunk as Record papers shrinks one
  const [photo, setPhoto] = useState<{ name: string; data: string; url: string } | null>(null);
  // a photo being shrunk: the question waits for it
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  // a PDF, a workbook or a CSV going with the next question (drawings, a parts list)
  const [doc, setDoc] = useState<BoxFile | null>(null);
  const docInput = useRef<HTMLInputElement>(null);
  // dictating a question: the browser's own speech recognition, in the plant's Arabic
  const speech = useSpeechInput({ onText: (update) => setInput(update), onError: setBoxErr });
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const sending = useRef(false);
  const aborter = useRef<AbortController | null>(null);
  /** The running question's first event reached the screen (its chat is in the list). */
  const started = useRef(false);
  const [showLatest, setShowLatest] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(box, input);
  // deltas arrive token by token — gathered and drawn a few times a second
  const delta = useRef("");
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ask, askDialog] = useAsk();
  const [confirmIt, confirmDialog] = useConfirm();
  // the prompts as refs: they are made anew each render, and the list's
  // moves must keep their identity (the window keeps them in state)
  const askRef = useRef(ask);
  askRef.current = ask;
  const confirmRef = useRef(confirmIt);
  confirmRef.current = confirmIt;

  const capReached =
    (status.userCap > 0 && spent.user >= status.userCap) ||
    (status.plantCap > 0 && spent.plant >= status.plantCap) ||
    (status.userDayCap > 0 && spent.userToday >= status.userDayCap) ||
    (status.plantDayCap > 0 && spent.plantToday >= status.plantDayCap);
  const canAsk = status.ok && !capReached;

  // a question handed over from the page (a cockpit decision's "Ask"): in a
  // new chat, in the box beside any draft, ready to send — taken when the
  // chat is made, when one is handed over, and once an answer being written
  // ends (never into it). A right-click's "Ask AI" waits over the box as
  // a chip, for the person to type what they want to know about it.
  /** In the box beside any draft, ready to send. */
  const putInBox = (q: string) => {
    setInput((draft) => (draft.trim() ? `${draft.trimEnd()}\n\n${q}` : q));
    // the window may still be opening: focus once it shows
    requestAnimationFrame(() => box.current?.focus());
  };
  const takeHanded = useRef<() => void>(() => {});
  takeHanded.current = () => {
    if (busy || sending.current) return;
    const h = takeHandedQuestion();
    if (!h) return;
    if (turns.length > 0 || activeId !== null) newChat();
    if (h.about) {
      setAbout(h.about);
      // the window may still be opening: focus once it shows
      requestAnimationFrame(() => box.current?.focus());
    } else putInBox(h.question);
  };
  useEffect(() => {
    takeHanded.current();
    return onHandedQuestion(() => takeHanded.current());
  }, []);
  useEffect(() => {
    if (!busy) takeHanded.current();
  }, [busy]);

  // Keep following only while the person is at the bottom. Reading an older
  // figure must not be interrupted by every token of the next answer.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // an empty chat opens on its suggestions, at the top
    if (turns.length === 0) el.scrollTop = 0;
    else if (following.current) el.scrollTop = el.scrollHeight;
    else setShowLatest(true);
  }, [turns, live]);

  useEffect(() => () => { if (flushTimer.current) clearTimeout(flushTimer.current); }, []);

  const patchLast = (f: (t: Turn) => Turn) =>
    setTurns((all) => {
      if (all.length === 0) return all;
      const copy = all.slice();
      copy[copy.length - 1] = f(copy[copy.length - 1]);
      return copy;
    });

  const flush = () => {
    flushTimer.current = null;
    const d = delta.current;
    delta.current = "";
    if (d) patchLast((t) => ({ ...t, text: t.text + d }));
  };

  const setUrl = useCallback(
    (id: number | null) => {
      // a line the address names stays in it, so the next question asks on it too
      if (syncUrl) window.history.replaceState(null, "", carryLine(id ? `/ai?c=${id}` : "/ai"));
    },
    [syncUrl, carryLine],
  );

  const open = useCallback(
    async (id: number) => {
      if (busy) return;
      setLoadErr(null);
      const r = await loadAiConversation({ id });
      if (!r.ok) {
        setLoadErr(r.error);
        return;
      }
      setActiveId(id);
      setPhoto(null);
      following.current = true;
      setShowLatest(false);
      setTurns(r.data);
      setUrl(id);
    },
    [busy, setUrl],
  );

  const newChat = useCallback(() => {
    if (busy) return;
    setActiveId(null);
    setPhoto(null);
    following.current = true;
    setShowLatest(false);
    setTurns([]);
    setLoadErr(null);
    setUrl(null);
    box.current?.focus();
  }, [busy, setUrl]);

  const removeMany = useCallback(
    async (list: Conv[]) => {
      if (busy || list.length === 0) return { ok: false };
      const ok = await confirmRef.current({
        title: list.length === 1 ? "Delete this chat?" : `Delete ${list.length} chats?`,
        body: "They go for good, with their answers. What they cost stays in the usage log.",
        items: list.map((c) => c.title),
        confirmLabel: list.length === 1 ? "Delete" : `Delete ${list.length}`,
        danger: true,
      });
      if (!ok) return { ok: false };
      const r = await deleteAiConversations({ ids: list.map((c) => c.id) }).catch(() => null);
      if (!r?.ok) return { ok: false, error: r?.error ?? "Could not delete them — try again." };
      const gone = new Set(r.data);
      setConvs((all) => all.filter((x) => !gone.has(x.id)));
      if (activeId !== null && gone.has(activeId)) newChat();
      return { ok: true };
    },
    [busy, activeId, newChat],
  );

  const rename = useCallback(
    async (c: Conv) => {
      const v = await askRef.current({
        title: "Rename this chat",
        tone: "ai",
        fields: [{ name: "title", label: "Name", type: "text", defaultValue: c.title, required: true, placeholder: "e.g. Welding — week 43" }],
        confirmLabel: "Rename",
      });
      const title = v?.title.replace(/\s+/g, " ").trim().slice(0, AI_CONVERSATION_TITLE_MAX);
      if (!title || title === c.title) return { ok: false };
      const r = await renameAiConversation({ id: c.id, title }).catch(() => null);
      if (!r?.ok) return { ok: false, error: r?.error ?? "Could not rename it — try again." };
      setConvs((all) => all.map((x) => (x.id === c.id ? { ...x, title } : x)));
      return { ok: true };
    },
    [],
  );

  const pinMany = useCallback(async (list: Conv[], pinned: boolean) => {
    if (list.length === 0) return { ok: false };
    const r = await pinAiConversations({ ids: list.map((c) => c.id), pinned }).catch(() => null);
    if (!r?.ok) return { ok: false, error: r?.error ?? "Could not pin them — try again." };
    const changed = new Set(r.data);
    setConvs((all) => all.map((x) => (changed.has(x.id) ? { ...x, pinned } : x)));
    return { ok: true };
  }, []);

  const activeTitle = convs.find((c) => c.id === activeId)?.title ?? null;

  // the list outside the chat follows it
  useEffect(() => {
    onApi?.({ convs, activeId, activeTitle, busy, open, newChat, removeMany, rename, pinMany });
  }, [onApi, convs, activeId, activeTitle, busy, open, newChat, removeMany, rename, pinMany]);

  function handle(ev: { type: string; [k: string]: unknown }, question: string) {
    if (ev.type === "start") {
      started.current = true;
      const id = Number(ev.conversationId);
      setActiveId(id);
      setUrl(id);
      setConvs((all) => [{ id, title: String(ev.title ?? question), updatedAt: new Date().toISOString(), pinned: all.find((c) => c.id === id)?.pinned ?? false }, ...all.filter((c) => c.id !== id)]);
      const model = typeof ev.model === "string" ? ev.model : undefined;
      if (model) patchLast((t) => ({ ...t, model }));
    } else if (ev.type === "status") {
      flush();
      setLive(String(ev.text ?? ""));
    } else if (ev.type === "step") {
      flush();
      const step = ev as unknown as AiStep;
      if (typeof step.id !== "string" || typeof step.text !== "string") return;
      patchLast((t) => {
        const steps = t.steps ?? [];
        const at = steps.findIndex((s) => s.id === step.id);
        return { ...t, steps: at >= 0 ? steps.map((s, i) => (i === at ? { ...s, ...step } : s)) : [...steps, step] };
      });
    } else if (ev.type === "action") {
      const card = ev.action as ActionCard | undefined;
      if (!card || typeof card.id !== "number") return;
      patchLast((t) => ({ ...t, actions: [...(t.actions ?? []).filter((a) => a.id !== card.id), card] }));
    } else if (ev.type === "text") {
      setLive(null);
      delta.current += String(ev.delta ?? "");
      if (!flushTimer.current) flushTimer.current = setTimeout(flush, 60);
    } else if (ev.type === "done") {
      flush();
      const cost = Number(ev.costUsd ?? 0);
      const ms = Number(ev.totalMs);
      setSpent((s) => ({ user: s.user + cost, plant: s.plant + cost, userToday: s.userToday + cost, plantToday: s.plantToday + cost }));
      patchLast((t) => ({ ...t, cost, ...(Number.isFinite(ms) ? { ms } : {}), ...(ev.error ? { error: String(ev.error) } : {}) }));
    }
  }

  /** Stop the answer being written: the server stops the model too, keeps
   *  what was written in this chat, and frees the next question. */
  function stop() {
    aborter.current?.abort();
  }

  /** The chats read again — after a stop before the chat's first event
   *  reached the screen, the new chat is on the server and not in the list. */
  async function refreshList() {
    const r = await loadAiChat();
    if (!r.ok || r.data.conversations.length === 0) return;
    setConvs(r.data.conversations);
    const newest = r.data.conversations.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
    setActiveId(newest.id);
    setUrl(newest.id);
  }

  /** Ask — the box's words, or (with `on`) the person's words about what an
   *  "Ask AI" was picked on. */
  async function askQuestion(text: string, on?: HandedAbout | null) {
    // an "Ask AI": the person's words first, then what they clicked
    const sentPhoto = photo, sentDoc = doc;
    const question = on ? explainQuestion(on.target, on.page, text) : text.trim() || (sentPhoto ? AI_PHOTO_QUESTION : sentDoc ? AI_FILE_QUESTION : "");
    if (!question || busy || photoBusy || sending.current || !canAsk) return;
    // words past the share kept for them would be cut without a word
    if (on && text.trim().length > AI_ASK_MAX) {
      setBoxErr(`With what you clicked, a question takes at most ${AI_ASK_MAX} characters — shorten it, or remove the chip.`);
      return;
    }
    // a dictation ends with the question it dictated
    speech.stop();
    sending.current = true;
    following.current = true;
    setShowLatest(false);
    setInput("");
    setPhoto(null);
    setDoc(null);
    if (on) setAbout(null);
    setBoxErr(null);
    setBusy(true);
    setLive("Reading the question");
    setTurns((all) => [
      ...all,
      { role: "user", text: question, lookups: [], ...(sentPhoto ? { photoUrl: sentPhoto.url } : {}), ...(sentDoc ? { file: { id: 0, name: sentDoc.name } } : {}) },
      { role: "assistant", text: "", lookups: [], steps: [], startedAt: Date.now() },
    ]);
    const controller = new AbortController();
    aborter.current = controller;
    started.current = false;
    try {
      // the line on screen rides in the address, like a page's, so the
      // assistant's answers start from it
      const res = await fetch(`/api/ai/chat?line=${line}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ conversationId: activeId, question, page: captureAiPage(pathname, line, window.location.search), ...(sentPhoto ? { photo: sentPhoto.data } : {}), ...(sentDoc ? { file: sentDoc } : {}) }),
      });
      if (!res.ok || !res.body) {
        // refused before it began: the question waits in the box for the next try
        if (on) setAbout((cur) => cur ?? on);
        setInput((draft) => draft || (on ? text.trim() : (question === AI_PHOTO_QUESTION && sentPhoto) || (question === AI_FILE_QUESTION && sentDoc) ? "" : question));
        if (sentPhoto) setPhoto((cur) => cur ?? sentPhoto);
        if (sentDoc) setDoc((cur) => cur ?? sentDoc);
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error ?? `The request failed (${res.status}).`);
      }
      await readAiStream(res.body, (event) => handle(event, question));
    } catch (e) {
      flush();
      if (controller.signal.aborted) {
        patchLast((t) => ({ ...t, stopped: true, ms: Date.now() - (t.startedAt ?? Date.now()), steps: (t.steps ?? []).map((s) => (s.state === "start" ? { ...s, state: "error" as const } : s)) }));
        // stopped before the chat's first event: the chat is on the server, not in the list yet
        if (!started.current) await refreshList();
      } else patchLast((t) => ({ ...t, error: e instanceof Error ? e.message : "The request failed." }));
    } finally {
      flush();
      aborter.current = null;
      setBusy(false);
      sending.current = false;
      setLive(null);
    }
  }

  const lastAsked = [...turns].reverse().find((t) => t.role === "user")?.text ?? "";
  // an "Ask AI" comes back as the person's own words, not what the screen showed
  const lastParts = splitExplain(lastAsked);
  const lastQuestion = lastParts ? lastParts.ask : lastAsked;
  /** The box as it stands, sent — with what an "Ask AI" was picked on. */
  const sendBox = () => void askQuestion(input, about);
  const tab = tabForPath(pathname, line);

  return (
    <div className="ai-chat relative flex h-full min-h-[380px]">
      {askDialog}
      {confirmDialog}

      {/* the open conversation */}
      <section className="relative bg-surface flex-1 min-w-0 flex flex-col overflow-hidden">
        <div ref={scroller} onScroll={() => {
          const el = scroller.current;
          if (!el) return;
          following.current = el.scrollHeight - el.clientHeight - el.scrollTop < 100;
          if (following.current) setShowLatest(false);
        }} className="flex-1 overflow-y-auto px-3 py-4 sm:px-5 md:px-8 md:py-6">
          {loadErr && <p className="text-sm font-semibold text-bad-fg mb-3">{loadErr}</p>}
          {turns.length === 0 ? (
            <Welcome tabId={tab?.id ?? null} tabLabel={tab?.label ?? null} onPick={(q) => (canAsk ? askQuestion(q) : setInput(q))} disabled={!canAsk || busy} compact={compact} />
          ) : (
            <div className={`${compact ? "max-w-3xl" : "max-w-4xl"} mx-auto space-y-6`}>
              {turns.map((t, i) =>
                t.role === "user" ? (
                  <div key={i} className="ai-turn flex flex-col items-end gap-1.5">
                    {(t.photoUrl || t.photo) && <SentPhoto url={t.photoUrl} file={t.photo} />}
                    {t.file && <SentFile name={t.file.name} id={t.file.id} />}
                    <Asked text={t.text} />
                  </div>
                ) : (
                  <Answer
                    key={i}
                    turn={t}
                    question={turns[i - 1]?.role === "user" ? turns[i - 1].text : ""}
                    live={busy && i === turns.length - 1 ? live : null}
                    streaming={busy && i === turns.length - 1}
                    isOwner={isOwner}
                    onFollowup={(q) => (canAsk && !busy ? askQuestion(q) : setInput(q))}
                    last={i === turns.length - 1}
                    onRetry={!busy && canAsk && turns[i - 1]?.role === "user" ? () => askQuestion(turns[i - 1].text) : null}
                  />
                ),
              )}
            </div>
          )}
        </div>

        {showLatest && (
          <div className="flex justify-center py-1">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
              following.current = true;
              setShowLatest(false);
              if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
            }}><ArrowDown size={14} aria-hidden />Latest answer</button>
          </div>
        )}
        <form
          className="px-3 pb-3 pt-1 sm:px-5 md:px-8"
          onSubmit={(e) => {
            e.preventDefault();
            sendBox();
          }}
        >
          <div className={`${compact ? "max-w-3xl" : "max-w-4xl"} mx-auto`}>
            {!canAsk && (
              <div className="mb-2 flex items-start gap-2 rounded-lg border bg-surface-2 px-3 py-2 text-xs">
                <AlertCircle size={14} className="text-warn-fg mt-0.5 shrink-0" aria-hidden />
                <span className="min-w-0">
                  {status.reason ?? "The AI allowance is used up."}
                  {isOwner && <> <a href="/admin/ai" className="font-semibold text-brand-ink underline underline-offset-2">Settings</a></>}
                </span>
              </div>
            )}
            <div className={`composer ${!canAsk ? "opacity-60" : ""} ${busy ? "composer-busy" : ""}`}>
              {about && (
                <BoxChip id="ai-about-chip" title="What you clicked goes with your question, as the screen shows it" said="Asking about: " what="what you clicked" busy={busy} onRemove={() => { setAbout(null); box.current?.focus(); }}>
                  <MousePointerClick size={12} aria-hidden className="inline align-[-2px]" /> {targetLabel(about.target)}
                </BoxChip>
              )}
              {photo && (
                <BoxChip id="ai-photo-chip" title="This photo goes with your question" said="Photo: " what="the photo" busy={busy} onRemove={() => { setPhoto(null); box.current?.focus(); }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local preview, not a served image */}
                  <img src={photo.url} alt="" className="inline h-5 w-5 rounded object-cover align-middle" /> {photo.name}
                </BoxChip>
              )}
              {doc && (
                <BoxChip id="ai-file-chip" title="This file goes with your question" said="File: " what="the file" busy={busy} onRemove={() => { setDoc(null); box.current?.focus(); }}>
                  <FileText size={12} aria-hidden className="inline align-[-2px]" /> {doc.name}
                </BoxChip>
              )}
              <textarea
                ref={box}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    sendBox();
                  } else if (e.key === "ArrowUp" && !input && lastQuestion && !busy) {
                    // the last question back in the box, to change and send again
                    e.preventDefault();
                    setInput(lastQuestion);
                  } else if (e.key === "Escape" && busy) {
                    e.preventDefault();
                    stop();
                  }
                }}
                rows={1}
                maxLength={about ? AI_ASK_MAX : AI_MAX_QUESTION}
                aria-describedby={[about && "ai-about-chip", photo && "ai-photo-chip", doc && "ai-file-chip"].filter(Boolean).join(" ") || undefined}
                dir="auto"
                aria-label="Ask the AI assistant"
                enterKeyHint="send"
                disabled={!canAsk}
                placeholder={!canAsk ? "" : about ? "Ask about it — or send to have it explained" : "Ask about the plant…"}
                // 16px: a phone zooms the page into a smaller box
                className="w-full min-w-0 resize-none text-base leading-relaxed"
              />
              <div className="flex items-center gap-1.5 px-2 pb-2">
                {speech.supported && (
                  <button
                    type="button"
                    className={`icon-btn ${speech.listening ? "icon-btn-on" : ""}`}
                    onClick={() => (speech.listening ? speech.stop() : (setBoxErr(null), speech.start(input)))}
                    disabled={!canAsk || busy}
                    aria-pressed={speech.listening}
                    aria-label="Dictate the question"
                    title={speech.listening ? "Listening — press to stop, then Send" : "Dictate the question in Arabic (or English, when the box already holds English words) — the words land in the box as you speak"}
                  >
                    {speech.listening ? <MicOff size={16} /> : <Mic size={16} />}
                  </button>
                )}
                <input
                  ref={photoInput}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    setBoxErr(null);
                    setPhotoBusy(true);
                    import("@/lib/photoShrink").then((m) => m.shrinkPhoto(f, m.PAPER_PHOTO_SIDE, m.PAPER_PHOTO_QUALITY))
                      .then((x) => setPhoto({ name: f.name, data: x.data, url: `data:${x.mediaType};base64,${x.data}` }), (err: unknown) => setBoxErr(err instanceof Error ? err.message : "The photo could not be opened."))
                      .finally(() => setPhotoBusy(false));
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => photoInput.current?.click()}
                  disabled={!canAsk || busy}
                  aria-label="Send a photo"
                  title="Send a photo with the question — a paper to record, a part, a screen"
                >
                  <Camera size={16} />
                </button>
                <input
                  ref={docInput}
                  type="file"
                  accept={AI_FILE_ACCEPT}
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    setBoxErr(null);
                    if (f.size > AI_FILE_MAX_BYTES) { setBoxErr(`The file is too large (at most ${AI_FILE_MAX_BYTES / 1_048_576} MB).`); return; }
                    setPhotoBusy(true);
                    fileBase64(f)
                      .then((data) => setDoc({ name: f.name, data }), (err: unknown) => setBoxErr(err instanceof Error ? err.message : "The file could not be opened."))
                      .finally(() => setPhotoBusy(false));
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => docInput.current?.click()}
                  disabled={!canAsk || busy}
                  aria-label="Send a file"
                  title="Send a file with the question — a PDF (drawings, a parts list), an Excel workbook or a CSV"
                >
                  <Paperclip size={16} />
                </button>
                <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
                  {boxErr && <span role="alert" className="text-xs font-semibold text-bad-fg" dir="auto">{boxErr}</span>}
                </div>
                {busy ? (
                  <button type="button" className="composer-stop shrink-0" onClick={stop} aria-label="Stop the answer" title="Stop the answer (Esc) — what is written stays">
                    <Square size={14} fill="currentColor" />
                  </button>
                ) : (
                  <button type="submit" className="composer-send shrink-0" disabled={!canAsk || photoBusy || (!input.trim() && !about && !photo && !doc)} aria-label="Send" title="Send (Enter)">
                    <Send size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}

/** What goes with the next question, over the box (what was clicked, a photo), with its remove button. */
function BoxChip({ id, title, said, what, busy, onRemove, children }: { id: string; title: string; said: string; what: string; busy: boolean; onRemove: () => void; children: React.ReactNode }) {
  return (
    <div className="flex px-2 pt-2">
      <span className={`${badgeClass("neutral")} max-w-full`} dir="auto" title={title}>
        <span id={id} className="truncate"><span className="sr-only">{said}</span>{children}</span>
        <button type="button" onClick={onRemove} disabled={busy} className="-me-1 p-0.5 rounded hover:bg-surface-3" aria-label={`Remove ${what}`} title="Remove">
          <X size={11} />
        </button>
      </span>
    </div>
  );
}

/** The photo a question went with: the one just sent as the box showed it; a kept one by its file #. */
function SentPhoto({ url, file }: { url?: string; file?: number }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element -- the photo as it was sent, from this page
    return <img src={url} alt="The photo sent with the question" className="max-h-48 max-w-[60%] rounded-lg border object-contain" />;
  }
  return <span className={badgeClass("neutral")}><Camera size={12} aria-hidden /> Photo (file #{file})</span>;
}

/** The file a question went with, by its name (and its file # once kept). */
function SentFile({ name, id }: { name: string; id: number }) {
  return <span className={badgeClass("neutral")} dir="auto"><FileText size={12} aria-hidden /> {name}{id ? ` (file #${id})` : ""}</span>;
}

/** A question as the person asked it. An "Ask AI" shows their own words (or
 *  "Explain this"), with what they clicked folded under a chip above. */
function Asked({ text }: { text: string }) {
  const parts = splitExplain(text);
  if (!parts) return <div dir="auto" className="ai-bubble">{text}</div>;
  return (
    <>
      <details className="ai-about">
        <summary className={badgeClass("neutral")} dir="auto" title="What was clicked — open to see what went with the question">
          <MousePointerClick size={12} aria-hidden className="shrink-0" /> <span className="truncate">{parts.subject}</span>
        </summary>
        <div dir="auto" className="ai-about-body">{parts.details}</div>
      </details>
      <div dir="auto" className="ai-bubble">{parts.ask || "Explain this"}</div>
    </>
  );
}

/** An empty chat: questions worth asking about the page on screen (or the
 *  plant at large, on a page with none of its own) — one click sends one. */
function Welcome({ tabId, tabLabel, onPick, disabled, compact }: { tabId: string | null; tabLabel: string | null; onPick: (q: string) => void; disabled: boolean; compact: boolean }) {
  const suggestions = suggestionsFor(tabId);
  const own = !!tabLabel && hasPageSuggestions(tabId);
  return (
    <div className={`ai-welcome mx-auto ${compact ? "max-w-2xl pt-1" : "ai-welcome-full"}`}>
      <div className="ai-hero">
        <span className="ai-hero-logo" aria-hidden><Bot size={24} /></span>
        <h2 className="ai-hero-title">Ask about the plant</h2>
      </div>
      <p className="ai-welcome-label"><Sparkles size={12} aria-hidden /> {own ? `Ask about ${tabLabel}` : "Try asking"}</p>
      <div className={`ai-suggests ${compact ? "" : "ai-suggests-2"}`}>
        {suggestions.map((q, i) => {
          const Icon = SUGGESTION_ICONS[i % SUGGESTION_ICONS.length];
          return (
            <button
              key={q}
              type="button"
              disabled={disabled}
              onClick={() => onPick(q)}
              dir="auto"
              // a phone and the docked window show the first four
              className={`ai-suggest ${i >= 4 ? (compact ? "hidden" : "hidden sm:flex") : "flex"}`}
            >
              <Icon size={14} className="ai-suggest-icon" aria-hidden />
              <span className="leading-snug">{q}</span>
              <CornerDownRight size={13} className="ai-suggest-go" aria-hidden />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The look-ups the assistant made — a timeline while it works, folded to one
 *  line once the answer is in (open it to read each step, its time and its
 *  rows). A reopened chat has the steps' names alone. */
function Steps({ steps, lookups, streaming }: { steps: AiStep[] | undefined; lookups: string[]; streaming: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const items: AiStep[] = steps && steps.length > 0 ? steps : lookups.map((text, i) => ({ id: `saved-${i}`, kind: "read", text, state: "done" }));
  if (items.length === 0) return null;
  const shown = open ?? streaming;
  const head = `${items.length} look-up${items.length === 1 ? "" : "s"}`;
  return (
    <div className="ai-steps">
      <button type="button" className="ai-steps-head" onClick={() => setOpen(!shown)} aria-expanded={shown}>
        <ChevronRight size={13} className={`transition-transform ${shown ? "rotate-90" : ""}`} aria-hidden />
        <Search size={12} className="opacity-70" aria-hidden />
        <span>{streaming && steps?.some((s) => s.state === "start") ? "Working…" : head}</span>
      </button>
      {shown && (
        <ol className="ai-steps-list">
          {items.map((s) => (
            <li key={s.id} className={`ai-step ai-step-${s.state}`}>
              {s.state === "start" ? <Loader2 size={12} className="animate-spin shrink-0 text-brand-ink" aria-label="Running" /> : s.state === "error" ? <X size={12} className="shrink-0 text-bad-fg" aria-label="Failed" /> : <Check size={12} className="shrink-0 text-ok-fg" aria-label="Done" />}
              <span className="ai-step-text" dir="auto" title={s.text}>{s.text}</span>
              {(s.ms !== undefined || s.rows !== undefined) && (
                <span className="ai-step-meta">{[s.rows !== undefined && `${s.rows} row${s.rows === 1 ? "" : "s"}`, s.ms !== undefined && durationText(s.ms)].filter(Boolean).join(" · ")}</span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** What the assistant does right now, with the seconds since the question went. */
function Live({ text, since }: { text: string; since: number | undefined }) {
  const [elapsed, setElapsed] = useState<number | null>(null);
  useEffect(() => {
    if (since === undefined) return;
    const tick = () => setElapsed(Math.max(0, Math.round((Date.now() - since) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [since]);
  return (
    <div className="ai-live" dir="auto" role="status">
      <span className="ai-dots" aria-hidden><span /><span /><span /></span>
      <span className="ai-live-text">{text}…</span>
      {elapsed !== null && <span className="ai-live-time">{elapsed}s</span>}
    </div>
  );
}

function Answer({
  turn,
  question,
  live,
  streaming,
  isOwner,
  onFollowup,
  last,
  onRetry,
}: {
  turn: Turn;
  /** The question it answers — the printout's title. */
  question: string;
  live: string | null;
  streaming: boolean;
  isOwner: boolean;
  onFollowup: (q: string) => void;
  /** The chat's latest answer — the only one whose questions are still open. */
  last: boolean;
  /** Ask the question again — after a failure, or a stop. */
  onRetry: (() => void) | null;
}) {
  const [copied, setCopied] = useState(false);
  // read off the text when it changes, not on every streamed token of the chat
  const followups = useMemo(() => (streaming ? [] : followupsOf(turn.text)), [turn.text, streaming]);
  const printable = useMemo(() => withoutFollowups(turn.text), [turn.text]);
  // what the assistant asks before it goes on: opened as a pop-up the moment
  // the answer that asks it is written — not when an old chat is reopened
  const questions = useMemo(() => (streaming || !last ? [] : questionsOf(turn.text)), [turn.text, streaming, last]);
  const [asking, setAsking] = useState(false);
  const [wasStreaming, setWasStreaming] = useState(streaming);
  if (wasStreaming !== streaming) {
    setWasStreaming(streaming);
    if (questions.length > 0) setAsking(true);
  }
  const title = question.length > 90 ? `${question.slice(0, 89)}…` : question || "AI assistant";
  return (
    <div className="ai-turn flex gap-3">
      <div className="hidden sm:grid w-7 h-7 rounded-lg bg-brand-light text-brand-ink place-items-center shrink-0 mt-0.5">
        <Bot size={15} />
      </div>
      <div className="flex-1 min-w-0">
        <Steps steps={turn.steps} lookups={turn.lookups} streaming={streaming} />
        {turn.text && <AiMarkdown text={turn.text} streaming={streaming} className="ai-answer ai-answer-card" />}
        {turn.actions?.map((a) => <AiActionCard key={`${a.id}:${a.status}`} card={a} />)}
        {live && <Live text={live} since={turn.startedAt} />}
        {turn.stopped && !streaming && (
          <p className="text-sm text-muted mt-2 flex items-start gap-1.5"><Square size={13} className="mt-1 shrink-0" aria-hidden /> Stopped — what was written stays in this chat.</p>
        )}
        {turn.error && (
          <p className="text-sm font-semibold text-bad-fg mt-2 flex items-start gap-1.5"><AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden /> {turn.error}</p>
        )}
        {questions.length > 0 && (
          <div className="ai-followups no-print">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setAsking(true)}>
              <MessageCircleQuestion size={14} aria-hidden /> {questions.length === 1 ? "Answer the question" : `Answer ${questions.length} questions`}
            </button>
          </div>
        )}
        {asking && questions.length > 0 && (
          <AiQuestionsDialog questions={questions} onClose={() => setAsking(false)} onSend={(text) => { setAsking(false); onFollowup(text); }} />
        )}
        {!streaming && followups.length > 0 && (
          <div className="ai-followups no-print" role="group" aria-label="Next questions">
            {followups.map((q) => (
              <button key={q} type="button" className="ai-chip" onClick={() => onFollowup(q)} dir="auto">
                <CornerDownRight size={13} aria-hidden /> {q}
              </button>
            ))}
          </div>
        )}
        {!streaming && (turn.text || turn.error || turn.stopped) && (
          <div className="ai-answer-bar">
            {(turn.model || turn.ms !== undefined || (isOwner && turn.cost !== undefined)) && (
              <span className="ai-answer-meta">
                {turn.model && <Badge title={aiModel(turn.model).label} icon={<Sparkles size={10} />}>{modelShort(turn.model)}</Badge>}
                {turn.ms !== undefined && <span title="How long the answer took"><Clock size={11} className="inline -mt-0.5 me-1" aria-hidden />{durationText(turn.ms)}</span>}
                {isOwner && turn.cost !== undefined && turn.cost > 0 && <span title="What this answer cost">{usdText(turn.cost)}</span>}
              </span>
            )}
            {turn.text && (
              <button
                type="button"
                className="btn btn-ghost btn-sm text-xs"
                onClick={() => {
                  navigator.clipboard?.writeText(printable).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
              </button>
            )}
            {turn.text && <AiPrintButton title={title} text={printable} asked={question} className="text-xs" />}
            {onRetry && (turn.error || turn.stopped) && (
              <button type="button" className="btn btn-ghost btn-sm text-xs" onClick={onRetry} title="Ask the same question again">
                <RotateCcw size={13} /> Try again
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
