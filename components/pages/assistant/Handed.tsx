"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { FileText } from "lucide-react";
import { Button, Loading, Notice } from "hadi-ui";
import { ShareView } from "@/components/pages/panel/ShareView";
import { shareOf } from "@/components/pages/panel/shareOf";
import { usePanelRead } from "@/components/pages/panel/usePanelRead";
import { paperKindOf } from "@/components/PaperIcon";
import type { Given } from "@/lib/domain/assistant/answer";
import type { OrderPanel } from "@/lib/server/panel/order";
import DayMade from "./DayMade";
import Drawing from "./Drawing";
import KeptList from "./KeptList";
import MadeFile from "./MadeFile";
import Morning from "./Morning";
import Owed from "./Owed";
import PaperDialog from "./PaperDialog";
import ReportFile from "./ReportFile";
import type { Taken } from "./TakeFile";
import { TakePaper } from "./TakePaper";
import "./handed.css";

// the charts' library comes with the first chart
const Chart = dynamic(() => import("./Chart"), { ssr: false, loading: () => <Loading rows={6} label="Drawing the chart" /> });
const StationMap = dynamic(() => import("./StationMap"), { ssr: false });
const PictureView = dynamic(() => import("./PictureView"), { ssr: false });

// What the app hands over under an answer (#1376): the kept photos of papers, the picture of an order, a report's Excel
// file. The browser takes each from the app; the model only said which.

type Paper = Extract<Given, { kind: "paper" }>;

export default function Handed({ given, papers: pressed, bare }: { given: readonly Given[]; /** Moves when a paper beside it is pressed. */ papers: string; /** On a phone nothing opens a page. */ bare: boolean }) {
  const papers = given.filter((g): g is Paper => g.kind === "paper");
  return (
    <div className="new-handed">
      {papers.length > 0 && <Papers papers={papers} />}
      {given.map((g) => g.kind === "order" ? <OrderPicture key={g.href} href={g.href} title={g.title} /> : g.kind === "report" ? <ReportFile key={g.href} {...g} /> : g.kind === "made" ? <MadeFile key={g.href} {...g} /> : g.kind === "drawing" ? <Drawing key={g.html} {...g} /> : g.kind === "kept" ? <KeptList key="kept" /> : g.kind === "owed" ? <Owed key={`owed ${g.day}`} day={g.day} papers={pressed} /> : g.kind === "chart" ? <Chart key={g.input} {...g} /> : g.kind === "map" ? <StationMap key={`map ${g.day}`} {...g} bare={bare} /> : g.kind === "dayMade" ? <DayMade key={`made ${g.day}`} {...g} /> : g.kind === "morning" ? <Morning key="morning" {...g} /> : null)}
    </div>
  );
}

function Papers({ papers }: { papers: readonly Paper[] }) {
  const [at, setAt] = useState<Paper | null>(null);
  return <>
    <ul className="new-handed-papers">{papers.map((p) => (
      <li key={p.href}><button type="button" onClick={() => setAt(p)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a kept paper, as it was photographed */}
        <span className="new-handed-pic">{paperKindOf(p.name) === "image" ? <img src={p.href} alt="" loading="lazy" data-turn={p.turn || undefined} /> : <FileText aria-hidden />}</span>
        <b dir="auto">{p.title}</b>
      </button><span className="new-handed-foot"><small>{p.note}</small><TakePaper paper={p} /></span></li>
    ))}</ul>
    {at && <PaperDialog paper={at} onClose={() => setAt(null)} />}
  </>;
}

function OrderPicture({ href, title }: { href: string; title: string }) {
  const [open, setOpen] = useState<Taken | null>(null), { data, error, again } = usePanelRead<OrderPanel>(href);
  if (data) return <>
    <ShareView content={shareOf(data)} onOpen={(file, name) => setOpen({ file, name })} />
    {open && <PictureView title={title} get={() => Promise.resolve(open)} onClose={() => setOpen(null)} />}
  </>;
  return error ? <Notice tone="danger">{error} <Button onClick={again}>Try again</Button></Notice> : <Loading rows={5} />;
}
