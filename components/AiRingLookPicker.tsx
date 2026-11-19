"use client";

import { RingLookPreview } from "@/components/AiRingFace";
import { AI_RING_LOOKS, AI_RING_LOOK_DEFS, type AiRingLook } from "@/lib/domain/aiRing";

// The ring's looks to pick from, each drawn small as it opens (Settings →
// AI ring for the plant's, the ring's Customize for a person's own).

export function AiRingLookPicker({ value, onPick, disabled = false, name }: {
  value: AiRingLook;
  onPick: (look: AiRingLook) => void;
  disabled?: boolean;
  /** The radio group's name — one per picker on a page. */
  name: string;
}) {
  return (
    <div className="ai-ring-looks" role="radiogroup" aria-label="The ring's look">
      {AI_RING_LOOKS.map((look) => {
        const def = AI_RING_LOOK_DEFS[look];
        return (
          <label key={look} className="ai-ring-look" title={def.hint}>
            <input type="radio" className="sr-only" name={name} value={look} checked={value === look} disabled={disabled} onChange={() => onPick(look)} />
            <RingLookPreview look={look} />
            <span className="ai-ring-look-name">{def.label}</span>
            <span className="sr-only"> — {def.hint}</span>
          </label>
        );
      })}
    </div>
  );
}
