"use client";

import { SidePanel } from "hadi-ui";
import { RowHistory } from "@/components/pages/records/RowHistory";
import type { MapRowView } from "@/lib/server/partsMap";
import { mapLineWords } from "./tableWords";

/** Who changed a line of a parts map, in the side panel of the page the map stands on. */
export function MapLineHistory({ row, model, onClose }: { row: MapRowView; model?: string | null; onClose: () => void }) {
  return <SidePanel panelKey={`line${row.id}`} title={mapLineWords(row)} sub={model} onClose={onClose}><RowHistory query={`table=TrackRow&id=${row.id}`} label={mapLineWords(row)} /></SidePanel>;
}
