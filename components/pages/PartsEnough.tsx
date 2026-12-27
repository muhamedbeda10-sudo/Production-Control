"use client";

import { useState, type ReactNode } from "react";
import { Against, Section, Segmented } from "hadi-ui";
import { formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import type { NeedRow, NeedStage } from "@/lib/tracking/orderNeeds";
import { componentTitle, enoughStages, enoughTitle, opensAt, partsEnough, piecesWords, type ComponentEnough } from "@/lib/tracking/partsEnough";

/** Bars a component opens with: the rest of its short parts are named under them. */
const BARS = 6;
const WORDS = { actual: "Enough for", plan: "Ordered" };
const names = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** What each part is enough for (#1333): the whole units its pieces make at a stage beside the units ordered. A card a
 *  component for a transformer, whose components have many parts; a bar a component for a panel or a box. Nothing where no
 *  part is recorded by its number, or every part is made. */
export function PartsEnough({ needs, line, note, always = false }: { needs: NeedRow[]; line: ProductLine; note?: ReactNode; /** Says so too when nothing is short. */ always?: boolean }) {
  const [picked, setPicked] = useState<NeedStage | null>(null), stages = enoughStages(needs), at = picked && stages.includes(picked) ? picked : opensAt(needs);
  if (!at) return null;
  const e = partsEnough(needs, at), noun = line === "MB" ? "boxes" : line === "LV" ? "panels" : "units";
  if (!e.rows.length && !always && !picked) return null;
  return (
    <Section title={enoughTitle(e)} note={note ?? `Whole ${noun} each key part's pieces make, the shortest first`}
      end={stages.length > 1 && <Segmented label="Station" value={at} onChange={(v) => setPicked(v as NeedStage)} options={stages.map((s) => ({ value: s, label: s }))} />}>
      {line === "TR" ? <div className="new-enough">{e.rows.map((c) => <Component key={c.key} of={c} noun={noun} />)}</div>
        : e.rows.length > 0 && <Against title="Each component, by its shortest part" words={WORDS} items={e.rows.map((c) => { const p = c.short[0]; return { label: c.name, actual: c.units, plan: c.plan, unit: noun, note: [c.short.length > 1 && `${p.label} holds it`, piecesWords(p)].filter(Boolean).join(": ") || undefined }; })} />}
      {e.done.length > 0 && <p className="hd-muted new-foot">All their key parts are made: {names(e.done)}.</p>}
    </Section>
  );
}

function Component({ of: c, noun }: { of: ComponentEnough; noun: string }) {
  const more = c.short.length - BARS, said = [more > 0 && `${formatFigure(more)} more part${more === 1 ? " is" : "s are"} short too`, c.full > 0 && `${formatFigure(c.full)} other key part${c.full === 1 ? " is" : "s are"} enough for all`].filter(Boolean).join(". ");
  return (
    <div>
      <Against title={componentTitle(c)} words={WORDS} items={c.short.slice(0, BARS).map((p) => ({ label: p.label, actual: p.units, plan: p.plan, unit: noun, note: piecesWords(p) || undefined }))} />
      {said && <p className="hd-muted new-foot">{said}.</p>}
    </div>
  );
}
