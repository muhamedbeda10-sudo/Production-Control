import { Status } from "hadi-ui";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { componentName } from "@/lib/domain/componentName";
import { endSays } from "@/lib/domain/orderEnd";
import { sameComponent } from "@/lib/domain/orderList";
import { itemLabel } from "@/lib/domain/orderBoard";
import { isPaintExempt, type Item } from "@/lib/domain/constants";
import type { CellReality, PaceStep, RowReality, WhyNone } from "@/lib/domain/weekReality";

// The weekly sheet beside what the plant really does (ADR 0144): the day its order is expected finished and what
// of the line is finished by the week's end. Words and cells only; the figures are lib/tracking/weekReality.ts's.

/** A station in words: the core frame's last one is its shot blast. */
export const stepWord = (item: Item, step: PaceStep) => (step === "Painting" && isPaintExempt(item) ? "blasting" : step.toLowerCase());
/** What fits of a row or of one component, in words. */
const NONE_SAYS: Record<WhyNone, string> = { papers: "Too few papers to say", made: "The sheet still asks for it", noPart: "Its order does not list this part", noPlan: "On no month plan" };
const fitWords = (x: { left: number; fits: number | null; why: WhyNone | null }) => (x.fits === null ? NONE_SAYS[x.why ?? "papers"] : x.fits >= x.left ? "Fits" : x.fits === 0 ? "Does not fit" : `${formatFigure(x.fits)} of ${formatFigure(x.left)} fit`);
/** The component that holds a row back: the one with the most that does not fit. */
function holdOf(r: RowReality): { item: Item; c: CellReality } | null {
  const short = (Object.entries(r.items) as [Item, CellReality][]).filter(([, c]) => c.fits !== null && c.fits < c.left).sort(([, a], [, b]) => b.left - b.fits! - (a.left - a.fits!));
  return short.length ? { item: short[0][0], c: short[0][1] } : null;
}

/** A row's order: the day it is expected finished, what of the row is finished this week, and what holds it. */
export function Ending({ r, until, waiting }: { r: RowReality | undefined; until: string | undefined; /** Its figures are still being read. */ waiting: boolean }) {
  if (!r) return <span className="hd-muted">{waiting ? "Reading" : "–"}</span>;
  const hold = holdOf(r), waits = waitsOn(r, until);
  return (
    <span className="new-two">
      <b>{!r.end && r.why === "made" ? "Already made" : !r.end && (r.why === "noPlan" || r.why === "noPart") ? "No day" : endSays(r.end)}</b>
      {r.fits === null ? <span className="hd-muted">{fitWords(r)}</span> : <Status tone={r.fits >= r.left ? "success" : "warning"}>{fitWords(r)}</Status>}
      {hold ? <span className="hd-muted">{itemLabel(hold.item)}, {stepWord(hold.item, hold.c.step)} full</span> : waits && <span className="hd-muted">Then waits for its {waits}</span>}
    </span>
  );
}
/** The component the order waits for after this week's are finished: one the sheet does not ask for. */
function waitsOn(r: RowReality, until: string | undefined): string | null {
  if (!until || !r.end || r.fits === null || r.fits < r.left) return null;
  const last = r.end.day && r.end.day > until ? r.end.component : null, own = (Object.keys(r.items) as Item[]).map(itemLabel);
  // the one with no known day first: that is why the order's own day is not known
  const of = [...r.end.unknown.map((u) => u.component), ...(last ? [last] : [])].find((c) => !own.some((i) => sameComponent(i, c)));
  return of ? componentName(of).toLowerCase() : null;
}

/** One component's two facts, for the press that opens its stations. */
export const cellFacts = (item: Item, c: CellReality | undefined, until: string | undefined) => (c ? [{ label: "Expected finish", value: c.finish ? formatDayShort(c.finish) : "Not known yet" }, { label: `By ${until ? formatDayShort(until) : "the week's end"}`, value: `${fitWords(c)}${c.fits !== null && c.fits < c.left ? `, ${stepWord(item, c.step)} is full` : ""}` }] : []);
/** The same two as a sheet's columns. */
export const realitySheet = (r: RowReality | undefined, until: string) => ({ "Order's expected finish": r ? endSays(r.end) : "", [`Fits by ${formatDayShort(until)}`]: r ? r.fits ?? NONE_SAYS[r.why ?? "papers"] : "", "Does not fit": r && r.fits !== null ? r.left - r.fits : "" });
