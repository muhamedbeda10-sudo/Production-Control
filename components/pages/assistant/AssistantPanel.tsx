"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Assistant, Button, useMedia, useToast, type Talk } from "hadi-ui";
import { FILE_TYPES } from "@/lib/domain/assistant/records";
import { seesSaid } from "@/lib/domain/assistant/picked";
import { readyFor } from "@/lib/domain/assistant/ready";
import { lookOf } from "@/lib/domain/panel";
import type { TalkShown } from "@/lib/server/assistant/talks";
import { changeTalk, fresh, isBusy, mendCard, openTalk, pressCard, readMonth, readSince, readTalks, send, stopIt, takeUp, useHeld } from "./conversation";
import { takeDropped } from "./files";
import { pickedRows, usePickedCount } from "./pickedRows";
import { SINCE, sinceTurn, turnsOf } from "./turns";

// The assistant beside the page (ADR 0142, #1330), drawn by Hadi: it asks and shows, and works out nothing. The page on
// screen and the rows ticked on it go with each question, until the person takes them away.

/** A photo sent without a word. */
const MORE = "تفاصيل أكتر", READ = "اقرا الورقة دي وجهّزها للتسجيل";
const rowOf = (t: TalkShown): Talk => ({ id: String(t.id), title: t.title, when: t.at, pinned: t.pinned, writing: t.busy });

export default function AssistantPanel({ page, onClose }: { /** The page on screen, by its name in the menu. */ page: string; onClose: () => void }) {
  const query = useSearchParams().toString(), path = usePathname(), address = path + (query && `?${query}`), router = useRouter();
  // up to this width the panel lies over the page
  const held = useHeld(), busy = isBusy(held), last = held.asks.at(-1), ticked = usePickedCount(), toast = useToast(), covers = useMedia("(max-width: 1279px)");
  const [talks, setTalks] = useState<Talk[]>([]), [full, setFull] = useState(false), [unseen, setUnseen] = useState<string | null>(null); // the page he took away
  const sees = unseen !== path, picked = sees ? ticked : 0, { month } = held;

  const words = useRef(""), listed = useRef(0), wait = useRef(0);
  const list = async () => {
    const mine = ++listed.current, r = await readTalks(words.current);
    if (r.ok && mine === listed.current) setTalks(r.data.map(rowOf));
  };
  const find = (w: string) => { words.current = w; window.clearTimeout(wait.current); wait.current = window.setTimeout(() => void list(), 250); };
  useEffect(() => { void takeUp(); return () => window.clearTimeout(wait.current); }, []);
  const empty = !held.asks.length;
  useEffect(() => { if (empty) void readSince(); }, [empty, path]);
  // the list goes to its foot with each new turn; the words it opens on are read from their head
  useEffect(() => { if (empty && held.since) document.querySelector(".hd-assistant-list")?.scrollTo({ top: 0 }); }, [empty, held.since]);
  useEffect(() => { void readMonth(); }, [busy]);
  useEffect(() => { void list(); }, [busy, held.talk, held.away, held.title]);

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
    // the box to find a conversation is made anew each time the list opens: with nothing in it, all of them stand there
    const onFind = (e: FocusEvent) => {
      if (words.current && e.target instanceof HTMLInputElement && !e.target.value && e.target.closest(".hd-talks-find")) { words.current = ""; void list(); }
    };
    document.addEventListener("click", onLink);
    document.addEventListener("focusin", onFind);
    return () => { off(); document.removeEventListener("looked", onLooked); document.removeEventListener("click", onLink); document.removeEventListener("focusin", onFind); };
  }, []);

  const told = (why: string | null) => { if (why) toast(why); void list(); };
  const ask = (question: string, more = false, files: readonly File[] = []) => void send({ question: question || READ, more, files, place: sees ? address : "", picked: picked ? pickedRows() : [], pickedOf: picked });
  const change = (c: Parameters<typeof changeTalk>[0]) => void changeTalk(c).then(told);
  const stop = () => void stopIt().then((why) => { if (why) toast(why); });
  const turns = useMemo(() => turnsOf(held.asks, (c, save) => void pressCard(c, save).then((why) => { if (why) toast(why); else if (save) router.refresh(); }), mendCard), [held.asks, toast, router]), done = last?.state === "done" && !!last.answer, closed = !!month?.blocked || held.away !== null;

  return (
    <Assistant
      turns={empty && held.since && !held.opening ? [sinceTurn(held.since)] : turns} busy={busy || held.opening} accept={FILE_TYPES} onSend={(text, files) => ask(text, false, files)} onStop={stop} onClose={onClose} onNew={fresh}
      title={held.title || undefined}
      about={sees ? { label: seesSaid(page, picked, lookOf(`?${query}`)?.thing.kind), onRemove: () => setUnseen(path) } : undefined}
      suggestions={held.asks.length || held.opening ? [] : [...readyFor(sees ? address : "/today", picked)]}
      next={done ? last.answer!.next ?? [] : []}
      blocked={month?.blocked ?? (held.away !== null ? <>It is still answering in another conversation, which is in Chats. <Button onClick={stop}>Stop that answer</Button></> : undefined)}
      note={month?.trouble || (month?.near ? "Most of this month's limit is used. Setup shows how much." : undefined)}
      talks={talks} talk={held.talk === null ? undefined : String(held.talk)} onFindTalks={find}
      onTalk={(id) => void openTalk(Number(id)).then(told)}
      onPinTalk={(t, pinned) => change({ id: Number(t.id), pinned })} onNameTalk={(t, title) => change({ id: Number(t.id), title })} onRemoveTalk={(t) => change({ id: Number(t.id), remove: true })}
      full={full} onFull={setFull}
      onRetry={closed ? undefined : (t) => { if (t.id === SINCE) return void readSince(); const a = held.asks.find((x) => `a${x.id}` === t.id); if (a) void send({ question: a.question, more: a.more, again: a.id }); }}
      extra={(t) => done && t.id === `a${last.id}` && !last.more && !busy && !closed && <Button className="new-ask-more" onClick={() => ask(MORE, true)}><span lang="ar">{MORE}</span></Button>}
    />
  );
}
