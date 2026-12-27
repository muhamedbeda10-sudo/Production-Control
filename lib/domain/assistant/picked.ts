// The rows a person picked in a table, as words for the assistant (ADR 0142): each cell under its head, as the page
// shows them. The table draws a long list only where it is in view, so the count comes beside the rows.

import { formatFigure } from "@/lib/domain/format";
import type { PanelKind } from "@/lib/domain/panel";

/** The most rows that go with a question, and the letters of one (askSchema takes no more). */
export const ROWS_MOST = 50, ROW_LETTERS = 500;

export interface PickedCell { head: string; said: string }

const thin = (s: string) => s.replace(/\s+/g, " ").trim();

/** One row in the page's words: "Order: 1042 · Qty: 5"; an empty cell says nothing. */
export function rowSaid(cells: readonly PickedCell[]): string {
  const said = cells.map((c) => ({ head: thin(c.head), said: thin(c.said) })).filter((c) => c.said);
  return [...said.map((c) => (c.head ? `${c.head}: ${c.said}` : c.said)).join(" · ")].slice(0, ROW_LETTERS).join("");
}

const BESIDE: Readonly<Record<PanelKind, string>> = { order: "the order beside it", station: "the station beside it", type: "the type beside it", rows: "the rows beside it", figure: "the figure beside it", machine: "the machine beside it" };
/** What the box says it sees: the page, what is open beside it, and how many rows are picked on it. */
export const seesSaid = (page: string, picked: number, beside?: PanelKind): string => (beside && !picked ? `${page}, ${BESIDE[beside]}` : picked ? `${page}, ${picked === 1 ? "1 row" : `${formatFigure(picked)} rows`} picked` : page);
