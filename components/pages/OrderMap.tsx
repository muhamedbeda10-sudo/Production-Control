"use client";

import { useState } from "react";
import { LinkMap, Link, type MapPiece } from "hadi-ui";
import type { OrderMap as Drawn } from "@/lib/tracking/orderMap";

/** What the order hangs on, drawn (#1318). A piece pressed says under the drawing what its component still needs. */
export default function OrderMap({ map, says, stations }: { map: Drawn; /** What a component needs, by its key. */ says: Record<string, string>; /** The orders by station. */ stations: string }) {
  const [open, setOpen] = useState<string | null>(null), picked = map.pieces.find((p) => p.id === open);
  const pieces = map.pieces.map((p): MapPiece => ({ id: p.id, column: p.column, tone: p.tone, holds: p.holds, worst: p.worst, face: <span className="new-two"><b>{p.name}</b><span className="hd-muted">{p.under}</span></span> }));
  const words = picked && (picked.of ? <><b>{picked.name}.</b> {says[picked.of]}.</> : picked.column === 0 ? <><b>{picked.name}</b> {picked.under}. <Link href={stations}>All that waits by station</Link></> : null);
  return (
    <LinkMap title={map.title} columns={[{ name: "The station", wide: 145 }, { name: "The missing part", wide: 135 }, { name: "The component", wide: 150 }, { name: "The order", wide: 165 }]} pieces={pieces} ties={map.ties} open={open} onOpen={(id) => setOpen(id === open ? null : id)}
      legend={[{ tone: "danger", name: "Holds it the most" }, { tone: "warning", name: "Holds it too" }, { tone: "success", name: "Finished" }]}
      detail={words ?? undefined} note={words ?? "Press a piece for what it still needs."} />
  );
}
