"use client";

import { Fragment, type ReactNode } from "react";
import { PageLink } from "@/components/pages/PageLink";
import { DataTable, type Column } from "hadi-ui";
import { Look } from "@/components/pages/look/Look";
import type { DrawnCell, DrawnColumn, DrawnTable } from "@/lib/domain/assistant/drawnTable";
import { traceHref } from "@/lib/domain/links";
import { shortMo, type LookAsk } from "@/lib/domain/look";
import "./drawn.css";

// What the app draws in an answer (#1328): its table as the app's own, and the card of the one thing it is about.

type Row = { key: string; cells: DrawnCell[] };

/** A long name breaks after its own signs, never inside a part of it. */
const breaking = (s: string): ReactNode => s.split(/(?<=_)/).map((x, i) => <Fragment key={i}>{i > 0 && <wbr />}{x}</Fragment>);

function Name({ of, bare, boms }: { of: DrawnCell; bare: boolean; boms: ReadonlySet<string> }) {
  const part = (s: string) => {
    const model = boms.has(s), said = model ? breaking(s) : shortMo(s);
    return bare || s === "–" ? said : <PageLink href={traceHref(model ? { bom: s } : { mo: s })}>{said}</PageLink>;
  };
  return <span className="new-ask-name" dir="ltr"><b data-long={of.text.length > 13 || undefined}>{part(of.text)}</b>{of.sub && <small>{part(of.sub)}</small>}</span>;
}

/** The widths share out the panel's room, so that nothing has to be scrolled to with four columns. */
const widthOf = (c: DrawnColumn, first: boolean): number => (c.kind === "order" ? 124 : c.bar ? 92 : c.kind === "number" ? 58 : first ? 112 : 88);

export function AnswerTable({ of, boms, bare }: { of: DrawnTable; boms: readonly string[]; bare: boolean }) {
  const models = new Set(boms);
  const columns: Column<Row>[] = of.columns.map((c, i) => ({
    id: `c${i}`, header: c.head, sortable: of.rows.length > 1, filterable: false, width: widthOf(c, i === 0),
    value: (r) => (c.kind === "number" ? r.cells[i].n ?? null : [r.cells[i].text, r.cells[i].sub].filter(Boolean).join(" ")),
    ...(c.kind === "number" ? { kind: "number" as const, cell: (r) => <bdi dir="ltr" className="new-ask-figure">{r.cells[i].text}</bdi> } : {}),
    ...(c.kind === "order" ? { cell: (r) => <Name of={r.cells[i]} bare={bare} boms={models} /> } : {}),
    ...(c.bar ? { bar: {} } : {}),
  }));
  return (
    <div className="new-ask-table" data-late={of.columns.some((c) => c.bar === "late") || undefined}>
      <DataTable label="The table of the answer" columns={columns} rows={of.rows.map((cells, i) => ({ key: String(i), cells }))} rowKey={(r) => r.key} zoom={false} phone="scroll" />
      {of.notes.length > 0 && <div className="new-ask-notes">{of.notes.map((n) => <p key={n} dir="auto">{n}</p>)}</div>}
    </div>
  );
}

export function AnswerLook({ ask }: { ask: LookAsk }) {
  return <div className="new-ask-look" dir="ltr"><Look ask={ask} name={ask.id} /></div>;
}
