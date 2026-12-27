"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Maximize2 } from "lucide-react";
import { IconButton } from "hadi-ui";
import { DRAWING_COLORS, drawingPage } from "@/lib/domain/assistant/drawing";
import { drawingPicture } from "./pictures";
import { fileName, TakeFile } from "./TakeFile";
import "./drawing.css";

const PictureView = dynamic(() => import("./PictureView"), { ssr: false });

// A drawing the assistant made (#1384), in a frame of its own: no script runs in it and it fetches nothing. It takes the
// page's colours and letters, again when the look is changed, and stands as high as what is in it.

export default function Drawing({ title, html, rtl }: { title: string; html: string; rtl: boolean }) {
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null), [page, setPage] = useState(""), [tall, setTall] = useState(160), [open, setOpen] = useState(false);
  useEffect(() => {
    const at = box.current!, read = () => {
      const s = getComputedStyle(at), colors = Object.fromEntries(Object.entries(DRAWING_COLORS).map(([k, token]) => [k, s.getPropertyValue(token).trim()]));
      setPage(drawingPage(html, { rtl, colors, font: s.fontFamily, dark: s.colorScheme.includes("dark") }));
    };
    read();
    const seen = new MutationObserver(read), dark = window.matchMedia("(prefers-color-scheme: dark)");
    for (let e: HTMLElement | null = at; e; e = e.parentElement) seen.observe(e, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
    dark.addEventListener("change", read);
    return () => { seen.disconnect(); dark.removeEventListener("change", read); };
  }, [html, rtl]);
  const fit = () => { const d = frame.current?.contentDocument?.documentElement; if (d) setTall(Math.min(4000, Math.max(60, Math.ceil(d.querySelector("body")!.getBoundingClientRect().height)))); };
  useEffect(() => { const seen = new ResizeObserver(fit); seen.observe(box.current!); return () => seen.disconnect(); }, []);
  const get = () => drawingPicture(frame.current!, fileName(title, "png"));
  return <>
    <div className="made-drawing" ref={box}>
      {/* same-origin only so that its height can be read: without allow-scripts nothing in it runs */}
      {page && <iframe ref={frame} title={title} srcDoc={page} sandbox="allow-same-origin" referrerPolicy="no-referrer" onLoad={fit} style={{ blockSize: tall }} />}
      {page && <button type="button" className="made-drawing-open" aria-label={`Open ${title} over the screen`} onClick={() => setOpen(true)} />}
    </div>
    <span className="new-actions"><IconButton label="Open" aria-label={`Open ${title}`} icon={<Maximize2 size={16} aria-hidden />} onClick={() => setOpen(true)} /><TakeFile get={get} sample={["drawing.png", "image/png"]} what={title} /></span>
    {open && <PictureView title={title} get={get} onClose={() => setOpen(false)} />}
  </>;
}
