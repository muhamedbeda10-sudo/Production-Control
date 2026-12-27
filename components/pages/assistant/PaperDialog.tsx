"use client";

import { useState, useSyncExternalStore } from "react";
import { Share2 } from "lucide-react";
import { Button, Dialog, useToast } from "hadi-ui";
import { Photo } from "@/components/pages/records/Photo";
import { paperKindOf } from "@/components/PaperIcon";
import { canSend, sendFile } from "@/components/shareFile";

export interface PaperOpen { href: string; name: string; title: string; note: string; turn: number }
const never = () => () => undefined;

/** A paper opened in the chat itself: the photo to zoom and move, a PDF, or a sheet, with the device's own Send. */
export default function PaperDialog({ paper, onClose }: { paper: PaperOpen; onClose: () => void }) {
  const [busy, setBusy] = useState(false), toast = useToast(), photo = paperKindOf(paper.name) === "image";
  const sends = useSyncExternalStore(never, () => canSend("paper.jpg", "image/jpeg"), () => false);
  const send = async () => {
    setBusy(true);
    const file = await fetch(paper.href).then((r) => (r.ok ? r.blob() : null), () => null), why = file ? await sendFile(file, paper.name) : "The photo did not come. Check your connection and try again.";
    setBusy(false);
    if (why) toast(why);
  };
  return (
    <Dialog open wide onClose={onClose} title={paper.title} actions={sends && photo ? <Button icon={<Share2 size={16} aria-hidden />} busy={busy} onClick={() => void send()}>Send it</Button> : undefined}>
      {paper.note && <p>{paper.note}</p>}
      <Photo recording={0} keepTurn={false} set={{ files: [{ name: paper.name, url: paper.href, size: 0, turn: paper.turn as 0 | 90 | 180 | 270 }] }} />
    </Dialog>
  );
}
