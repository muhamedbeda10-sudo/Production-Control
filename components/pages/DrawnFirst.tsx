"use client";

import type { ReactNode } from "react";
import { Segmented, useStored } from "hadi-ui";
import "./lanes.css";

export type Shown = "drawing" | "table";

/** One tab: its question, the drawing that answers it, and its table one press behind (#1400). The drawing opens first
 *  until the table is chosen on that tab, and the choice is kept for it. Both take the same rows. Hadi's agreed shape
 *  of 27-12; its own part of the library replaces this one. */
export function DrawnFirst({ name, question, drawing, table, plain = false }: {
  /** Keeps the choice: "orders.now". */ name: string; question: ReactNode; drawing: ReactNode; table: ReactNode; /** Only the table: a print, or rows being typed. */ plain?: boolean;
}) {
  const [kept, keep] = useStored<Shown>(`${name}.view`, "drawing"), view: Shown = kept === "table" ? "table" : "drawing";
  if (plain) return table;
  return (
    <div className="drawn">
      <DrawnAsk question={question} view={view} onView={keep} />
      {view === "drawing" ? drawing : table}
    </div>
  );
}

/** The question over a drawing, with the switch at its end: where a page keeps the choice itself. */
export function DrawnAsk({ question, view, onView }: { question: ReactNode; view: Shown; onView: (v: Shown) => void }) {
  return <div className="drawn-ask"><h2>{question}</h2><Segmented label="Show" value={view} onChange={(v) => onView(v as Shown)} options={[{ value: "drawing", label: "Drawing" }, { value: "table", label: "Table" }]} /></div>;
}
