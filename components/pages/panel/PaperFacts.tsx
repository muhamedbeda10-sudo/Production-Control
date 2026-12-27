"use client";

import type { ReactNode } from "react";
import { Link } from "hadi-ui";
import { componentName } from "@/lib/domain/componentName";
import { formatFigure } from "@/lib/domain/format";
import { machineHref, recordsHref, traceHref } from "@/lib/domain/links";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import { dayKey } from "@/lib/tracking/dayTree";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { WENT_LABEL } from "@/lib/tracking/rowPlaces";
import { Card, LyingRows, Named, Row } from "./draw";
import "./panel.css";

const FEW = 6;
const short = (mo: string) => mo.replace(/^.*\/MO\//, "");
const piecesOf = (e: LogEntry) => (e.extra !== undefined ? e.qty : recordedPieces(e) ?? e.qty) ?? 0;

/** The rows by a name, their pieces beside it, the most first. */
function byName(rows: readonly LogEntry[], of: (e: LogEntry) => { key: string; label: ReactNode; off?: boolean }) {
  const out = new Map<string, { key: string; label: ReactNode; n: number; tone?: "mid" | "ok" }>();
  for (const e of rows) { const { key, label, off } = of(e), was = out.get(key); out.set(key, { key, label, n: (was?.n ?? 0) + piecesOf(e), tone: off ? "mid" : "ok" }); }
  const all = [...out.values()].sort((a, b) => b.n - a.n);
  return { rows: all.slice(0, FEW), more: all.length - FEW };
}

/** What a paper added up to, drawn under its photo in Records (ADR 0145): the orders its pieces went to, and what it made. */
export function PaperFacts({ rows }: { rows: readonly LogEntry[] }) {
  if (!rows.length) return null;
  const orders = byName(rows, (e) => {
    if (e.extra === undefined && e.placedMo && (!e.went || e.went.at === "orders")) return { key: e.placedMo, label: <Link href={traceHref({ mo: e.placedMo, line: e.line })}>{e.bom || e.fg || short(e.placedMo)}{(e.bom || e.fg) && <span className="hd-muted"> {short(e.placedMo)}</span>}</Link> };
    const at = e.extra !== undefined ? "outside" : e.went?.at ?? "nothing";
    return { key: at, label: WENT_LABEL[at], off: at !== "already" && at !== "step" };
  }), made = byName(rows, (e) => { const name = componentName(e.part) || "No part name"; return { key: name, label: <Named name={name} /> }; });
  const more = (n: number) => n > 0 && <p className="thing-note">and {formatFigure(n)} more</p>;
  const { day, line } = rows[0], machines = [...new Set(rows.map((e) => e.machine).filter(Boolean))], boms = [...new Set(rows.map((e) => e.bom || e.fg).filter(Boolean))];
  return (
    <div className="thing">
      <p className="new-links"><Link href={`${recordsHref({ day, as: "bom", bom: boms.length === 1 ? dayKey(line, boms[0]) : "" })}`} data-full="">{boms.length === 1 ? `All of ${boms[0]} that day` : "The whole day, by BoM"}</Link>{machines.map((m) => <Link key={m} href={machineHref(m, day)}>{m}, its day</Link>)}</p>
      <Row>
        <Card title="Where its pieces went" note={`${formatFigure(rows.reduce((n, e) => n + piecesOf(e), 0))} pieces, ${formatFigure(rows.length)} ${rows.length === 1 ? "row" : "rows"}`}><LyingRows wide rows={orders.rows} />{more(orders.more)}</Card>
        <Card title="What it made" note="pieces"><LyingRows wide rows={made.rows} />{more(made.more)}</Card>
      </Row>
    </div>
  );
}
