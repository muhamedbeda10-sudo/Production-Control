"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Copy, Image as ImageIcon } from "lucide-react";
import { Button, Dialog, Loading, useToast } from "hadi-ui";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { AskRow } from "@/lib/server/deptAsks";

const ShareView = dynamic(() => import("@/components/pages/panel/ShareView").then((m) => m.ShareView), { ssr: false, loading: () => <Loading rows={4} /> });

/** What is passed on of a request: its words, and what the picture draws. */
export type ToSend = Pick<AskRow, "message" | "to" | "what" | "qty" | "mo" | "bom" | "due"> & { /** The day it is passed on. */ day: string; /** The last papers its figures count. */ papersTo: string | null; done: number | null; need: number | null };

/** A request to pass on: its words to copy, or a picture of it. The app sends nothing itself. */
export function AskSend({ of, saved, onClose }: { of: ToSend; /** It was kept a moment ago. */ saved?: boolean; onClose: () => void }) {
  const [picture, setPicture] = useState(false), toast = useToast();
  const copy = async () => {
    try { await navigator.clipboard.writeText(of.message); toast("Copied. Paste it in the message."); }
    catch { toast("This browser did not copy. Pick the words and copy them by hand."); }
  };
  const about = [of.bom && `BoM ${of.bom}`, of.mo && `Order ${of.mo}`, of.done !== null && of.need !== null && `Done so far: ${formatFigure(of.done)} of ${formatFigure(of.need)}`].filter((x): x is string => !!x);
  return (
    <Dialog open wide={picture} onClose={onClose} title={saved ? "Kept. Now pass it on" : "Pass it on"}
      actions={<><Button onClick={onClose}>Close</Button><Button icon={<ImageIcon size={16} aria-hidden />} aria-pressed={picture} onClick={() => setPicture((x) => !x)}>Picture</Button><Button variant="main" icon={<Copy size={16} aria-hidden />} onClick={() => void copy()}>Copy the words</Button></>}>
      <div className="ask-send">
        <p className="ask-words" dir="auto">{of.message}</p>
        {picture && <ShareView content={{ to: of.to || null, day: of.day, papersTo: of.papersTo ?? undefined, title: `Needed by the end of ${formatDayShort(of.due)}`, big: of.qty === null ? null : { n: of.qty, words: of.what.replace(/^[\d,]+ /, "") }, about: of.qty === null ? [of.what, ...about] : about, late: null, due: null, columns: [], rows: [] }} />}
        <p className="hd-muted">{of.qty === null ? "It waits under Asked for until you say it is done." : "It closes by itself once the papers show it."}</p>
      </div>
    </Dialog>
  );
}
