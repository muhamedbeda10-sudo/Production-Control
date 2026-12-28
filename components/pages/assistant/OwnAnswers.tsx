"use client";

import "./ownAnswers.css";
import { useMemo, useRef, useState } from "react";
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
    <span className="new-own-ready">
      {why && <span dir="auto">{why}</span>}
      <b lang="ar" dir="rtl">دول التطبيق يجاوبهم من غير المساعد:</b>
      <span className="hd-row" dir="rtl">{OWN_ANSWERS.map((r) => <Button key={r.id} busy={busy} onClick={() => onAsk(r.id)}><span lang="ar" dir="rtl">{r.ask}</span></Button>)}</span>
    </span>
  );
}

/** The questions the app answers by itself, each under the ones asked before it; they are kept nowhere. `held`: the
 *  conversation they stand in. */
export function useOwnAnswers(talk: number | null, held: readonly AskShown[]) {
  const [own, setOwn] = useState<{ at: number; id: OwnAnswer; day?: string; shown: AskShown }[]>([]), [busy, setBusy] = useState(false), [of, setOf] = useState(talk), n = useRef(1_000_000_000);
  // another conversation; one that got its number with its first question is the same
  if (of !== talk) { setOf(talk); if (of !== null || held.length > 1) setOwn([]); }
  const ask = async (id: OwnAnswer, day?: string) => {
    const one: AskShown = { id: ++n.current, question: OWN_ANSWERS.find((r) => r.id === id)!.ask, files: [], more: false, state: "working", doing: "", why: null, error: "", answer: null, cards: [], at: new Date().toISOString() };
    setBusy(true); setOwn((x) => [...x, { at: held.length, id, day, shown: one }]);
    const r = await fetch(`/api/assistant?ready=${id}${day ? `&day=${day}` : ""}`, { cache: "no-store" }).then((x) => (x.ok ? x.json() as Promise<AssistantAnswer> : null)).catch(() => null);
    setOwn((x) => x.map((a) => (a.shown.id === one.id ? { ...a, shown: { ...a.shown, state: r ? "done" : "failed", answer: r, error: r ? "" : "الإجابة ما وصلتش. شوف النت وجرّب تاني." } } : a)));
    setBusy(false);
  };
  const asks = useMemo(() => [...Array(held.length + 1).keys()].flatMap((i) => [...(i ? [held[i - 1]] : []), ...own.flatMap((a) => (Math.min(a.at, held.length) === i ? [a.shown] : []))]), [held, own]);
  return {
    /** The conversation with them in it. */ asks, any: own.length > 0, busy, ask: (id: OwnAnswer, day?: string) => void ask(id, day), clear: () => setOwn([]),
    /** Asks one of them again, by the id of its turn; false: it is none of them. */
    again: (turn: string): boolean => { const a = own.find((x) => `a${x.shown.id}` === turn); if (a) void ask(a.id, a.day); return !!a; },
  };
}
