"use client";

import "./ownAnswers.css";
import { useMemo, useRef, useState } from "react";
import { Button, Menu } from "hadi-ui";
import { PageLink } from "@/components/pages/PageLink";
import { NOT_REACHED, OWN_ANSWERS, type OwnAnswer } from "@/lib/domain/assistant/ownAnswers";
import { WHY_SAID, WHY_SHORT, type AssistantAnswer, type Why } from "@/lib/domain/assistant/answer";
import type { AssistantState, AskShown } from "@/lib/server/assistant/talks";

// What still comes while the assistant cannot be reached (#1375, #1420): the reason in one line under the box, and the
// questions the app answers from its own reads. On the phone and beside the pages alike.

/** A service that did not reply is asked again after this long: an old question says nothing of today. */
const AWAY_LASTS = 10 * 60_000;

/** Why the assistant answers nothing now; null: it does. The month is read again after each question, so it knows first;
 *  what is not on it is a service that did not reply to a question of just now. */
export function shutOf(month: Pick<AssistantState, "why"> | null, last: AskShown | undefined, now = Date.now()): Why | null {
  const missed = last?.answer?.own ?? (last?.why && NOT_REACHED.has(last.why) ? last.why : null);
  return month?.why ?? (!month || (missed === "away" && now - Date.parse(last!.at) < AWAY_LASTS) ? missed : null);
}

/** One line: what is wrong, and where it is put right. `onAsk`: with the ready questions in a menu, where the list of them
 *  stands nowhere on screen. */
export function ShutLine({ why, onAsk, busy, bare = false }: { why: Why; /** On a phone, where nothing opens a page of the app. */ bare?: boolean; onAsk?: (id: OwnAnswer) => void; busy: boolean }) {
  const { said, fix } = WHY_SHORT[why] ?? { said: WHY_SAID[why] };
  const way = fix && (!fix.href.startsWith("/") ? <a className="hd-link" href={fix.href} target="_blank" rel="noreferrer" title="بيفتح موقع Anthropic">{fix.label}</a> : bare ? `${fix.label} على الكمبيوتر` : <PageLink className="hd-link" href={fix.href}>{fix.label}</PageLink>);
  return (
    <span className="new-shut" lang="ar" dir="rtl">
      <span>{said} {way} {fix?.then}</span>
      {onAsk && <Menu align="start" trigger={<Button busy={busy}>أسئلة جاهزة</Button>} items={OWN_ANSWERS.map((r) => ({ label: r.ask, onSelect: () => onAsk(r.id) }))} />}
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
