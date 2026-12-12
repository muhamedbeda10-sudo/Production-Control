import Link from "next/link";
import { partsMapHref } from "@/lib/domain/links";
import { formatDate } from "@/lib/domain/format";
import type { Item } from "@/lib/domain/constants";
import { formatFigure, formatQty } from "@/lib/domain/format";
import { partsMapKey } from "@/lib/domain/trackerSummary";
import { IconTag } from "@/components/Badge";

/** The transformers' Delivered, and with it Finished, Completed and "Hide finished", go by the MTR alone (audit LOG-6):
 *  the screens that show them say up to which day the MTR has deliveries, so a status that stands still after it is
 *  not read as today's. Amber when the papers go on past it, or when the figures shown stop before it (`countedTo`: the
 *  day the figures count to, SCR-2: a day picked on the Dashboard, a delivery after today). */
export function MtrNote({ mtrTo, papersTo, countedTo }: { mtrTo: string | null; papersTo?: string | null; countedTo?: string | null }) {
  if (!mtrTo) return null;
  const behind = !!papersTo && mtrTo < papersTo, cut = !!countedTo && countedTo < mtrTo;
  return (
    <span className={behind || cut ? "text-warn-fg" : "text-muted"} title="Delivered comes from the MTR only: an order is Finished once every component is delivered">
      Transformers: deliveries recorded up to <b className="tabnum">{formatDate(mtrTo)}</b> (MTR)
      {cut ? <>: those after <b className="tabnum">{formatDate(countedTo)}</b> are not counted here</> : behind ? ": Delivered, Finished and Completed stand still after it" : ""}
    </span>
  );
}

/** The shot blasting no order could take (more than its orders have welded, its orders finished, its FG not on the
 *  plan), per item (audit LOG-7): shown, never dropped. */
export function UnplacedShotNote({ unplaced }: { unplaced: Partial<Record<Item, number>> | null | undefined }) {
  const items = Object.entries(unplaced ?? {}).filter(([, q]) => (q ?? 0) > 0);
  if (!items.length) return null;
  return (
    <span className="text-muted" title="Shot blasting is placed on the orders of its FG up to each order's quantity; the rest of the papers' pieces is counted here">
      Shot blast on no order: {items.map(([it, q]) => `${it} ${formatQty(q ?? 0)}`).join(" · ")} pcs (more than its orders take, or they are finished)
    </span>
  );
}

/** How many of the orders listed have a BoM with no Parts Map (their Parts # papers make no units, #403), and a switch that shows
 *  them alone; the BoMs are seeded and saved on Admin › Planning library › Parts maps (ADR 0043). */
export function NoPartsMapNote({ rows, only, toggle }: { rows: readonly { bom: string }[]; only: boolean; toggle: () => void }) {
  if (!rows.length && !only) return null;
  const boms = new Set(rows.map((r) => partsMapKey(r.bom))).size;
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 font-semibold text-warn-fg">
      <IconTag kind="notLinked" label="No parts map" />
      {formatFigure(rows.length)} of the orders listed ({formatFigure(boms)} BoM{boms === 1 ? "" : "s"}) {rows.length === 1 ? "has" : "have"} no parts map: their Parts # papers make no units.
      <button type="button" className="no-print underline" aria-pressed={only} onClick={toggle}>{only ? "Show all orders" : "Show them"}</button>
      <Link className="no-print underline" href={partsMapHref("TR")}>Open the parts maps</Link>
    </span>
  );
}
