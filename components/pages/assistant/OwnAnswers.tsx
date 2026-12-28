"use client";

import "./ownAnswers.css";
import { useRef, useState } from "react";
import { Button } from "hadi-ui";
import { NOT_REACHED, OWN_ANSWERS, type OwnAnswer } from "@/lib/domain/assistant/ownAnswers";
import type { AssistantAnswer } from "@/lib/domain/assistant/answer";
import type { AssistantState, AskShown } from "@/lib/server/assistant/talks";

// What still comes while the assistant cannot be reached (#1375, #1420): the reason, and the questions the app answers from
// its own reads. On the phone and beside the pages alike.

/** Why the assistant is shut, and whether the app's own answers stand ready under it. */
export function shutOf(month: Pick<AssistantState, "blocked" | "trouble"> | null, last: AskShown | undefined): { why: string; ready: boolean } {
  const missed = !!last && (last.answer?.own !== undefined || (!!last.why && NOT_REACHED.has(last.why)));
  // the question just asked says it already, in its own place
  return { why: missed ? "" : month?.trouble ?? "", ready: !!month?.blocked || !!month?.trouble || missed };
}

/** `why`: the reason, where nothing above says it. */
export function OwnReady({ why, onAsk, busy }: { why?: React.ReactNode; onAsk: (id: OwnAnswer) => void; busy: boolean }) {
  return (
    <div className="new-own-ready">
      {why && <span dir="auto">{why}</span>}
      <b lang="ar" dir="rtl">دول التطبيق يجاوبهم من غير المساعد:</b>
      <div className="hd-row" dir="rtl">{OWN_ANSWERS.map((r) => <Button key={r.id} busy={busy} onClick={() => onAsk(r.id)}><span lang="ar" dir="rtl">{r.ask}</span></Button>)}</div>
    </div>
  );
}

/** The questions the app answers by itself; they stand under the conversation and are kept nowhere. */
export function useOwnAnswers(talk: number | null) {
  const [asks, setAsks] = useState<AskShown[]>([]), [busy, setBusy] = useState(false), [of, setOf] = useState(talk), n = useRef(1_000_000_000);
  if (of !== talk) { setOf(talk); setAsks([]); }
  const ask = async (id: OwnAnswer) => {
    const one: AskShown = { id: ++n.current, question: OWN_ANSWERS.find((r) => r.id === id)!.ask, files: [], more: false, state: "working", doing: "", why: null, error: "", answer: null, cards: [], at: new Date().toISOString() };
    setBusy(true); setAsks((x) => [...x, one]);
    const r = await fetch(`/api/assistant?ready=${id}`, { cache: "no-store" }).then((x) => (x.ok ? x.json() as Promise<AssistantAnswer> : null)).catch(() => null);
    setAsks((x) => x.map((a) => (a.id === one.id ? { ...a, state: r ? "done" : "failed", answer: r, error: r ? "" : "It did not come. Check your connection and press it again." } : a)));
    setBusy(false);
  };
  return { asks, busy, ask: (id: OwnAnswer) => void ask(id), clear: () => setAsks([]) };
}
