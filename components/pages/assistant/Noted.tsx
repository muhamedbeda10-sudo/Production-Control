"use client";

import { useRef, useState } from "react";
import { BookmarkCheck, List, Undo2 } from "lucide-react";
import { Dialog, IconButton, useToast } from "hadi-ui";
import type { Noted } from "@/lib/domain/assistant/kept";
import { undoNoted } from "./conversation";
import KeptList from "./KeptList";
import "./noted.css";

// What the assistant remembered or forgot by itself (#1410): a short line under the answer it came with, to be taken back
// at once, and the way to the whole list.

const SAID = { kept: "حفظت عنك", changed: "حدّثت اللي حافظه", removed: "نسيت" } as const;

export default function NotedLines({ ask, noted, last }: { /** The question it stands under. */ ask: number; noted: readonly Noted[]; /** Under the newest answer, where it can still be taken back. */ last: boolean }) {
  const [busy, setBusy] = useState(false), [open, setOpen] = useState(false), list = useRef<HTMLUListElement>(null), toast = useToast();
  const undo = async (at: number) => {
    setBusy(true);
    const why = await undoNoted(ask, at);
    setBusy(false);
    if (why) toast(why); else list.current?.children[at]?.querySelector<HTMLElement>("button:last-of-type")?.focus(); // the button pressed is gone
  };
  return (
    <>
      <ul ref={list} className="new-noted" dir="rtl" lang="ar">{noted.map((n, at) => {
        const of = n.now ?? n.was!;
        return (
          <li key={at} data-undone={n.undone}>
            <BookmarkCheck size={16} aria-hidden />
            <span role="status">
              {n.undone ? "رجعت زي ما كانت" : SAID[n.did]}: <b><bdi>{of.name}</bdi></b>
              {n.now && !n.undone && <small dir="auto">{of.words}</small>}
              {n.out && !n.undone && <small>وشلت الأقدم: <bdi>{n.out.name}</bdi></small>}
            </span>
            {last && !n.undone && <IconButton label={`Undo "${of.name}"`} icon={<Undo2 aria-hidden />} disabled={busy} onClick={() => void undo(at)} />}
            <IconButton label="What it keeps of you" icon={<List aria-hidden />} onClick={() => setOpen(true)} />
          </li>
        );
      })}</ul>
      {open && <Dialog open onClose={() => setOpen(false)} title="What it keeps of you"><KeptList /></Dialog>}
    </>
  );
}
