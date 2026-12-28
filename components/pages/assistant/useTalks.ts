"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast, type Talk } from "hadi-ui";
import type { TalkShown } from "@/lib/server/assistant/talks";
import { changeTalk, isBusy, openTalk, readMonth, readTalks, useHeld } from "./conversation";

// The person's conversations beside the open one, the same in the panel and on a phone: listed, looked for, opened,
// named, pinned and taken away.

const rowOf = (t: TalkShown): Talk => ({ id: String(t.id), title: t.title, when: t.at, pinned: t.pinned, writing: t.busy });

export function useTalks() {
  const held = useHeld(), busy = isBusy(held), toast = useToast(), [talks, setTalks] = useState<Talk[]>([]);
  const words = useRef(""), listed = useRef(0), wait = useRef(0);
  const list = useCallback(async () => {
    const mine = ++listed.current, r = await readTalks(words.current);
    if (r.ok && mine === listed.current) setTalks(r.data.map(rowOf));
  }, []);
  useEffect(() => { void readMonth(); }, [busy]);
  // the balance or the limit is put right elsewhere: whoever comes back finds the box as it is now
  useEffect(() => {
    const seen = () => { if (document.visibilityState === "visible") void readMonth(); };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, []);
  useEffect(() => { void list(); }, [list, busy, held.talk, held.away, held.title]);
  useEffect(() => {
    // the box to find a conversation is made anew each time the list opens: with nothing in it, all of them stand there
    const onFind = (e: FocusEvent) => {
      if (words.current && e.target instanceof HTMLInputElement && !e.target.value && e.target.closest(".hd-talks-find")) { words.current = ""; void list(); }
    };
    document.addEventListener("focusin", onFind);
    return () => { window.clearTimeout(wait.current); document.removeEventListener("focusin", onFind); };
  }, [list]);
  const told = (why: string | null) => { if (why) toast(why); void list(); };
  const change = (c: Parameters<typeof changeTalk>[0]) => void changeTalk(c).then(told);
  return {
    talks, talk: held.talk === null ? undefined : String(held.talk),
    onFindTalks: (w: string) => { words.current = w; window.clearTimeout(wait.current); wait.current = window.setTimeout(() => void list(), 250); },
    onTalk: (id: string) => void openTalk(Number(id)).then(told),
    onPinTalk: (t: Talk, pinned: boolean) => change({ id: Number(t.id), pinned }), onNameTalk: (t: Talk, title: string) => change({ id: Number(t.id), title }), onRemoveTalk: (t: Talk) => change({ id: Number(t.id), remove: true }),
  };
}
