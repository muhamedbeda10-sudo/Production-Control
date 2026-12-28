"use client";

import "./opening.css";
import { useState } from "react";
import { PageLink } from "@/components/pages/PageLink";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { OWN_ANSWERS, type OwnAnswer } from "@/lib/domain/assistant/ownAnswers";
import type { SinceShown } from "@/lib/server/assistant/since";

// What the empty assistant opens on (#1362, #1436), one look whether it answers or not: what needs a look, what moved since
// the person asked last, and three questions. The app counted it; no model wrote it.

/** An English day among Arabic words is held together, or its parts change places. */
const day = (d: string) => `\u2066${formatDayShort(d)}\u2069`;

export function sinceSays(s: SinceShown): string {
  return `${s.asked ? "من آخر مرة سألتني، " : ""}${s.from === s.to ? `الأوردرات يوم ${day(s.to)}` : `الأوردرات من ${day(s.from)} لحد ${day(s.to)}`}`;
}
/** What needs a look, with the page that lists it; no page lists the stopped ones. */
export const needsLook = (s: SinceShown) => [
  { label: "متأخر", n: s.late, href: "/orders" },
  { label: "هيتأخر", n: s.willBeLate, href: "/orders" },
  { label: "واقف من يومين", n: s.stopped },
];

/** How many questions stand in sight; the others are one press away. */
const FIRST = 3;

/** `bare`: on a phone, where nothing opens a page. `onAsk`: the assistant answers nothing now, so the questions are those
 *  the app answers itself; else Hadi draws the page's own under this. */
export default function Opening({ since, bare = false, onAsk, busy = false }: { since: SinceShown | null; bare?: boolean; onAsk?: (id: OwnAnswer) => void; busy?: boolean }) {
  const [all, setAll] = useState(false), asks = all ? OWN_ANSWERS : OWN_ANSWERS.slice(0, FIRST);
  const moved = (words: string, n: number, href: string) => { const inside = <>{words} <b>{formatFigure(n)}</b></>; return bare ? inside : <PageLink className="hd-link" href={href}>{inside}</PageLink>; };
  // the button goes with the opening: the focus stays in the panel
  const press = (e: React.MouseEvent, id: OwnAnswer) => { e.currentTarget.closest<HTMLElement>(".hd-assistant-list")?.focus({ preventScroll: true }); onAsk?.(id); };
  return (
    <div className="new-opening" lang="ar" dir="rtl">
      <h3>{since ? sinceSays(since) : "اسأل عن أي حاجة في المصنع"}</h3>
      {since && <>
        <ul className="new-opening-look">{needsLook(since).map(({ label, n, href }) => {
          const inside = <><span>{label}</span><b>{formatFigure(n)}</b></>;
          return <li key={label}>{bare || !href ? <div>{inside}</div> : <PageLink href={href}>{inside}</PageLink>}</li>;
        })}</ul>
        <p>{moved("اشتغلنا على", since.worked, "/orders?view=now")}، {moved("وخلص", since.finished, "/orders?view=finished")}</p>
      </>}
      {onAsk && <>
        <ul className="hd-asks" aria-label="أسئلة جاهزة">{asks.map((r, i) => <li key={r.id}><button type="button" autoFocus={i === FIRST} disabled={busy} onClick={(e) => press(e, r.id)}>{r.ask}</button></li>)}</ul>
        {!all && <button type="button" className="hd-link new-opening-more" onClick={() => setAll(true)}>أسئلة تانية</button>}
      </>}
    </div>
  );
}
