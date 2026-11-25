// The daily report's lines as the popup shows them (components/DailyLines.tsx):
// one card per order — the MO written once, with its BOM and plan quantity —
// over a small table of its components (or parts) against the stages, the
// pieces in the cells. The lines themselves stay as they were read
// (lib/domain/dailySheet.ts) and are saved one by one as before
// (app/tracker/sheetActions.ts); this is only how they are laid out, and what
// a typed cell does to them. Pure (lib/domain/dailyGroups.test.ts).

/** Where a line sits: its order's card and its row in the card's table — set
 *  once, when the report is read, so a card stays put while its MO is retyped. */
export interface Placed { gid: string; rid: string }

const SEP = "\u001f";
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();

/** A line's card: the sheet it was read from and the MO as the report writes it. */
export const dailyGid = (r: { sheet: string; mo: string }) => `${r.sheet}${SEP}${norm(r.mo)}`;

/** Each line with its card and its row: the lines of one MO on one sheet share
 *  a card; those of one of its report rows and one band (a component, a part)
 *  share a row. Two lines that would land in the same cell (the same row, band
 *  and stage read twice) get rows of their own — nothing is drawn over. */
export function placeDaily<L extends { sheet: string; rowNum: number; mo: string }>(lines: readonly L[], bandOf: (l: L) => string, colOf: (l: L) => string): (L & Placed)[] {
  const taken = new Set<string>();
  return lines.map((l) => {
    const gid = dailyGid(l);
    const base = `${gid}${SEP}${l.rowNum}${SEP}${norm(bandOf(l))}`;
    let rid = base;
    for (let n = 2; taken.has(`${rid}${SEP}${colOf(l)}`); n++) rid = `${base}${SEP}${n}`;
    taken.add(`${rid}${SEP}${colOf(l)}`);
    return { ...l, gid, rid };
  });
}

export interface DailyGroupRow<L> { id: string; lines: L[] }
export interface DailyGroup<L> { id: string; rows: DailyGroupRow<L>[]; lines: L[] }

/** The cards, in the order the report gives their first line; each card's rows likewise. */
export function dailyGroups<L extends Placed>(lines: readonly L[]): DailyGroup<L>[] {
  const groups = new Map<string, DailyGroup<L>>();
  const rows = new Map<string, DailyGroupRow<L>>();
  for (const l of lines) {
    let g = groups.get(l.gid);
    if (!g) groups.set(l.gid, (g = { id: l.gid, rows: [], lines: [] }));
    let r = rows.get(l.rid);
    if (!r) { rows.set(l.rid, (r = { id: l.rid, lines: [] })); g.rows.push(r); }
    r.lines.push(l);
    g.lines.push(l);
  }
  return [...groups.values()];
}

/** What a line carries in the popup besides what was read. */
export interface LineMark { saved?: boolean; error?: string; off?: boolean }

/** Pieces typed in a cell that holds a line: the line takes them; an emptied
 *  cell leaves the line out (typing again brings it back). A saved line is not touched. */
export function retypeLine<L extends LineMark & { qty: number }>(line: L, qty: number): L {
  if (line.saved) return line;
  const n = Number.isFinite(qty) ? Math.max(0, Math.trunc(qty)) : 0;
  return { ...line, qty: n, off: n === 0, error: undefined };
}

/** A card or a row left out, or kept again: its unsaved lines — an emptied cell stays empty. */
export function setOff<L extends LineMark & { qty: number }>(line: L, off: boolean): L {
  if (line.saved || (!off && line.qty <= 0)) return line;
  return { ...line, off, error: undefined };
}

/** A card's or a row's lines that are still to be saved. */
export const liveLines = <L extends LineMark>(lines: readonly L[]) => lines.filter((l) => !l.saved && !l.off);

/** Left out as a whole: nothing saved, nothing still to save, and something that was read. */
export const isLeftOut = <L extends LineMark & { qty: number }>(lines: readonly L[]) =>
  lines.length > 0 && lines.every((l) => !l.saved && l.off) && lines.some((l) => l.qty > 0);

/** The reasons lines cannot be saved, each said once with how many lines it holds back — the most lines first. */
export function issueSummary<L>(lines: readonly L[], issueOf: (l: L) => string | null | undefined): { text: string; n: number }[] {
  const by = new Map<string, number>();
  for (const l of lines) {
    const t = issueOf(l);
    if (t) by.set(t, (by.get(t) ?? 0) + 1);
  }
  return [...by.entries()].map(([text, n]) => ({ text, n })).sort((a, b) => b.n - a.n);
}

/** The cards with a line that cannot be saved as it stands — the ones shown first, to fix. */
export function stuckGids<L extends LineMark & Placed>(lines: readonly L[], issueOf: (l: L) => string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const l of liveLines(lines)) if (l.error ?? issueOf(l)) out.add(l.gid);
  return out;
}
