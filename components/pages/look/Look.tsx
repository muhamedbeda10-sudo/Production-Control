"use client";

import { Fragment, type ReactNode } from "react";
import { pieceOf, rowsOf, type CardKind, type CardPiece } from "@/lib/domain/cardPieces";
import { drawnDays, type Glance, type LookAsk } from "@/lib/domain/look";
import { Bars, Days, PhotoBand, Ring, Road, Shares } from "./Drawings";
import { usePieces } from "./pieces";
import { useLook } from "./useLook";
import "./look.css";

type Fact = Glance["facts"][number];
const Facts = ({ of }: { of: readonly Fact[] }) => <dl>{of.map((f) => <div key={f.id} data-tone={f.tone}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>;

/** One piece of a card, drawn; null when nothing of it is known of this thing. A fact is given as it is: facts that follow each other share a list. */
function drawPiece(kind: CardKind, p: CardPiece, got: Glance, says: string | undefined): ReactNode | { fact: Fact } {
  const def = pieceOf(kind, p.id), most = rowsOf(kind, p);
  switch (def?.form) {
    case "lead": return <div className="look-lead">{got.ring && <Ring of={got.ring} />}<p data-tone={got.tone}>{got.lead}</p></div>;
    case "road": return got.road ? <Road of={{ ...got.road, rows: got.road.rows.slice(0, most), more: got.road.more + Math.max(0, got.road.rows.length - most) }} /> : null;
    case "holds": return got.holds ? <p className="look-holds">{got.holds}</p> : null;
    case "days": { const all = (got.days ?? []).flatMap((d) => drawnDays({ ...d, days: d.days.slice(-most) })); return all.length ? all.map((d, i) => <Days key={d.label} of={d} small={all.length > 1} says={!i} />) : null; }
    case "shares": return got.shares ? <Shares of={got.shares} /> : null;
    case "photo": return got.photo ? <PhotoBand of={got.photo} /> : null;
    case "list": { const l = got.lists?.find((x) => x.id === p.id); return l ? <Bars of={{ ...l, items: l.items.slice(0, most), more: (l.more ?? 0) + Math.max(0, l.items.length - most) }} /> : null; }
    case "fact": { const fact = got.facts.find((f) => f.id === p.id); return fact ? { fact } : null; }
    case "means": return says ? <footer>{says}</footer> : null;
    default: return null;
  }
}

/** The pieces in their order, the facts that follow each other as one list. */
function drawn(kind: CardKind, pieces: readonly CardPiece[], got: Glance, says?: string): ReactNode[] {
  const out: ReactNode[] = [];
  let facts: Fact[] = [];
  const close = () => { if (facts.length) out.push(<Facts key={`facts-${facts[0].id}`} of={facts} />); facts = []; };
  for (const p of pieces) {
    const x = drawPiece(kind, p, got, says);
    if (x === null) continue;
    if (typeof x === "object" && "fact" in x) { facts.push(x.fact); continue; }
    close();
    out.push(<Fragment key={p.id}>{x}</Fragment>);
  }
  close();
  return out;
}

/** What stands behind a thing on the page, drawn (#1355): inside the card that opens over it. Nothing here is pressed. */
export function Look({ ask, name, says }: { ask: LookAsk; /** What it is called until it is read. */ name: string; /** What the figure under the hand means, in a line. */ says?: string }) {
  const { got, failed } = useLook(ask), pieces = usePieces(ask.kind), means = pieces.some((p) => p.id === "means") ? says : undefined;
  if (!got) {
    return (
      <div className="look" aria-busy={got === undefined || undefined}>
        <header><b>{name}</b></header>
        {got === undefined ? <div className="look-wait" aria-label="Reading it" /> : <p className="hd-muted">{failed ? "It could not be read just now. Try again in a moment." : "Nothing more is known of it on this day."}</p>}
        {means && <footer>{means}</footer>}
      </div>
    );
  }
  const body = drawn(ask.kind, pieces, got, says);
  return (
    <div className="look">
      <header><b>{got.title}</b>{got.of && <span className="hd-muted">{got.of}</span>}</header>
      {body.length ? body : <p className="hd-muted">Nothing of what this card shows is known of it on this day.</p>}
    </div>
  );
}
