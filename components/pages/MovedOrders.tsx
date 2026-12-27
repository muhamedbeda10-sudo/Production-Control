import { formatFigure } from "@/lib/domain/format";
import type { MovedMo } from "@/lib/tracking/recordingLog";

/** The orders whose figures move, before and after. */
export function MovedOrders({ moved }: { moved: readonly MovedMo[] }) {
  if (!moved.length) return <p>No order&apos;s figures move.</p>;
  return (
    <ul className="new-moved">
      {moved.map((m) => (
        <li key={m.mo + m.line}><b>{m.bom || m.mo}{m.bom && <span className="hd-muted"> {m.mo}</span>}</b><span>{m.was.done === m.now.done && m.was.status === m.now.status ? `Its stages move, ${formatFigure(m.now.done)} complete`
          : `${formatFigure(m.was.done)} complete becomes ${formatFigure(m.now.done)}${m.was.status === m.now.status ? "" : `, ${m.was.status || "no state"} becomes ${m.now.status}`}`}</span></li>
      ))}
    </ul>
  );
}
