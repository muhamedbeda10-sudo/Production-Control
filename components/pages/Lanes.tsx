"use client";

import { Fragment, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "hadi-ui";
import { LineSign, PartSign, type PartDrawing } from "@/components/pages/PartSign";
import { formatFigure as f } from "@/lib/domain/format";
import "./lanes.css";

export type LaneTone = "bad" | "warn" | "ok" | "rest";
export interface LaneCard {
  key: string; /** What names it, large: a BoM, a department. */ bom: string; mo?: string; line?: string; /** Where it opens, or what its press does. */ href?: string; press?: () => void;
  /** The one figure of the card and its word: "18" "of 18 left". */ n: number; word: string;
  /** How much of it is done, 0 to 1. */ part?: number;
  /** Pressed and open beside it. */ on?: boolean;
  /** Drawn in the bar's place. */ drawn?: ReactNode;
  tone: LaneTone; /** One line under it: "16 days late". */ says?: ReactNode;
}
export interface Lane { key: string; title: string; /** What its heading opens: the station itself. */ href?: string; sign?: PartDrawing | null; says?: ReactNode; /** Its figure, when it is not the number of its cards. */ n?: number; cards: LaneCard[] }

/** Lanes of cards (#1400): what stands where, an order a card, named by its BoM. Every order list draws itself with it. */
export function Lanes({ label, lanes, few = 5 }: { label: string; lanes: readonly Lane[]; few?: number }) {
  const [all, setAll] = useState<ReadonlySet<string>>(new Set()), filled = lanes.filter((l) => l.cards.length > 0);
  return (
    <ol className="lanes" aria-label={label}>
      {filled.map((l) => { const open = all.has(l.key), cards = open ? l.cards : l.cards.slice(0, few); return (
        <li key={l.key}>
          <header>{l.sign && <PartSign of={l.sign} size={34} />}<h3>{l.href ? <Link href={l.href}>{l.title}</Link> : l.title}</h3><b>{f(l.n ?? l.cards.length)}</b>{l.says && <span>{l.says}</span>}</header>
          <ul>{cards.map((c) => (
            <li key={c.key} data-tone={c.tone} data-on={c.on || undefined}>
              {c.href ? <Link className="lane-card" href={c.href}><Card of={c} /></Link> : c.press ? <button type="button" className="lane-card" aria-pressed={c.on} onClick={c.press}><Card of={c} /></button> : <div className="lane-card"><Card of={c} /></div>}
            </li>))}
          </ul>
          {l.cards.length > few && <button type="button" className="new-link" onClick={() => setAll((s) => { const n = new Set(s); if (open) n.delete(l.key); else n.add(l.key); return n; })}>{open ? "Show fewer" : `${f(l.cards.length - few)} more`}</button>}
        </li>); })}
    </ol>
  );
}

/** A long name goes to its next line after a dash, never in the middle of a word. */
const breaks = (name: string) => (name.length < 16 ? name : name.split(/(?<=[-_])/).map((x, i) => <Fragment key={i}>{i > 0 && <wbr />}{x}</Fragment>));

function Card({ of: c }: { of: LaneCard }) {
  return <>
    {c.line && <LineSign line={c.line} size={30} />}
    <span className="lane-name"><b>{breaks(c.bom || c.mo || "")}</b>{c.bom && c.mo && <small>{c.mo}</small>}</span>
    <span className="lane-n"><strong>{f(c.n)}</strong><small>{c.word}</small></span>
    {c.drawn ? <span className="lane-drawn">{c.drawn}</span> : c.part !== undefined && <i aria-hidden style={{ "--part": `${Math.min(1, Math.max(0, c.part)) * 100}%` } as CSSProperties} />}
    {c.says && <span className="lane-says">{c.says}</span>}
  </>;
}
