"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Maximize2 } from "lucide-react";
import { Button, Failed, Loading, SidePanel, useConfirm } from "hadi-ui";
import type { Thing } from "@/lib/domain/panel";
import type { FigurePanel } from "@/lib/server/panel/figure";
import { useLeave } from "@/components/pages/useLinksAsk";
import { canGoBack, InPanel, panelLeave, readAheadOf, stepLook, usePanelAsk, useSteps } from "./lookStore";
import { FigureBody } from "./FigureBody";
import { MachineBody } from "./MachineBody";
import { LookHost } from "./LookHost";
import { OrderBody } from "./OrderBody";
import { StationBody, TypeBody } from "./StationBody";
import { readAhead, usePanelRead, type PanelFeed } from "./usePanelRead";
import "./panel.css";

const WHAT: Record<Thing["kind"], string> = { order: "Order", station: "Station", type: "Type", rows: "Recorded rows", figure: "Figure", machine: "Machine" };

/** What is open beside the page (ADR 0145): the thing its address leads to, read once and kept; up and down go over the
 *  list it was pressed in; its full page is one press away, at its own address. */
export default function LookPanel({ href, thing, onClose }: { href: string; thing: Thing; onClose: () => void }) {
  const router = useRouter(), [leave, asks] = useLeave(true), [confirm, dialog] = useConfirm(), { data, error, again } = usePanelRead(href), steps = useSteps(href);
  usePanelAsk(useCallback((what: string, go: () => void) => { void confirm({ title: "Leave without saving?", body: `${what} will be lost: it is not saved.`, confirm: "Leave it", danger: true }).then((ok) => { if (ok) go(); }); }, [confirm]));
  const at = steps.findIndex((s) => s.key === thing.key), before = steps[at - 1]?.href, after = steps[at + 1]?.href, close = () => panelLeave(onClose), full = () => panelLeave(() => leave(() => router.push(href)));
  useEffect(() => { for (const next of [after, before]) if (next) readAhead(readAheadOf(next)); }, [after, before]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const on = e.target instanceof Element ? e.target : null, to = e.key === "ArrowUp" ? before : after;
      if (!to || !on?.closest(".hd-panel:has(.thing)") || on.closest("input,select,textarea,[role=combobox],[role=listbox],[role=grid],[role=radiogroup],[contenteditable=true],table") || document.querySelector(".hd-dialog,.hd-float")) return;
      e.preventDefault();
      panelLeave(() => stepLook(to));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [before, after]);

  // Escape closes this panel alone: the page's own one behind it stays as it was left
  const shut = useRef(close);
  useEffect(() => { shut.current = close; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".hd-dialog,.hd-float,.hd-menu,[role=dialog][aria-modal=true]") || (e.target instanceof Element && (e.target.closest("[role=combobox][aria-expanded=true],[role=listbox]") || (e.target.closest(".hd-panel") && !e.target.closest(".thing-host"))))) return;
      e.preventDefault(); e.stopImmediatePropagation();
      shut.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const frame = (title: string, sub: ReactNode, foot: ReactNode, body: ReactNode) => (
    <LookHost><SidePanel panelKey={thing.key} title={title} onClose={close} actions={foot}
      steps={at >= 0 && steps.length > 1 ? { keys: steps.map((s) => s.key), now: thing.key, onGo: (k) => { const to = steps.find((s) => s.key === k); if (to) panelLeave(() => stepLook(to.href)); } } : undefined}
      sub={<>{sub}<span className="thing-full">{canGoBack() && <Button icon={<ArrowLeft size={16} aria-hidden />} onClick={() => panelLeave(() => window.history.back())}>Back</Button>}<Button variant="main" icon={<Maximize2 size={16} aria-hidden />} onClick={full}>Open full page</Button></span></>}>
      <InPanel.Provider value><div className="thing">{dialog}{asks}{body}</div></InPanel.Provider>
    </SidePanel></LookHost>
  );
  if (!data) return frame(WHAT[thing.kind], "", null, error ? <Failed title={error} onRetry={again} /> : <Loading rows={8} />);
  return bodyOf(data, href, frame);
}
type FrameOf = (title: string, sub: ReactNode, foot: ReactNode, body: ReactNode) => ReactNode;
function bodyOf(data: PanelFeed, href: string, frame: FrameOf) {
  switch (data.kind) {
    case "order": return <OrderBody key={data.page.name} feed={data} href={href} frame={frame} />;
    case "station": return <StationBody feed={data} frame={frame} />;
    case "type": return <TypeBody feed={data} frame={frame} />;
    case "machine": return <MachineBody feed={data} frame={frame} />;
    default: return <FigureBody key={href} feed={data satisfies FigurePanel} frame={frame} />;
  }
}
