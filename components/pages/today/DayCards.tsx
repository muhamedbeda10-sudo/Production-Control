"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Button, Link, Notice, Status, useToast } from "hadi-ui";
import { tickNoProduction } from "@/app/records/noProductionActions";
import { askOfPaper, sayOfPaper } from "@/app/today/actions";
import { useViewHref } from "@/components/pages/records/RecordsViews";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { PageDay } from "@/lib/domain/pageDay";
import { deptLabel } from "@/lib/domain/paperCells";
import type { TodayPage as Feed } from "@/lib/server/todayPage";
import { reviewCounts } from "@/lib/tracking/logReview";
import { ANSWER_SAID, type PaperAnswer } from "@/lib/domain/paperAnswers";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { OUTSIDE, OUTSIDE_LABEL, outsideOf } from "@/lib/tracking/rowPlaces";

const some = (n: number, one: string, many = `${one}s`) => `${formatFigure(n)} ${n === 1 ? one : many}`;
/** A department's paper with the lines it is for: the two shops name some of their departments alike. */
const deptName = (dept: string) => `${deptLabel(dept)}${/ TX$|^Transformer/i.test(dept) ? " TR" : /LV|MB|USS/i.test(dept) ? " LV/MB" : ""}`;
/** Before "Show more". */
const SHOWN = 4;

function Card({ title, asks, children }: { title: string; asks: boolean; children: ReactNode }) {
  return <article className="day-card" data-asks={asks || undefined}><h2>{asks ? <TriangleAlert size={18} aria-hidden /> : <CircleCheck size={18} aria-hidden />}{title}</h2>{children}</article>;
}

/** Is the day recorded right: the papers it owes, the rows that ask, the shifts with no attendance, the work on no order. */
export function DayCards({ page, d, rows, look, canAnswer, floor }: { page: Feed; d: PageDay; rows: readonly LogEntry[]; look: readonly LogEntry[]; canAnswer: boolean; floor: boolean }) {
  const href = useViewHref(), kinds = reviewCounts(look).kinds, outside = OUTSIDE.map((k) => ({ k, n: rows.filter((e) => outsideOf(e) === k).length }));
  const nobody = page.noAttendance.map((a) => `${deptName(a.dept)}, ${a.shift.toLowerCase()}`), off = outside.reduce((n, x) => n + x.n, 0);
  return (
    <div className="day-cards">
      <Papers page={page} d={d} canAnswer={canAnswer} />
      <Card title={!rows.length ? "No row is recorded yet" : look.length ? `${formatFigure(look.length)} of ${some(rows.length, "row")} ${look.length === 1 ? "needs" : "need"} an answer` : `${rows.length === 1 ? "The row is" : `All ${formatFigure(rows.length)} rows are`} answered`} asks={look.length > 0}>
        {look.length > 0 && <p>{kinds.map((k) => `${formatFigure(k.count)} ${k.kind.toLowerCase()}`).join(", ")}. The paper opens beside the row.</p>}
        {rows.length > 0 && <Link href={href(look.length ? "look" : "rows")}>{look.length ? "Answer them" : "See the rows"}</Link>}
      </Card>
      {floor && <Card title={nobody.length ? `${some(nobody.length, "shift")} ${nobody.length === 1 ? "has" : "have"} no attendance` : rows.length ? "Every shift has its attendance" : "No attendance yet"} asks={nobody.length > 0}>
        {nobody.length > 0 && <p>{nobody.join("; ")}</p>}
        <Link href={href("attendance")}>{nobody.length ? "Type it" : "See the people"}</Link>
      </Card>}
      <Card title={off ? "Work on no order" : "No work on no order"} asks={false}>
        <dl className="day-kinds">{outside.filter((x) => x.n > 0 || x.k !== "parts").map((x) => <div key={x.k}><dt>{OUTSIDE_LABEL[x.k]}</dt><dd>{x.n ? <Link href={href("outside", { kind: x.k })}>{formatFigure(x.n)}</Link> : "0"}</dd></div>)}</dl>
        <Link href={href("outside")}>See them: day, 7 days, month</Link>
      </Card>
    </div>
  );
}

/** The papers the day owes: a department's, or a machine's that works the shift most days (R025). */
function Papers({ page, d, canAnswer }: { page: Feed; d: PageDay; canAnswer: boolean }) {
  const router = useRouter(), toast = useToast(), [all, setAll] = useState(false), [error, setError] = useState(""), [busy, start] = useTransition(), [asked, setAsked] = useState("");
  const owed = page.owed;
  if (!owed) return <Card title="The papers could not be read" asks><p>Refresh the page to try again.</p></Card>;
  // a department that hands in a paper for two lines is asked about once
  const depts = [...new Map(owed.missing.map((m) => [`${m.dept}|${m.shift}`, m])).values()].map((m) => ({
    key: `${m.dept}|${m.shift}`, who: m.dept, shift: m.shift, dept: true, name: deptName(m.dept), coming: owed.coming.some((c) => c.dept === m.dept && c.shift === m.shift),
    note: owed.under.filter((u) => u.dept === m.dept && u.shift === m.shift).map((u) => u.machine).join(", "),
  }));
  const items = [...depts, ...owed.machines.map((m) => ({ key: `${m.machine}|${m.shift}`, who: m.machine, shift: m.shift, dept: false, name: m.machine, coming: m.coming, note: `Worked ${m.worked} of the last ${m.of} ${m.shift === "Day" ? "days" : "nights"}` }))].sort((a, b) => Number(a.coming) - Number(b.coming));
  const shown = all ? items : items.slice(0, SHOWN);
  const run = (key: string, fn: () => Promise<{ ok: true } | { ok: false; error: string }>, said: string, undo: () => void) => { setAsked(key); start(async () => {
    const r = await fn().catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
    setError(r.ok ? "" : r.error);
    if (r.ok) { toast(said, { undo }); router.refresh(); }
  }); };
  const back = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => void fn().catch(() => ({ ok: false as const, error: "Not taken back: check your connection and try again." })).then((r) => { setError(r.ok ? "" : r.error); if (r.ok) router.refresh(); });
  const say = (x: (typeof items)[number], answer: PaperAnswer) => {
    const of = { day: d.day, shift: x.shift, who: x.who }, words = `${x.name}, ${x.shift.toLowerCase()}: ${ANSWER_SAID[answer].button.toLowerCase()}`;
    // a department that made nothing is the engine's own "No production", as on its paper
    if (x.dept && answer === "nowork") run(x.key + answer, () => tickNoProduction({ date: d.day, shift: x.shift, dept: x.who, on: true }), words, () => back(() => tickNoProduction({ date: d.day, shift: x.shift, dept: x.who, on: false })));
    else run(x.key + answer, () => sayOfPaper({ ...of, say: answer }), words, () => back(() => askOfPaper(of)));
  };
  return (
    <Card title={items.length ? `${some(items.length, "paper")} ${items.length === 1 ? "has" : "have"} not come in` : owed.expected ? "Every paper is in" : `No paper is expected on ${formatDayShort(d.day)}`} asks={items.length > 0}>
      <ul className="day-asks">
        {shown.map((x) => (
          <li key={x.key}>
            <span><b>{x.name}, {x.shift.toLowerCase()}</b>{x.note && <span className="hd-muted">{x.note}</span>}</span>
            {x.coming && <Status tone="neutral">Coming</Status>}
            {canAnswer && <span className="new-answers"><Button busy={busy && asked === `${x.key}nowork`} onClick={() => say(x, "nowork")}>Did not work</Button>{!x.coming && <Button busy={busy && asked === `${x.key}coming`} onClick={() => say(x, "coming")}>Coming</Button>}</span>}
          </li>
        ))}
      </ul>
      {items.length > SHOWN && <button type="button" className="new-link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${formatFigure(items.length - SHOWN)} more`}</button>}
      {error && <Notice tone="danger">{error}</Notice>}
      {!items.length && owed.expected > 0 && <p className="hd-muted">{formatFigure(owed.received)} of {formatFigure(owed.expected)}</p>}
    </Card>
  );
}
