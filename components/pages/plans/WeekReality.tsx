import { Status } from "hadi-ui";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { itemLabel } from "@/lib/domain/orderBoard";
import { isPaintExempt, type Item } from "@/lib/domain/constants";
import type { CellReality, PaceStep, RowReality, WeekReality } from "@/lib/domain/weekReality";

// The weekly sheet beside what the plant really does (ADR 0144): the day a line is likely to leave and whether it fits by
// the week's end. Words and cells only; the figures are lib/tracking/weekReality.ts's.

const units = (n: number) => `${formatFigure(n)} component${n === 1 ? "" : "s"}`;
/** A station in words: the core frame's last one is its shot blast. */
const stepWord = (item: Item, step: PaceStep) => (step === "Painting" && isPaintExempt(item) ? "blasting" : step.toLowerCase());
/** The full stations named in the sentence; the rest is in the rows. */
const NAMED = 2;

/** What the week comes to at the pace, and how far its days run from the days things leave. */
export function RealitySays({ r }: { r: WeekReality }) {
  if (!r.left) return null;
  const known = r.left - r.unknown, short = known - r.fits, full = r.over.slice(0, NAMED);
  return (
    <span>
      <b>{known === 0 ? "The stations have no pace yet to say what fits." : short === 0 ? `All ${units(known)} left fit by ${formatDayShort(r.until)}.` : `${formatFigure(r.fits)} of the ${units(known)} left fit by ${formatDayShort(r.until)}, ${formatFigure(short)} do not.`}</b>
      {full.length > 0 && ` Full first: ${full.map((o) => `${stepWord(o.item, o.step)} of the ${itemLabel(o.item).toLowerCase()} (${formatFigure(o.units)})`).join(", ")}.`}
      {r.unknown > 0 && known > 0 && ` ${units(r.unknown)} wait for a station with no pace.`}
      {r.delay.days !== null && r.delay.days > 0 && ` Things leave about ${formatFigure(r.delay.days)} day${r.delay.days === 1 ? "" : "s"} after the sheet's day.`}
    </span>
  );
}

/** What fits of a row or of one component, in words. */
const fitWords = (x: { left: number; fits: number | null }) => (x.fits === null ? "No pace to say" : x.fits >= x.left ? "Fits" : x.fits === 0 ? "Does not fit" : `${formatFigure(x.fits)} of ${formatFigure(x.left)} fit`);
/** The component that holds a row back: the one with the most that does not fit. */
function holdOf(r: RowReality): { item: Item; c: CellReality } | null {
  const short = (Object.entries(r.items) as [Item, CellReality][]).filter(([, c]) => c.fits !== null && c.fits < c.left).sort(([, a], [, b]) => b.left - b.fits! - (a.left - a.fits!));
  return short.length ? { item: short[0][0], c: short[0][1] } : null;
}

/** A row's likely day out, whether it fits, and what holds it when it does not. */
export function Likely({ r, waiting }: { r: RowReality | undefined; /** Its figures are still being read. */ waiting: boolean }) {
  if (!r) return <span className="hd-muted">{waiting ? "Reading" : "–"}</span>;
  const hold = holdOf(r);
  return (
    <span className="new-two">
      <b>{r.leaves ? formatDayShort(r.leaves) : "–"}</b>
      {r.fits === null ? <span className="hd-muted">{fitWords(r)}</span> : <Status tone={r.fits >= r.left ? "success" : "warning"}>{fitWords(r)}</Status>}
      {hold && <span className="hd-muted">{itemLabel(hold.item)}, {stepWord(hold.item, hold.c.step)} full</span>}
    </span>
  );
}

/** One component's two facts, for the press that opens its stations. */
export const cellFacts = (item: Item, c: CellReality | undefined, until: string | undefined) => (c ? [{ label: "Likely out", value: c.leaves ? formatDayShort(c.leaves) : "–" }, { label: `By ${until ? formatDayShort(until) : "the week's end"}`, value: `${fitWords(c)}${c.fits !== null && c.fits < c.left ? `, ${stepWord(item, c.step)} is full` : ""}` }] : []);
/** The same two as a sheet's columns. */
export const realitySheet = (r: RowReality | undefined, until: string) => ({ "Likely out": r?.leaves ?? "", [`Fits by ${formatDayShort(until)}`]: r ? r.fits ?? "No pace" : "", "Does not fit": r && r.fits !== null ? r.left - r.fits : "" });
