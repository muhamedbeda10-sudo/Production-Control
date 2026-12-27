"use client";

import { Check } from "lucide-react";
import type { Choice } from "@/lib/domain/assistant/reply";
import { shortMo } from "@/lib/domain/look";
import "./choices.css";

// What the assistant asks back when it did not understand (#1384): each choice a button that answers with it. Answered,
// they stand as they were with the one that was taken marked.

const ARABIC = /\p{Script=Arabic}/u;
/** "12011E18M14 (PF01/MO/48311)": the model large, its order small under it, as everywhere (Beda 27-12). */
const NAMED = /^(\S+) \((\S+)\)$/;

export default function Choices({ choices, asks, said, onChoose }: { /** The words that ask. */ asks: string; choices: readonly Choice[]; /** What the person answered. */ said?: string; /** None: it is answered, or cannot be just now. */ onChoose?: (words: string) => void }) {
  const rtl = ARABIC.test(asks);
  return (
    <div className="new-choices" dir={rtl ? "rtl" : "ltr"} role="group" aria-label="Choices">
      {choices.map((c) => {
        const taken = said === c.label, [, model, order] = NAMED.exec(c.label) ?? [], note = [order && shortMo(order), c.note].filter(Boolean);
        return (
          <button key={c.label} type="button" disabled={!onChoose} data-taken={taken || undefined} onClick={() => onChoose?.(c.label)}>
            <span><b><bdi>{model ?? c.label}</bdi></b>{note.length > 0 && <small>{note.map((n, i) => <span key={n}>{i > 0 && " · "}<bdi>{n}</bdi></span>)}</small>}</span>
            {taken && <Check size={18} aria-label="Taken" />}
          </button>
        );
      })}
      {onChoose && <p lang={rtl ? "ar" : undefined}>{rtl ? "أو اكتب بكلامك تحت" : "Or write it in your own words below"}</p>}
    </div>
  );
}
