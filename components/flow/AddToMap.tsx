"use client";

import { useEffect, useState } from "react";
import { MapChangeModal } from "@/components/report/PartsMaps";
import { Modal } from "@/components/Modal";
import { readPartsMap } from "@/app/tracker/partsMapActions";
import type { PartsMapView } from "@/lib/server/partsMap";
import { missingPartOf } from "@/lib/tracking/logReview";
import type { LogEntry } from "@/lib/tracking/recordingLog";

/** "Add to the map" on a recorded row (#1257): the parts map's own form for a new line, filled with the part the paper
 *  wrote and the name other maps give its number. */
export function AddToMap({ row, onClose, onSaved }: { row: LogEntry; onClose: () => void; onSaved: () => void }) {
  const [view, setView] = useState<PartsMapView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void readPartsMap({ line: row.line, model: row.bom }).catch(() => ({ ok: false as const, error: "The parts map could not be read: try again." }))
      .then((r) => { if (r.ok) setView(r.data); else setError(r.error); });
  }, [row]);
  if (!view) return <Modal title={`Add to ${row.bom}`} onClose={onClose}><p role="status" className={error ? "text-bad-fg" : "text-muted"}>{error || "Reading the map"}</p></Modal>;
  const partNo = (row.review ?? []).map(missingPartOf).find((n) => n !== null) ?? null;
  // "7 Supporting rod angle ribs · 9 …": the name after its number
  const name = (row.partsName ?? "").split(" · ").find((x) => x.startsWith(`${partNo} `))?.slice(String(partNo).length + 1) ?? "";
  return <MapChangeModal line={row.line} model={row.bom} parts={view.parts} change={{ kind: "add", initial: { component: row.part, partNo, name } }} onClose={onClose} onSaved={onSaved} />;
}
