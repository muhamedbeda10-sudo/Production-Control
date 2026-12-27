"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Assistant, Button, IconButton, ReadAloud, plainAnswer, useToast } from "hadi-ui";
import { fresh, isBusy, mendCard, openTalk, pressCard, readSince, send, stopIt, takeUp, useHeld } from "@/components/pages/assistant/conversation";
import { putFiles, takeDropped } from "@/components/pages/assistant/files";
import Speak from "@/components/pages/assistant/Speak";
import { MORE, READ, SINCE, sinceTurn, turnsOf } from "@/components/pages/assistant/turns";
import { useTalks } from "@/components/pages/assistant/useTalks";
import type { AssistantAnswer } from "@/lib/domain/assistant/answer";
import { FILE_TYPES } from "@/lib/domain/assistant/records";
import { readyFor } from "@/lib/domain/assistant/ready";
import { PHONE_PATH, PHONE_READY, type PhoneReady } from "@/lib/domain/phone";
import type { AskShown } from "@/lib/server/assistant/talks";
import { draftKept, keepDraft, keepTalk, talkKept } from "./draft";

// The assistant as a phone's whole application (#1375): the same conversation as beside the pages, with the camera, the
// voice and the words kept, and with no way to a page.

export default function PhoneAssistant({ online }: { online: boolean }) {
  const held = useHeld(), busy = isBusy(held), last = held.asks.at(-1), toast = useToast(), talks = useTalks(), { month } = held, empty = !held.asks.length;
  const own = useOwnAnswers(held.talk);
  const back = useRef(false);
  useEffect(() => {
    void takeUp().then(async () => { const id = talkKept(); if (id !== null) await openTalkQuietly(id); back.current = true; });
    return takeDropped();
  }, []);
  useEffect(() => { if (back.current || held.talk !== null) keepTalk(held.talk); }, [held.talk, busy]);
  useEffect(() => { if (empty) void readSince(); }, [empty]);
  useEffect(() => { if (empty && held.since) document.querySelector(".hd-assistant-list")?.scrollTo({ top: 0 }); }, [empty, held.since]);

  const closed = !!month?.blocked || held.away !== null;
  const ask = (question: string, more = false, files: readonly File[] = []) => {
    const words = question || READ;
    void send({ question: words, more, files, place: PHONE_PATH, picked: [], pickedOf: 0 });
  };
  const stop = () => void stopIt().then((why) => { if (why) toast(why); });
  const turns = useMemo(() => turnsOf([...held.asks, ...own.asks], (c, save) => void pressCard(c, save).then((why) => { if (why) toast(why); }), mendCard, true, closed ? undefined : (words) => void send({ question: words, place: PHONE_PATH, picked: [], pickedOf: 0 })), [held.asks, own.asks, toast, closed]);
  const done = last?.state === "done" && !!last.answer;
  // the service away for a moment ends a question, not the month: the app's own answers stand ready then too
  const shut = month?.blocked ?? (held.away !== null ? <>It is still answering in another conversation, which is in Chats. <Button onClick={stop}>Stop that answer</Button></> : undefined);
  const ready = (month?.blocked || last?.why === "away") && !busy ? <OwnReady onAsk={own.ask} busy={own.busy} /> : null;

  return (
    <Assistant
      turns={empty && !own.asks.length && held.since && !held.opening ? [sinceTurn(held.since, true)] : turns} busy={busy || held.opening} accept={FILE_TYPES}
      onSend={(text, files) => ask(text, false, files)} onStop={stop} onClose={() => undefined} onNew={() => { own.clear(); fresh(); }}
      title={held.title || undefined}
      suggestions={held.asks.length || held.opening ? [] : [...readyFor(PHONE_PATH)]}
      next={done ? last.answer!.next ?? [] : []}
      blocked={shut && <div className="new-phone-shut"><span>{shut}</span>{ready}</div>}
      note={ready && !shut ? ready : month?.trouble || (month?.near ? "Most of this month's limit is used." : undefined)}
      {...talks}
      onRetry={closed ? undefined : (t) => { if (t.id === SINCE) return void readSince(); const a = held.asks.find((x) => `a${x.id}` === t.id); if (a) void send({ question: a.question, more: a.more, again: a.id }); }}
      extra={(t) => <>
        <ReadAloud text={plainAnswer(t.answer ?? t.text ?? "")} />
        {done && t.id === `a${last.id}` && !last.more && !last.answer!.choices && !last.cards.length && !busy && !closed && <Button onClick={() => ask(MORE, true)}><span lang="ar">{MORE}</span></Button>}
      </>}
      tools={(box) => <><Draft {...box} online={online} /><CameraButton /><Speak {...box} /></>}
    />
  );
}

/** The conversation left open: gone from the server since, it opens on nothing, and nothing is said of it. */
async function openTalkQuietly(id: number): Promise<void> { if (await openTalk(id)) fresh(); }

/** Keeps what stands in the box, and puts it back when the app opens again. */
function Draft({ add, text }: { add: (words: string) => void; text: string; online: boolean }) {
  const put = useRef(false);
  useEffect(() => {
    if (put.current) return keepDraft(text);
    put.current = true;
    const was = draftKept();
    if (was && !text) add(was);
  }, [text, add]);
  return null;
}

/** The camera in one press: each photo stands in the box with the others until they are sent together. */
function CameraButton() {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <IconButton label="Photograph a paper" icon={<Camera aria-hidden />} onClick={() => input.current?.click()} />
    <input ref={input} type="file" accept="image/*" capture="environment" hidden aria-label="Photograph a paper" onChange={(e) => { putFiles(e.currentTarget, e.currentTarget.files); e.currentTarget.value = ""; }} />
  </>;
}

function OwnReady({ onAsk, busy }: { onAsk: (id: PhoneReady) => void; busy: boolean }) {
  return <span className="new-phone-ready"><b lang="ar" dir="rtl">دول التطبيق يجاوبهم من غير المساعد:</b>{PHONE_READY.map((r) => <Button key={r.id} busy={busy} onClick={() => onAsk(r.id)}><span lang="ar">{r.ask}</span></Button>)}</span>;
}

/** The questions the app answers by itself; they stand under the conversation and are kept nowhere. */
function useOwnAnswers(talk: number | null) {
  const [asks, setAsks] = useState<AskShown[]>([]), [busy, setBusy] = useState(false), [of, setOf] = useState(talk), n = useRef(1_000_000_000);
  if (of !== talk) { setOf(talk); setAsks([]); }
  const ask = async (id: PhoneReady) => {
    const one: AskShown = { id: ++n.current, question: PHONE_READY.find((r) => r.id === id)!.ask, files: [], more: false, state: "working", doing: "", why: null, error: "", answer: null, cards: [], at: new Date().toISOString() };
    setBusy(true); setAsks((x) => [...x, one]);
    const r = await fetch(`/api/assistant?ready=${id}`, { cache: "no-store" }).then((x) => (x.ok ? x.json() as Promise<AssistantAnswer> : null)).catch(() => null);
    setAsks((x) => x.map((a) => (a.id === one.id ? { ...a, state: r ? "done" : "failed", answer: r, error: r ? "" : "It did not come. Check your connection and press it again." } : a)));
    setBusy(false);
  };
  return { asks, busy, ask: (id: PhoneReady) => void ask(id), clear: () => setAsks([]) };
}
