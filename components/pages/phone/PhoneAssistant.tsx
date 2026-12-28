"use client";

import { useEffect, useMemo, useRef } from "react";
import { Camera } from "lucide-react";
import { Assistant, Button, IconButton, ReadAloud, plainAnswer, useToast } from "hadi-ui";
import { fresh, isBusy, mendCard, openTalk, pressCard, readSince, send, stopIt, takeUp, useHeld } from "@/components/pages/assistant/conversation";
import { putFiles, takeDropped } from "@/components/pages/assistant/files";
import { ShutLine, shutOf, useOwnAnswers } from "@/components/pages/assistant/OwnAnswers";
import Opening from "@/components/pages/assistant/Opening";
import Speak from "@/components/pages/assistant/Speak";
import { MORE, READ, turnsOf } from "@/components/pages/assistant/turns";
import { useTalks } from "@/components/pages/assistant/useTalks";
import { FILE_TYPES, FILES_MOST } from "@/lib/domain/assistant/records";
import { readyFor } from "@/lib/domain/assistant/ready";
import { openedBy, type Opened } from "@/lib/domain/notices";
import { PHONE_PATH } from "@/lib/domain/phone";
import { takeShared, wasLost } from "./shared";
import { draftKept, keepDraft, keepTalk, talkKept } from "./draft";

// The assistant as a phone's whole application (#1375): the same conversation as beside the pages, with the camera, the
// voice and the words kept, and with no way to a page.

export default function PhoneAssistant({ online }: { online: boolean }) {
  const held = useHeld(), busy = isBusy(held), last = held.asks.at(-1), toast = useToast(), talks = useTalks(), { month } = held, empty = !held.asks.length;
  const own = useOwnAnswers(held.talk, held.asks);
  const back = useRef(false), askOwn = useRef(own.ask);
  useEffect(() => { askOwn.current = own.ask; });
  useEffect(() => {
    // a notice pressed while the app was closed names it in the address; while it was open the worker says it
    const go = async (to: Opened) => { if ("talk" in to) { if (await openTalk(to.talk)) fresh(); } else askOwn.current(to.ready, to.day); };
    const named = openedBy(window.location.href), said = (e: MessageEvent) => { const to = typeof e.data?.open === "string" ? openedBy(e.data.open) : null; if (to) void go(to); };
    if (named) window.history.replaceState(window.history.state, "", PHONE_PATH);
    void takeUp().then(async () => { const id = talkKept(); if (named && "talk" in named) await go(named); else { if (id !== null && !named) await openTalkQuietly(id); if (named) await go(named); } back.current = true; });
    navigator.serviceWorker?.addEventListener("message", said);
    const drop = takeDropped();
    return () => { navigator.serviceWorker?.removeEventListener("message", said); drop(); };
  }, []);
  useEffect(() => { if (back.current || held.talk !== null) keepTalk(held.talk); }, [held.talk, busy]);
  useEffect(() => {
    if (!empty) return;
    // an installed app stays open for days: its figures are read again when the person comes back to it
    const seen = () => { if (document.visibilityState === "visible") void readSince(); };
    seen(); document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [empty]);
  useEffect(() => { if (empty && held.since) document.querySelector(".hd-assistant-list")?.scrollTo({ top: 0 }); }, [empty, held.since]);

  const closed = !!month?.blocked || held.away !== null;
  const ask = (question: string, more = false, files: readonly File[] = []) => {
    const words = question || READ;
    void send({ question: words, more, files, place: PHONE_PATH, picked: [], pickedOf: 0 });
  };
  const stop = () => void stopIt().then((why) => { if (why) toast(why); });
  const turns = useMemo(() => turnsOf(own.asks, (c, save) => void pressCard(c, save).then((why) => { if (why) toast(why); }), mendCard, true, closed ? undefined : (words) => void send({ question: words, place: PHONE_PATH, picked: [], pickedOf: 0 })), [own.asks, toast, closed]);
  const done = last?.state === "done" && !!last.answer;
  const shut = month?.blocked ?? (held.away !== null ? <>It is still answering in another conversation, which is in Chats. <Button onClick={stop}>Stop that answer</Button></> : undefined);
  // a service that refuses ends a question, not the month: the app's own answers stand ready then too
  const why = busy ? null : shutOf(month, last), opens = empty && !own.any && !held.opening, line = why && <ShutLine bare why={why} onAsk={opens ? undefined : own.ask} busy={own.busy} />;

  return (
    <Assistant
      pictures
      turns={opens ? [{ id: "opening", from: "assistant", state: "done", body: <Opening since={held.since} bare onAsk={why ? own.ask : undefined} busy={own.busy} /> }] : turns} busy={busy || held.opening} accept={FILE_TYPES}
      onSend={(text, files) => ask(text, false, files)} onStop={stop} onClose={() => undefined} onNew={() => { own.clear(); fresh(); void readSince(); }}
      title={held.title || undefined}
      suggestions={!opens || why ? [] : [...readyFor(PHONE_PATH)]}
      next={done ? last.answer!.next ?? [] : []}
      blocked={month?.blocked ? line ?? shut : shut}
      note={(!shut && line) || (month?.near ? "Most of this month's limit is used." : undefined)}
      {...talks}
      onRetry={closed ? undefined : (t) => { if (own.again(t.id)) return; const a = held.asks.find((x) => `a${x.id}` === t.id); if (a) void send({ question: a.question, more: a.more, again: a.id }); }}
      extra={(t) => <>
        <ReadAloud text={plainAnswer(t.answer ?? t.text ?? "")} />
        {done && t.id === `a${last.id}` && !last.more && !last.answer!.own && !last.answer!.choices && !last.cards.length && !busy && !closed && <Button onClick={() => ask(MORE, true)}><span lang="ar">{MORE}</span></Button>}
      </>}
      tools={(box) => <><Draft {...box} online={online} /><Shared add={box.add} /><CameraButton /><Speak {...box} /></>}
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

/** What was shared to the app from another one, into the box as if picked with its button; the person sends it. */
function Shared({ add }: { add: (words: string) => void }) {
  const here = useRef<HTMLSpanElement>(null), began = useRef(false), toast = useToast();
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    if (wasLost()) toast("What you shared did not arrive. Share it once more.");
    void takeShared().then(({ files, words }) => {
      if (words) add(words);
      if (files.length > FILES_MOST) toast(`${FILES_MOST} go in one message: the first ${FILES_MOST} are here. Share the rest after it.`);
      if (here.current) putFiles(here.current, files.slice(0, FILES_MOST));
    });
  }, [add, toast]);
  return <span ref={here} hidden />;
}

/** The camera in one press: each photo stands in the box with the others until they are sent together. */
function CameraButton() {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <IconButton label="Photograph a paper" icon={<Camera aria-hidden />} onClick={() => input.current?.click()} />
    <input ref={input} type="file" accept="image/*" capture="environment" hidden aria-label="Photograph a paper" onChange={(e) => { putFiles(e.currentTarget, e.currentTarget.files); e.currentTarget.value = ""; }} />
  </>;
}
