"use client";

import { createElement } from "react";
import { Bot, Sparkles, X } from "lucide-react";
import { ringItemIcon } from "@/components/AiRingEditor";
import { AI_RING_LOOK_DEFS, DEFAULT_AI_RING, ringArcPath, ringItemKind, ringSlicePath, ringSpotSide, ringSpots, tileLabel, type AiRingItem, type AiRingLook, type RingLookDef, type RingSpot } from "@/lib/domain/aiRing";
import { toneFor } from "@/lib/domain/tones";

// What the AI ring draws, shared by the ring itself (components/AiRing) and
// the still, small one its look picker shows (components/AiRingLookPicker).
// Every look has the same parts — a tile's icon and name, the hub — and the
// stylesheet lays them out by the ring's data-look.

/** Between two slices (px). */
const SLICE_GAP = 3;
/** A slice's coloured rim, along its outer edge (px). */
const RIM = 4;

/** What the hub does, by where the ring was opened. */
export const CENTRE = {
  ask: { label: "Ask AI about this", short: "Ask AI", Icon: Sparkles },
  assistant: { label: "Open the assistant", short: "Assistant", Icon: Bot },
  close: { label: "Close the ring", short: "Close", Icon: X },
} as const;

/** The ring's edge on screen: the outermost band, or the hub with no tile yet. */
const edgeOf = (def: RingLookDef, spots: readonly RingSpot[]) => Math.max(def.hub + 8, ...spots.map((sp) => sp.r1));

/** What a tile shows, the same in every look (the stylesheet lays it out by
 *  the ring's data-look): its slice, for the slices; its icon and its name. */
export function TileFace({ sp, look }: { sp: RingSpot; look: AiRingLook }) {
  return (
    <>
      {look === "slices" && (
        // the slice is the button: only its shape takes the pointer
        <svg className="ai-ring-shape" width="1" height="1" viewBox="0 0 1 1" aria-hidden>
          <path className="ai-ring-slice" d={ringSlicePath(sp, SLICE_GAP)} />
          <path className="ai-ring-rim" d={ringArcPath(sp, sp.r1 - RIM / 2, SLICE_GAP + RIM)} strokeWidth={RIM} />
        </svg>
      )}
      <span className="ai-ring-face">
        <span className="ai-ring-icon" aria-hidden>
          {createElement(ringItemIcon(sp.id), { size: look === "slices" ? 22 : 20 })}
        </span>
        <span className="ai-ring-label">{tileLabel(sp.id)}</span>
      </span>
    </>
  );
}

/** A tile's place and manner for the stylesheet: where it sits, which way
 *  its name goes, its kind and its tone. */
export function tileProps(sp: RingSpot, i: number, aimed: boolean) {
  const { side, ux, uy } = ringSpotSide(sp);
  return {
    className: `ai-ring-item ai-ring-side-${side} ${aimed ? "ai-ring-aim" : ""} ${toneFor(sp.id)}`,
    "data-kind": ringItemKind(sp.id),
    style: { "--x": `${sp.x}px`, "--y": `${sp.y}px`, "--ux": ux.toFixed(3), "--uy": uy.toFixed(3), "--i": i } as React.CSSProperties,
  };
}

export const ringVars = (def: RingLookDef, spots: readonly RingSpot[]) => ({ "--edge": `${edgeOf(def, spots)}px`, "--hub": `${def.hub}px` }) as React.CSSProperties;

/** How a look's tiles are shaped, for the stylesheet's shared rules. */
const SHAPE: Record<AiRingLook, "slice" | "round" | "square"> = { slices: "slice", discs: "round", out: "round", plate: "round", tags: "round", quiet: "round", tiles: "square", small: "round" };

/** What the ring's element says of its look: the look, its tiles' shape, and
 *  whether the hub names the tile under the pointer or only shows its icon. */
export const ringLookAttrs = (look: AiRingLook) => ({ "data-look": look, "data-shape": SHAPE[look], "data-hub": AI_RING_LOOK_DEFS[look].readout ? "readout" : "icon" });

/** A look drawn small and still, with the default eight on it — what its
 *  picker shows (Settings → AI ring, the ring's Customize). */
export function RingLookPreview({ look }: { look: AiRingLook }) {
  const def = AI_RING_LOOK_DEFS[look];
  const tiles: AiRingItem[] = [...DEFAULT_AI_RING];
  const spots = ringSpots(tiles, { inner: def.inner, outer: def.outer ?? def.inner, paged: true, page: 0 });
  const Hub = CENTRE.assistant.Icon;
  return (
    <span className="ai-ring-preview" aria-hidden style={{ "--reach": def.reach } as React.CSSProperties}>
      <span className="ai-ring" {...ringLookAttrs(look)} style={ringVars(def, spots)}>
        <span className="ai-ring-plate" />
        {spots.map((sp, i) => <span key={sp.id} {...tileProps(sp, i, false)}><TileFace sp={sp} look={look} /></span>)}
        <span className="ai-ring-centre">
          <Hub size={22} />
          {def.readout && <span className="ai-ring-name">{CENTRE.assistant.short}</span>}
        </span>
        {look === "small" && <span className="ai-ring-pill">{CENTRE.assistant.label}</span>}
      </span>
    </span>
  );
}

