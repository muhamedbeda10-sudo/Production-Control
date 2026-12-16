"use client";

import { paperWordsOf } from "@/lib/domain/paperWords";

/** The recording's words laid out (Beda 16-12): a head, one item per change, what it was struck and what it became
 *  marked, the person's quoted words set apart (`paperWordsOf`); words of no such shape stay as written. */
export function PaperWordsView({ text }: { text: string }) {
  const w = paperWordsOf(text);
  if (!w.head && w.items.length <= 1) return <pre className="paper-words">{text}</pre>;
  return (
    <div className="paper-words">
      {w.head && <p className="paper-words-head">{w.head}</p>}
      <ol className="paper-words-list">
        {w.items.map((item, i) => (
          <li key={i}>{item.map((p, j) => (p.kind === "plain" ? <span key={j}>{p.text}</span>
            : p.kind === "quote" ? <q key={j} dir="auto" className="pw-quote">{p.text}</q>
              : <span key={j} className={`pw-${p.kind}`} title={p.kind === "from" ? "What it was" : "What it became"}>{p.text}</span>))}</li>
        ))}
      </ol>
    </div>
  );
}
