"use client";

import type { LookAsk } from "@/lib/domain/look";
import { Bars, Days, PhotoBand, Ring, Road, Shares } from "./Drawings";
import { useLook } from "./useLook";
import "./look.css";

/** What stands behind a thing on the page, drawn (#1355): inside the card that opens over it. Nothing here is pressed. */
export function Look({ ask, name, says }: { ask: LookAsk; /** What it is called until it is read. */ name: string; /** What the figure under the hand means, in a line. */ says?: string }) {
  const { got, failed } = useLook(ask);
  if (!got) {
    return (
      <div className="look" aria-busy={got === undefined || undefined}>
        <header><b>{name}</b></header>
        {got === undefined ? <div className="look-wait" aria-label="Reading it" /> : <p className="hd-muted">{failed ? "It could not be read just now. Try again in a moment." : "Nothing more is known of it on this day."}</p>}
        {says && <footer>{says}</footer>}
      </div>
    );
  }
  return (
    <div className="look">
      <header><b>{got.title}</b>{got.of && <span className="hd-muted">{got.of}</span>}</header>
      <div className="look-lead">{got.ring && <Ring of={got.ring} />}<p data-tone={got.tone}>{got.lead}</p></div>
      {got.road && <Road of={got.road} />}
      {got.holds && <p className="look-holds">{got.holds}</p>}
      {got.bars && <Bars of={got.bars} />}
      {got.days?.map((d) => <Days key={d.label} of={d} small={got.days!.length > 1} />)}
      {got.shares && <Shares of={got.shares} />}
      {got.photo && <PhotoBand of={got.photo} />}
      {got.facts.length > 0 && <dl>{got.facts.map((f) => <div key={f.label} data-tone={f.tone}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
      {says && <footer>{says}</footer>}
    </div>
  );
}
