"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Assistant, Button, useMedia, useToast, type Talk } from "hadi-ui";
import { seesSaid } from "@/lib/domain/assistant/picked";
import { readyFor } from "@/lib/domain/assistant/ready";
import type { TalkShown } from "@/lib/server/assistant/talks";
import { changeTalk, fresh, isBusy, openTalk, readState, readTalks, send, stopIt, useHeld } from "./conversation";
import { pickedRows, usePickedCount } from "./pickedRows";
import { turnsOf } from "./turns";

// The assistant beside the page (ADR 0142, #1330), drawn by Hadi: it asks and shows, and works out nothing. The page on
// screen and the rows ticked on it go with each question, until the person takes them away.

const MORE = "تفاصيل أكتر";
const rowOf = (t: TalkShown): Talk => ({ id: String(t.id), title: t.title, when: t.at, pinned: t.pinned, writing: t.busy });

export default function AssistantPanel({ page, onClose }: { /** The page on screen, by its name in the menu. */ page: string; onClose: () => void }) {
  const query = useSearchParams().toString(), address = usePathname() + (query && `?${query}`);
  const held = useHeld(), busy = isBusy(held), last = held.asks.at(-1), ticked = usePickedCount(), toast = useToast(), covers = useMedia("(max-width: 967px)");
  const [talks, setTalks] = useState<Talk[]>([]), [state, setState] = useState<{ blocked: string | null; near: boolean; trouble: string } | null>(null);
  const [full, setFull] = useState(false), [unseen, setUnseen] = useState<string | null>(null); // the address whose page he took away
  const sees = unseen !== address, picked = sees ? ticked : 0;

  const words = useRef(""), asked = useRef(0);
  const list = async () => {
    const mine = ++asked.current, r = await readTalks(words.current);
    if (r.ok && mine === asked.current) setTalks(r.data.map(rowOf));
    return r.ok ? r.data : [];
  };
  const wait = useRef(0);
  const find = (w: string) => { words.current = w; window.clearTimeout(wait.current); wait.current = window.setTimeout(() => void list(), 250); };
  useEffect(() => () => window.clearTimeout(wait.current), []);

  // opened, and each time an answer ended: what it may still do this month, and the names of the conversations
  useEffect(() => {
    if (busy) return;
    void readState().then((r) => { if (r.ok) setState(r.data); });
    void list().then((all) => { const going = held.talk === null && !held.asks.length && all.find((t) => t.busy); if (going) void openTalk(going.id); });
  }, [busy, held.talk]); // eslint-disable-line react-hooks/exhaustive-deps

  // a link in an answer opens its page: where the panel covers the pages it makes room
  const at = useRef(address);
  useEffect(() => {
    if (at.current === address) return;
    at.current = address;
    setFull(false);
    if (covers) onClose();
  }, [address, covers, onClose]);

  const ask = (question: string, more = false) => void send({ question, more, place: sees ? address : "", picked: picked ? pickedRows() : [], pickedOf: picked });
  const change = async (c: Parameters<typeof changeTalk>[0]) => {
    const r = await changeTalk(c);
    if (!r.ok) toast(r.error);
    else if (c.remove && c.id === held.talk) fresh();
    void list();
  };
  const turns = useMemo(() => turnsOf(held.asks), [held.asks]), done = last?.state === "done" && !!last.answer;

  return (
    <Assistant
      turns={turns} busy={busy || held.opening} onSend={(text) => ask(text)} onStop={() => void stopIt()} onClose={onClose} onNew={fresh}
      title={held.talk === null ? undefined : talks.find((t) => t.id === String(held.talk))?.title}
      about={sees ? { label: seesSaid(page, picked), onRemove: () => setUnseen(address) } : undefined}
      suggestions={held.asks.length || held.opening ? [] : [...readyFor(sees ? address : "/today", picked)]}
      next={done ? last.answer!.next : []}
      blocked={state?.blocked ?? undefined}
      note={state?.trouble || (state?.near ? "Most of this month's limit is used. Setup shows how much." : undefined)}
      talks={talks} talk={held.talk === null ? undefined : String(held.talk)} onFindTalks={find}
      onTalk={(id) => void openTalk(Number(id)).then((why) => { if (why) { toast(why); void list(); } })}
      onPinTalk={(t, pinned) => void change({ id: Number(t.id), pinned })} onNameTalk={(t, title) => void change({ id: Number(t.id), title })} onRemoveTalk={(t) => void change({ id: Number(t.id), remove: true })}
      full={full} onFull={setFull}
      onRetry={(t) => { const a = held.asks.find((x) => `a${x.id}` === t.id); if (a) ask(a.question, a.more); }}
      extra={(t) => done && t.id === `a${last.id}` && !last.more && !busy && !state?.blocked && <Button className="new-ask-more" onClick={() => ask(MORE, true)}><span lang="ar">{MORE}</span></Button>}
    />
  );
}
