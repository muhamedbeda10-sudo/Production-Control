import { lineColor } from "@/components/pages/report/look";
import { formatFigure, formatPercent } from "@/lib/domain/format";

const fillOf = (line?: string) => (line ? { background: lineColor(line) } : {});

/** What is left of an order, over a bar of what is made. */
export const LeftBar = ({ left, required, line }: { left: number; required: number; /** Fills in its line's colour. */ line?: string }) => (
  <span className="left-bar"><span><b>{formatFigure(left)}</b> of {formatFigure(required)}</span><i aria-hidden><u style={{ inlineSize: `${required > 0 ? Math.max(0, Math.min(100, (1 - left / required) * 100)) : 0}%`, ...fillOf(line) }} /></i></span>
);

/** A share, over a bar of it. */
export const ShareBar = ({ share, line, says }: { share: number; line?: string; /** Words after the figure. */ says?: string }) => (
  <span className="left-bar"><span><b>{formatPercent(share)}</b>{says && ` ${says}`}</span><i aria-hidden><u style={{ inlineSize: `${Math.max(0, Math.min(1, share)) * 100}%`, ...fillOf(line) }} /></i></span>
);

/** Days late at which the bar is full. */
const LONG_LATE = 45;
export const LateBar = ({ days, full = LONG_LATE }: { days: number; /** Where the bar is full. */ full?: number }) => (
  <span className="long-bar"><i aria-hidden style={{ inlineSize: `${Math.max(6, Math.min(1, days / full) * 54)}px` }} /><b>{formatFigure(days)}</b></span>
);
