"use client";

import { useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Maximize2 } from "lucide-react";
import { IconButton } from "hadi-ui";
import { partPicture } from "./pictures";
import { fileName, TakeFile } from "./TakeFile";
import "./shown.css";

const PictureView = dynamic(() => import("./PictureView"), { ssr: false });

/** A drawing of the app's own in the chat (#1419): its title, the ways to open and take it as a picture, and the drawing. */
export function Shown({ title, children }: { title: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false), get = () => partPicture(box.current!, title, fileName(title, "png"));
  return (
    <section className="new-shown" aria-label={title}>
      <header><b dir="auto">{title}</b><span className="new-actions"><IconButton label="Open" aria-label={`Open ${title}`} icon={<Maximize2 size={16} aria-hidden />} onClick={() => setOpen(true)} /><TakeFile get={get} sample={["chart.png", "image/png"]} what={title} /></span></header>
      <div ref={box}>{children}</div>
      {open && <PictureView title={title} get={get} onClose={() => setOpen(false)} />}
    </section>
  );
}
