"use client";

import { Suspense, use, useState, type CSSProperties } from "react";
import { Loading, Notice, Section } from "hadi-ui";
import { Page } from "@/components/pages/Page";
import { downloadWorkbook } from "@/components/downloadXlsx";
import { partDrawing } from "@/components/pages/PartSign";
import { PlansTabs } from "@/components/pages/plans/PlansTabs";
import { QuietHead } from "@/components/pages/QuietHead";
import { Strip } from "@/components/pages/strip/Strip";
import { Tile, TileBars, Tiles } from "@/components/pages/Tile";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import { COMPARE, deptTitle, handedTitle, leftWords, sidesWords, type Compared, type DeptCompared, type DeptsCompare, type HandedCompare, type HandedShort, type Span } from "@/lib/tracking/monthCompare";

const OFF = "Work on a day off counts on neither side.";
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatFigure(Math.abs(n))}`;
const percent = (share: number) => `${signed(Math.round(share * 100))}%`;

type Depts = Promise<DeptsCompare | "failed" | null>;

/** Plans, Month against month (#1348, R034): what was handed over this month beside the month before, and what each
 *  department made beside what it made before, on the same number of working days. The departments follow the page. */
export function MonthsPage({ handed, depts, d, week }: { handed: HandedCompare | HandedShort | null; depts: Depts; d: PageDay; week: boolean }) {
  const [busy, setBusy] = useState(false);
  async function excel() {
    setBusy(true);
    const got = await depts;
    try { await downloadWorkbook(sheets(handed, got), `Months ${d.day}`); } finally { setBusy(false); }
  }
  return (
    <Page>
      <QuietHead>Better or worse than before?</QuietHead>
      <Strip label="Plans" views={<PlansTabs here="months" d={d} week={week} />} excel={{ run: excel, busy }} />
      <div className="new-today new-month">
        {handed?.sides ? (
          <Section title={handedTitle(handed)} note={`Transformers handed over (MTR), ${sidesWords(handed.sides)}`}>
            <Tiles label="Handed over, by component">{handed.rows.map((r) => <Handed key={r.key} row={r} now={handed.now} before={handed.before} />)}</Tiles>
            <p className="hd-muted new-foot">{handed.rows.some((r) => r.now < r.before) && "Fewer may only mean that fewer were ordered. "}The MTR is read up to {formatDayShort(handed.to)}, its last whole day. {OFF}</p>
          </Section>
        ) : week && <Section title="What was handed over cannot be compared yet" note={handed?.first ? `The MTR begins on ${formatDayShort(handed.first)}: it takes ${COMPARE.days * 2} working days` : "The MTR has no whole day up to this day"} />}
        <Suspense fallback={<Section title="The departments"><Loading rows={6} label="Reading the departments" /></Section>}><Departments read={depts} /></Suspense>
      </div>
    </Page>
  );
}

function Departments({ read }: { read: Depts }) {
  const depts = use(read);
  if (depts === "failed") return <Section title="The departments are not known just now"><Notice tone="warning">They could not be read. Refresh the page to try again.</Notice></Section>;
  if (!depts?.sides) return <Section title="The departments cannot be compared yet" note={depts ? `Their papers begin on ${formatDayShort(depts.first)}: it takes ${COMPARE.days * 2} working days` : "No day is recorded yet"} />;
  return (
    <Section title={deptTitle(depts.rows)} note={`What each department made, ${sidesWords(depts.sides)}`}>
      {depts.rows.length > 0 && <Changes rows={depts.rows} />}
      <p className="hd-muted new-foot">{leftWords(depts.left, depts.sides.days)} {OFF}</p>
    </Section>
  );
}

function Handed({ row: r, now, before }: { row: Compared; now: string; before: string }) {
  const change = r.now - r.before, way = change > 0 ? "up" : change < 0 ? "down" : undefined;
  return (
    <Tile sign={partDrawing(r.key)} title={r.name} note={<span className="change" data-way={way}><b>{change ? signed(change) : "As before"}</b>{change !== 0 && r.share !== null && ` ${percent(r.share)}`}</span>}>
      <TileBars tone={way === "down" ? "warning" : "brand"} items={[{ key: "before", label: before, value: r.before, quiet: true }, { key: "now", label: now, value: r.now }]} />
    </Tile>
  );
}

/** Each department's change off one line: more to its right, less to its left, on one scale. */
function Changes({ rows }: { rows: readonly DeptCompared[] }) {
  const up = Math.max(0, ...rows.map((r) => r.share!)), down = Math.max(0, ...rows.map((r) => -r.share!)), all = up + down || 1;
  return (
    <ul className="changes" style={{ "--zero": down / all } as CSSProperties}>
      {rows.map((r) => (
        <li key={r.key} data-way={r.share! > 0 ? "up" : r.share! < 0 ? "down" : undefined}>
          <span><b>{r.name}</b> <span className="hd-muted">{LINE_NAME[r.line]}{r.days[0] !== r.days[1] && `, papers on ${r.days[0]} and ${r.days[1]} days`}</span></span>
          <span className="changes-from">{formatFigure(r.before)} → <b>{formatFigure(r.now)}</b> <span className="hd-muted">{r.pieces ? "pieces" : "components"}</span></span>
          <span className="changes-bar" style={{ "--of": Math.abs(r.share!) / all } as CSSProperties}><i aria-hidden /><b>{percent(r.share!)}</b></span>
        </li>
      ))}
    </ul>
  );
}

function sheets(handed: HandedCompare | HandedShort | null, depts: DeptsCompare | "failed" | null): { name: string; rows: Record<string, string | number>[] }[] {
  const days = (s: Span) => `${s.from} to ${s.to}`, read = depts === "failed" ? null : depts, sides = read?.sides;
  return [
    ...(handed?.sides ? [{ name: "Handed over", rows: handed.rows.map((r) => ({ Line: LINE_NAME[r.line], Component: r.name, Before: r.before, Now: r.now, Change: r.now - r.before, "Before, days": days(handed.sides.before), "Now, days": days(handed.sides.now) })) }] : []),
    { name: "Departments", rows: read && sides ? [...read.rows, ...read.left].map((r) => ({ Line: LINE_NAME[r.line], Department: r.name, Unit: r.pieces ? "pieces" : "components", Before: r.before, Now: r.now, Change: read.rows.includes(r) ? r.now - r.before : "", Compared: read.rows.includes(r) ? "yes" : "no", "Days with papers before": r.days[0], "Days with papers now": r.days[1], "Before, days": days(sides.before), "Now, days": days(sides.now) }))
      : [{ Note: depts === "failed" ? "The departments could not be read: refresh the page and take the file again." : "The departments cannot be compared yet." }] },
  ];
}
