"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Assistant, Button, plainAnswer, ReadAloud, useMedia, useToast } from "hadi-ui";
import { FILE_TYPES } from "@/lib/domain/assistant/records";
import { seesSaid } from "@/lib/domain/assistant/picked";
import { readyFor } from "@/lib/domain/assistant/ready";
import { lookOf } from "@/lib/domain/panel";
import { macrosChanged } from "@/components/pages/macros/useMacros";
import { fresh, isBusy, mendCard, pressCard, readSince, send, stopIt, takeUp, useHeld } from "./conversation";
import { takeDropped } from "./files";
import { pickedRows, usePickedCount } from "./pickedRows";
import { MORE, READ, turnsOf } from "./turns";
import { ShutLine, shutOf, useOwnAnswers } from "./OwnAnswers";
import Opening from "./Opening";
import Speak from "./Speak";
import { useTalks } from "./useTalks";

// The assistant beside the page (ADR 0142, #1330), drawn by Hadi: it asks and shows, and works out nothing. The page on
// screen and the rows ticked on it go with each question, until the person takes them away.

export default function AssistantPanel({ page, onClose }: { /** The page on screen, by its name in the menu. */ page: string; onClose: () => void }) {
  const query = useSearchParams().toString(), path = usePathname(), address = path + (query && `?${query}`), router = useRouter();
  // up to this width the panel lies over the page
  const held = useHeld(), busy = isBusy(held), last = held.asks.at(-1), ticked = usePickedCount(), toast = useToast(), covers = useMedia("(max-width: 1279px)");
  const talks = useTalks(), [full, setFull] = useState(false), [unseen, setUnseen] = useState<string | null>(null); // the page he took away
  const sees = unseen !== path, picked = sees ? ticked : 0, { month } = held;

  useEffect(() => { void takeUp(); }, []);
  const empty = !held.asks.length;
  useEffect(() => { if (empty) void readSince(); }, [empty, path]);
  // the list goes to its foot with each new turn; the words it opens on are read from their head
  useEffect(() => { if (empty && held.since) document.querySelector(".hd-assistant-list")?.scrollTo({ top: 0 }); }, [empty, held.since]);

  const live = useRef({ covers, onClose });
  useEffect(() => { live.current = { covers, onClose }; });
  useEffect(() => {
    // a link in an answer opens its page, or its thing beside the page: where the panel covers them it makes room
    const room = (a: EventTarget | null) => { if (a instanceof Element && a.closest(".hd-assistant")) window.setTimeout(() => { setFull(false); if (live.current.covers) live.current.onClose(); }); };
    const onLink = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || a.target === "_blank" || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
      room(a);
    };
    const onLooked = (e: Event) => room(e.target); // a thing beside the page is opened by the frame (useLookPress)
    document.addEventListener("looked", onLooked);
    const off = takeDropped();
    document.addEventListener("click", onLink);
    return () => { off(); document.removeEventListener("looked", onLooked); document.removeEventListener("click", onLink); };
  }, []);

  const own = useOwnAnswers(held.talk, held.asks), closed = !!month?.blocked || held.away !== null;
  const ask = useCallback((question: string, more = false, files: readonly File[] = []) => void send({ question: question || READ, more, files, place: sees ? address : "", picked: picked ? pickedRows() : [], pickedOf: picked }), [sees, address, picked]);
  const stop = () => void stopIt().then((why) => { if (why) toast(why); });
  const turns = useMemo(() => turnsOf(own.asks, (c, save) => void pressCard(c, save).then((why) => { if (why) toast(why); else if (save) { router.refresh(); macrosChanged(); } }), mendCard, false, closed ? undefined : (words) => ask(words)), [own.asks, toast, router, closed, ask]), done = last?.state === "done" && !!last.answer;

  const shut = month?.blocked ?? (held.away !== null ? <>It is still answering in another conversation, which is in Chats. <Button onClick={stop}>Stop that answer</Button></> : undefined);
  // a service that refuses ends a question, not the month: the app's own answers stand ready then too
  const why = busy ? null : shutOf(month, last), opens = empty && !own.any && !held.opening, line = why && <ShutLine why={why} onAsk={opens ? undefined : own.ask} busy={own.busy} />;

  return (
    <Assistant
      pictures
      turns={opens ? [{ id: "opening", from: "assistant", state: "done", body: <Opening since={held.since} onAsk={why ? own.ask : undefined} busy={own.busy} /> }] : turns} busy={busy || held.opening} accept={FILE_TYPES} onSend={(text, files) => ask(text, false, files)} onStop={stop} onClose={onClose} onNew={() => { own.clear(); fresh(); void readSince(); }}
      title={held.title || undefined}
      about={sees ? { label: seesSaid(page, picked, lookOf(`?${query}`)?.thing.kind), onRemove: () => setUnseen(path) } : undefined}
      suggestions={!opens || why ? [] : [...readyFor(sees ? address : "/today", picked)]}
      next={done ? last.answer!.next ?? [] : []}
      blocked={month?.blocked ? line ?? shut : shut}
      note={(!shut && line) || (month?.near ? "Most of this month's limit is used. Setup shows how much." : undefined)}
      {...talks}
      full={full} onFull={setFull}
      onRetry={closed ? undefined : (t) => { if (own.again(t.id)) return; const a = held.asks.find((x) => `a${x.id}` === t.id); if (a) void send({ question: a.question, more: a.more, again: a.id }); }}
      extra={(t) => <>
        <ReadAloud text={plainAnswer(t.answer ?? t.text ?? "")} />
        {done && t.id === `a${last.id}` && !last.more && !last.answer!.own && !last.answer!.choices && !last.cards.length && !busy && !closed && <Button onClick={() => ask(MORE, true)}><span lang="ar">{MORE}</span></Button>}
      </>}
      tools={(box) => <Speak {...box} />}
    />
  );
}
