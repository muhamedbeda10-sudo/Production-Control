"use client";

import { Dialog } from "hadi-ui";
import { Photo } from "@/components/pages/records/Photo";
import { TakePaper } from "./TakePaper";

export interface PaperOpen { href: string; name: string; title: string; note: string; turn: number }

/** A paper opened in the chat itself: the photo to zoom and move, a PDF, or a sheet, to be downloaded or sent. */
export default function PaperDialog({ paper, onClose }: { paper: PaperOpen; onClose: () => void }) {
  return (
    <Dialog open wide onClose={onClose} title={paper.title} actions={<TakePaper paper={paper} />}>
      {paper.note && <p>{paper.note}</p>}
      <Photo recording={0} keepTurn={false} set={{ files: [{ name: paper.name, url: paper.href, size: 0, turn: paper.turn as 0 | 90 | 180 | 270 }] }} />
    </Dialog>
  );
}
