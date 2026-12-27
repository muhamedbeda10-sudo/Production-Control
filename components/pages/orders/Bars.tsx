import { formatFigure } from "@/lib/domain/format";

/** What is left of an order, over a bar of what is made. */
export const LeftBar = ({ left, required }: { left: number; required: number }) => (
  <span className="left-bar"><span><b>{formatFigure(left)}</b> of {formatFigure(required)}</span><i aria-hidden><u style={{ inlineSize: `${required > 0 ? Math.max(0, Math.min(100, (1 - left / required) * 100)) : 0}%` }} /></i></span>
);

/** Days late at which the bar is full. */
const LONG_LATE = 45;
export const LateBar = ({ days }: { days: number }) => (
  <span className="long-bar"><i aria-hidden style={{ inlineSize: `${Math.max(6, Math.min(1, days / LONG_LATE) * 54)}px` }} /><b>{formatFigure(days)}</b></span>
);
