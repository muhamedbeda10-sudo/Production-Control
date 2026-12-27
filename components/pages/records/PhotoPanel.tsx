"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { CheckCheck, SkipForward } from "lucide-react";
import { Button, IconButton, Link, SidePanel } from "hadi-ui";
import { formatDateTime } from "@/lib/domain/format";
import { nextToReview, type Reviewed } from "@/lib/tracking/logReview";
import { Photo, photoBy, photoShort, type Band, type PhotoSet } from "./Photo";
import { useViewHref } from "./RecordsViews";
import type { LogEntry } from "@/lib/tracking/recordingLog";

const PaperFacts = dynamic(() => import("@/components/pages/panel/PaperFacts").then((m) => m.PaperFacts), { ssr: false });

/** The photo open beside the rows: what is done on it on top, its review mark, the photo before it and the next one not
 *  reviewed, and the way to its attendance and its stops. */
export function PhotoPanel({ id, set, band, order, reviewed, canFix, onMark, onOpen, onClose, above, more, rows }: {
  id: number; set: PhotoSet; band: Band; order: number[]; reviewed: Record<number, Reviewed | undefined>; canFix: boolean;
  onMark: (id: number, on: boolean) => void; onOpen: (id: number) => void; onClose: () => void; above?: ReactNode;
  /** how many attendance rows and stops of the day are on it */ more?: { att: number; stops: number }; /** its production rows, the voided aside: what it added up to is drawn under it */ rows?: readonly LogEntry[];
}) {
  const href = useViewHref(), mark = reviewed[id], next = nextToReview(order.map((x) => ({ id: x })), reviewed, id);
  return (
    <SidePanel quiet panelKey={String(id)} steps={order.length > 1 && order.includes(id) ? { keys: order.map(String), now: String(id), onGo: (k) => onOpen(Number(k)) } : undefined} title={photoShort(set.files[0]?.name) || "Typed, no photo"} sub={photoBy(set)} onClose={onClose} actions={<>
      {next && <IconButton label="The next photo not reviewed (N)" icon={<SkipForward size={16} aria-hidden />} onClick={() => onOpen(next.id)} />}
      {canFix && <Button icon={<CheckCheck size={16} aria-hidden />} aria-pressed={!!mark} title={mark ? `Reviewed by ${mark.by ?? "someone"}, ${formatDateTime(mark.at)}: press to take the mark off` : "Every row of this photo is right (R)"} onClick={() => onMark(id, !mark)}>{mark ? "Reviewed" : "Mark reviewed"}</Button>}
    </>}>
      {above}
      {!!(more?.att || more?.stops) && <p className="hd-muted">Also on it: {[more.att && <Link key="a" href={href("attendance", { paper: String(id) })}>{more.att} attendance {more.att === 1 ? "row" : "rows"}</Link>, more.stops && <Link key="s" href={href("stops", { paper: String(id) })}>{more.stops} {more.stops === 1 ? "stop" : "stops"}</Link>].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ", "}{x}</span>)}</p>}
      <Photo key={id} recording={id} set={set} band={band} keepTurn={canFix} />
      {rows && <PaperFacts rows={rows} />}
    </SidePanel>
  );
}
