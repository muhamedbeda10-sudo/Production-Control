import { formatFigure } from "@/lib/domain/format";
import { segmentWord, type BoardCell } from "@/lib/domain/orderBoard";

/** One component of an order: how many are done of its need, and a bar with a piece for each stage. The piece that holds
 *  the order back is shaded. */
export function StageBar({ cell }: { cell: BoardCell | undefined }) {
  if (!cell) return <span className="hd-muted" title="Not on this order">–</span>;
  if (cell.need <= 0) return <span className="hd-muted" title="Bought outside: nothing to make here">Outside</span>;
  const words = cell.segments.map((s) => `${segmentWord(s.stage)} ${formatFigure(s.done)}`).join(", ");
  return (
    <span className="new-stages" data-holds={cell.holds ? "" : undefined} title={`${words}, of ${formatFigure(cell.need)}`}>
      <span><b>{formatFigure(cell.done)}</b>/{formatFigure(cell.need)}</span>
      <span aria-hidden>{cell.segments.map((s) => <i key={s.stage} style={{ "--done": `${Math.round((s.done / cell.need) * 100)}%` } as React.CSSProperties} />)}</span>
      <span className="hd-sr">{words}{cell.holds ? ". This holds the order" : ""}</span>
    </span>
  );
}
