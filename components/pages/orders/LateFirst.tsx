"use client";

import { useState, type ReactNode } from "react";
import { Copy } from "lucide-react";
import { Badge, Button, Link, useToast } from "hadi-ui";
import { LineSign, PartSign, partDrawing } from "@/components/pages/PartSign";
import { askTitle, byStation, callsMessage, CALL_STATION, firstOf, restSays } from "@/lib/domain/callWords";
import { formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import type { CallGroup, CallRow, CallTo } from "@/lib/domain/orderCalls";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { MovedOf } from "./useMoved";

/** The late orders as Orders opens on them (#1463): the stations with how many wait at each, then the picked one's orders,
 *  the longest late first, each with the one thing to ask for. */
export function LateFirst({ groups, at, onAt, d, moved, action, foot }: { groups: CallGroup[]; at: CallGroup; onAt: (to: CallTo) => void; d: PageDay; moved: MovedOf<CallRow>["cell"]; /** What is done for the whole station. */ action?: ReactNode; foot?: ReactNode }) {
  const [all, setAll] = useState<CallTo | null>(null), toast = useToast();
  const { first, rest, long } = firstOf(at), open = all === at.to, rows = open ? at.rows : first;
  const copy = async () => {
    try { await navigator.clipboard.writeText(callsMessage(at, rows, d.day)); toast(`${formatFigure(rows.length)} ${rows.length === 1 ? "order" : "orders"} copied.`); }
    catch { toast("The browser refused the copy. Allow the clipboard for this site and try again."); }
  };
  return (
    <div className="late-first">
      <div className="late-stations" role="group" aria-label="Late orders by station">
        {byStation(groups).map((g) => <button key={g.to} type="button" aria-pressed={g.to === at.to} style={{ flexGrow: g.rows.length }} onClick={() => onAt(g.to)}><b>{formatFigure(g.rows.length)}</b><span>{CALL_STATION[g.to]}</span></button>)}
      </div>
      <div className="late-ask"><h2>{askTitle(at, rows.length, long && !open)}</h2><span className="new-links">{action}<Button variant="main" icon={<Copy size={16} aria-hidden />} onClick={() => void copy()}>{at.to === "start" || at.to === "hold" || at.to === "made" ? "Copy the list" : `Copy for ${CALL_STATION[at.to].toLowerCase()}`}</Button></span></div>
      <ul className="tile late-rows">{rows.map((r) => <LateRow key={r.key} r={r} d={d} moved={moved(r.mo)} />)}</ul>
      {rest.length > 0 && <div className="tile late-more"><span><b>{open ? "All of them are shown" : `${formatFigure(rest.length)} more`}</b>{!open && `, ${restSays(rest)}`}</span><Button aria-expanded={open} onClick={() => setAll(open ? null : at.to)}>{open ? "Show fewer" : "Show them"}</Button></div>}
      {foot && <p className="new-links late-foot">{foot}</p>}
    </div>
  );
}

function LateRow({ r, d, moved }: { r: CallRow; d: PageDay; moved: ReactNode }) {
  const sign = r.need.part && partDrawing(r.need.part), done = Math.max(0, r.required - r.left), days = r.daysLate ?? 0;
  return (
    <li>
      {sign ? <PartSign of={sign} size={40} /> : <LineSign line={r.line} size={40} />}
      <span className="late-name"><Link href={dayHref(traceHref({ mo: r.mo, line: r.line }), d)}>{r.bom || r.mo}</Link><small>{[r.bom && r.mo, r.type].filter(Boolean).join(", ")}</small></span>
      <span className="late-need"><span>{r.need.part && <b>{r.need.part}: </b>}{r.need.does}{r.need.more > 0 && <> <small>and {formatFigure(r.need.more)} more {r.need.more === 1 ? "component" : "components"}</small></>}</span>
        {(r.reason || r.urgent || moved) && <span className="late-also">{r.urgent && <Badge>Urgent</Badge>}{r.reason && <small title={r.words || undefined}>Why late: {r.reason}</small>}{moved}</span>}</span>
      <span className="late-done"><span><b>{formatFigure(done)}</b> of {formatFigure(r.required)} finished</span><i aria-hidden><u style={{ inlineSize: `${r.required > 0 ? (done / r.required) * 100 : 0}%` }} /></i></span>
      <span className="late-days"><b>{formatFigure(days)}</b> {days === 1 ? "day" : "days"} late</span>
      <span className="late-expected"><small>Expected</small>{r.expectedSays || "Being worked out"}</span>
    </li>
  );
}
