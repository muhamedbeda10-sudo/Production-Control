"use client";

import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { Tooltip } from "@/components/Tooltip";
import type { How } from "@/lib/domain/how";

/** A figure that says how it is worked out (Hadi, "Every figure explains itself"): a card while the mouse rests on it, by
 *  keys and by a tap. `children` is the figure itself; without it the small button stands alone, beside a figure that is
 *  a link. No figure is worked out here. */
export function HowCard({ label, how, children }: { label: string; how: How; children?: ReactNode }) {
  return (
    <Tooltip
      interactive
      side="bottom"
      label={`How it is worked out: ${label}`}
      content={
        <div className="hd-explain">
          <strong>{label}</strong>
          <p>{how.counts}</p>
          {!!how.lines?.length && <dl className="hd-sum">{how.lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd>{l.value}</dd></div>)}</dl>}
          {how.rule && <p className="hd-soft">{how.rule}</p>}
          {how.source && <p className="hd-note">Source: {how.source}</p>}
        </div>
      }
    >
      <button type="button" className="fl-how" aria-label={children === undefined ? `How it is worked out: ${label}` : undefined}>
        {children}<span className="hd-how" aria-hidden><Info size={15} /></span>
      </button>
    </Tooltip>
  );
}
