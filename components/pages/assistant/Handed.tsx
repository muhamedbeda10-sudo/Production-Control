"use client";

import { useState } from "react";
import { Download, FileText, Sheet } from "lucide-react";
import { Button, Loading, Notice, useToast } from "hadi-ui";
import { downloadMade } from "@/components/downloadXlsx";
import { ShareView } from "@/components/pages/panel/ShareView";
import { shareOf } from "@/components/pages/panel/shareOf";
import { usePanelRead } from "@/components/pages/panel/usePanelRead";
import { paperKindOf } from "@/components/PaperIcon";
import type { Given } from "@/lib/domain/assistant/answer";
import type { OrderPanel } from "@/lib/server/panel/order";
import KeptList from "./KeptList";
import PaperDialog from "./PaperDialog";
import "./handed.css";

// What the app hands over under an answer (#1376): the kept photos of papers, the picture of an order, a report's Excel
// file. The browser takes each from the app; the model only said which.

type Paper = Extract<Given, { kind: "paper" }>;

export default function Handed({ given }: { given: readonly Given[] }) {
  const papers = given.filter((g): g is Paper => g.kind === "paper");
  return (
    <div className="new-handed">
      {papers.length > 0 && <Papers papers={papers} />}
      {given.map((g) => g.kind === "order" ? <OrderPicture key={g.href} href={g.href} /> : g.kind === "report" ? <ReportFile key={g.href} {...g} /> : g.kind === "kept" ? <KeptList key="kept" /> : null)}
    </div>
  );
}

function Papers({ papers }: { papers: readonly Paper[] }) {
  const [at, setAt] = useState<Paper | null>(null);
  return <>
    <ul className="new-handed-papers">{papers.map((p) => (
      <li key={p.href}><button type="button" onClick={() => setAt(p)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a kept paper, as it was photographed */}
        <span className="new-handed-pic">{paperKindOf(p.name) === "image" ? <img src={p.href} alt="" loading="lazy" style={p.turn ? { rotate: `${p.turn}deg` } : undefined} /> : <FileText aria-hidden />}</span>
        <b dir="auto">{p.title}</b><small>{p.note}</small>
      </button></li>
    ))}</ul>
    {at && <PaperDialog paper={at} onClose={() => setAt(null)} />}
  </>;
}

function OrderPicture({ href }: { href: string }) {
  const { data, error, again } = usePanelRead<OrderPanel>(href);
  if (data) return <ShareView content={shareOf(data)} />;
  return error ? <Notice tone="danger">{error} <Button onClick={again}>Try again</Button></Notice> : <Loading rows={5} />;
}

function ReportFile({ href, title, note }: Extract<Given, { kind: "report" }>) {
  const [busy, setBusy] = useState(false), toast = useToast();
  const get = async () => { setBusy(true); const why = await downloadMade(href); setBusy(false); if (why) toast(why); };
  return (
    <div className="new-handed-file">
      <Sheet aria-hidden />
      <span><b dir="auto">{title}</b><small>{note ? `${note}, Excel` : "Excel"}</small></span>
      <Button variant="main" icon={<Download size={16} aria-hidden />} busy={busy} onClick={() => void get()}>Download</Button>
    </div>
  );
}
