"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button, Progress, Status } from "hadi-ui";
import type { CardShown } from "@/lib/domain/assistant/changes";
import { newRows, paperIs, type PaperIs, type PaperShown, type RowEdit } from "@/lib/domain/assistant/records";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { pressPapers, useHeld, type Mend } from "./conversation";
import { PaperCard } from "./PaperRows";
import "./papers.css";

// Several papers sent together (#1419): one list of them, how each stands, and one press that records those that are clear.
// Each paper opens in its own place, with its rows.

type PaperOf = CardShown & { paper: PaperShown };
const IS: Record<PaperIs, { tone: "success" | "warning" | "neutral"; said: string }> = { clear: { tone: "success", said: "Clear" }, look: { tone: "warning", said: "To look at" }, again: { tone: "neutral", said: "Recorded already" } };
const DONE: Partial<Record<CardShown["state"], { tone: "success" | "danger" | "neutral" | "info"; said: string }>> = {
  busy: { tone: "info", said: "Recording" }, done: { tone: "success", said: "Recorded" }, discarded: { tone: "neutral", said: "Left out" }, failed: { tone: "danger", said: "Not recorded" }, old: { tone: "danger", said: "Check it again" },
};

/** What a paper is of, in its own words: its stages or departments. */
export function paperName(p: PaperShown): string {
  const of = [...new Set(p.rows.map((r) => (r.kind === "attendance" ? "Attendance" : r.cells.stage)).filter(Boolean))];
  return of.length > 2 ? `${of.slice(0, 2).join(", ")} and ${of.length - 2} more` : of.join(", ") || "Paper";
}
const howMany = (n: number, one: string, many: string): string => `${formatFigure(n)} ${n === 1 ? one : many}`;

export default function Papers({ cards, onCard, onMend }: { cards: readonly PaperOf[]; onCard: (card: CardShown, save: boolean) => void; onMend: (card: CardShown, edit: RowEdit | null, yes?: boolean) => Promise<Mend> }) {
  const { saving } = useHeld(), [at, setAt] = useState<number | null>(null), [typing, setTyping] = useState<readonly number[]>([]), [told, setTold] = useState(false);
  // what is typed in an open row is not on its card yet, and would be lost with the press
  const press = (of: readonly PaperOf[]) => {
    const row = typing.find((i) => cards[i] && of.includes(cards[i]));
    setTold(row !== undefined);
    if (row === undefined) void pressPapers(of); else setAt(row);
  };
  const waits = cards.filter((c) => c.state === "waiting"), clear = waits.filter((c) => paperIs(c.paper) === "clear"), look = waits.filter((c) => paperIs(c.paper) === "look");
  const rows = (of: readonly PaperOf[]) => of.reduce((n, c) => n + newRows(c.paper), 0);
  const saved = cards.filter((c) => c.state === "done"), held = cards.reduce((n, c) => n + c.paper.rows.length - newRows(c.paper), 0);
  return (
    <section className="new-papers" aria-label="The papers">
      <header>
        <b>{formatFigure(cards.length)} papers</b>
        <span className="hd-muted">{[saved.length && `${howMany(rows(saved), "row", "rows")} recorded`, rows(waits) && `${howMany(rows(waits), "new row", "new rows")} ready`, held && `${formatFigure(held)} recorded before`].filter(Boolean).join(", ")}</span>
      </header>
      <ul>
        {cards.map((c, i) => {
          const is = DONE[c.state] ?? IS[paperIs(c.paper)], n = newRows(c.paper), old = c.paper.rows.length - n, looks = c.paper.rows.filter((r) => !r.held && r.looks.length).length, open = at === i;
          return (
            <li key={i} data-open={open || undefined}>
              <button type="button" aria-expanded={open} onClick={() => setAt(open ? null : i)}>
                <span><b dir="auto">{paperName(c.paper)}</b><small className="hd-muted">{[`${formatDayShort(c.paper.day)} ${c.paper.shift}`, n > 0 && howMany(n, old ? "new row" : "row", old ? "new rows" : "rows"), old > 0 && `${formatFigure(old)} recorded before`, c.state === "waiting" && looks > 0 && `${formatFigure(looks)} to look at`].filter(Boolean).join(", ")}</small></span>
                <Status tone={is.tone}>{is.said}</Status>
                <ChevronDown size={16} aria-hidden />
              </button>
              {/* what is typed in a row stays while its paper is folded */}
              <div hidden={!open}><PaperCard card={c} paper={c.paper} onCard={onCard} onMend={onMend} onTyping={(on) => { setTyping((was) => (on ? [...was, i] : was.filter((x) => x !== i))); if (!on) setTold(false); }} /></div>
            </li>
          );
        })}
      </ul>
      {saving ? <Progress value={saving.done} of={saving.of} label="Recording the papers" /> : (clear.length > 0 || look.length > 0) && <footer>
        {told && <p role="alert">A row of the open paper is being changed. Check it again or leave it, then record.</p>}
        {clear.length > 0 && <Button variant="main" onClick={() => press(clear)}>Record {howMany(clear.length, "clear paper", "clear papers")}, {howMany(rows(clear), "row", "rows")}</Button>}
        {look.length > 0 && <Button onClick={() => press(waits.filter((c) => clear.includes(c) || look.includes(c)))}>{clear.length ? `Record all ${formatFigure(clear.length + look.length)}, also those to look at` : `Record ${howMany(look.length, "paper", "papers")} to look at, ${howMany(rows(look), "row", "rows")}`}</Button>}
      </footer>}
    </section>
  );
}
