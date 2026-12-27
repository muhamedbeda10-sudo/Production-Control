"use client";

import { createContext, useCallback, useContext, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, Combobox, DateRange, Field, IconButton, Notice } from "hadi-ui";
import { downloadMade } from "@/components/downloadXlsx";
import { DayPick } from "@/components/pages/DayPick";
import { InTop } from "@/components/pages/Frame";
import { ViewTabs } from "@/components/pages/ViewTabs";
import { stepPeriod } from "@/lib/domain/dateSlicer";
import { type PageDay } from "@/lib/domain/pageDay";
import type { FilterKind } from "@/lib/domain/reports/spec";
import { BehindFigures, type Behind } from "./behind";
import { Choice } from "@/components/pages/strip/Choice";
import { LineFilter, ShiftFilter, Strip } from "@/components/pages/strip/Strip";
import { QuietHead } from "@/components/pages/QuietHead";
import type { ProductLine } from "@/lib/domain/lines";
import type { PageShift } from "@/lib/domain/pageDay";

const Moves = createContext<(href: string) => void>(() => {});
/** The report's body: a picked line, period or month answers at once (the figures dim while the new ones come). */
export function ReportBody({ behind, children }: { behind: Behind | null; children: ReactNode }) {
  const router = useRouter(), [pending, start] = useTransition();
  const go = useCallback((href: string) => start(() => router.push(href, { scroll: false })), [router]);
  return <BehindFigures.Provider value={behind}><Moves.Provider value={go}><div className="new-report-page" aria-busy={pending || undefined}>{children}</div></Moves.Provider></BehindFigures.Provider>;
}
/** The address with some of its words changed ("" takes one out), opened. */
function useMove() {
  const go = useContext(Moves), path = usePathname(), sp = useSearchParams();
  return (change: Record<string, string>) => {
    const q = new URLSearchParams(sp.toString());
    // a period picked here is in place of the day the page before gave
    if ("from" in change) q.delete("day");
    for (const [k, v] of Object.entries(change)) if (v) q.set(k, v); else q.delete(k);
    go(`${path}${q.size ? `?${q}` : ""}`);
  };
}

export interface Slicer { param: string; label: string; value: string; options: { value: string; label: string }[] }

/** On top of a report (ADR 0107), in the strip's own order: the day or a period, its pages, its two exports (its Excel
 *  file from the server for the filters shown, and the page printed as a PDF); then which report, and the filters its
 *  definition offers. Each choice is in the address, so a link or a refresh keeps it. */
export function ReportFilters({ title, about, sub, excel, scope, reports, slug, offers, d, value, defaults, months, slicers, presets, pages, page }: {
  title: string; about?: string; sub: string; excel: string; /** What the filters on screen cover, in words. */ scope: string; reports: { value: string; label: string }[]; slug: string;
  offers: readonly FilterKind[]; d: PageDay;
  value: { from: string; to: string; shift: string; month: string; line: string };
  /** What the shift and the period read when the address names none. */ defaults: { from: string; to: string; shift: string };
  months: readonly string[]; slicers: Slicer[]; presets: { name: string; href: string }[];
  pages: { value: string; label: string; href: string }[]; page: string;
}) {
  const [making, setMaking] = useState(false), [wrong, setWrong] = useState("");
  const exportExcel = async () => { setMaking(true); setWrong((await downloadMade(excel)) ?? ""); setMaking(false); };
  const move = useMove(), go = useContext(Moves), has = (k: FilterKind) => offers.includes(k);
  const oldest = d.days.at(-1), last = d.today > d.newest ? d.today : d.newest;
  const on = [value.month, value.line, value.shift !== defaults.shift, ...slicers.map((s) => s.value)].filter(Boolean).length;
  const reset = () => move(Object.fromEntries(["month", "line", "shift", ...slicers.map((s) => s.param)].map((k) => [k, ""])));
  const setPeriod = (p: { from: string; to: string } | null) => move(p && (p.from !== defaults.from || p.to !== defaults.to) ? { from: p.from, to: p.to } : { from: "", to: "" });
  const before = stepPeriod(value.from, value.to, -1, oldest ?? value.from, last), after = stepPeriod(value.from, value.to, 1, oldest ?? value.from, last);
  return (
    <>
      {has("day") ? <DayPick d={d} /> : has("period") && <InTop>
        <div className="new-day" role="group" aria-label="Period">
          <IconButton label="The period before" variant="quiet" icon={<ChevronLeft size={18} aria-hidden />} disabled={!before} onClick={() => setPeriod(before)} />
          <DateRange label="From and to" min={oldest} max={last} value={{ from: value.from, to: value.to }} onChange={setPeriod} />
          <IconButton label="The period after" variant="quiet" icon={<ChevronRight size={18} aria-hidden />} disabled={!after} onClick={() => setPeriod(after)} />
        </div>
      </InTop>}
      <QuietHead>{title}</QuietHead>
      <Strip label={title} views={pages.length > 1 ? <ViewTabs label="Pages of the report" value={page} tabs={pages} /> : undefined}
        sub={reports.length > 1 && <span title={about}><Field hideLabel label="Report"><Combobox label="Report" value={slug} options={reports} onChange={(v) => { if (v) go(`/reports/${v}`); }} /></Field></span>}
        line={has("line") && <LineFilter value={value.line as ProductLine | ""} onPick={(l) => move({ line: l })} />}
        filters={<>
          {has("shift") && <ShiftFilter shift={value.shift as PageShift} usual={defaults.shift as PageShift} onPick={(s) => move({ shift: s === defaults.shift ? "" : s })} />}
          {has("planMonth") && <Choice label="Plan month" all="Every plan month" value={value.month} options={months.map((m) => ({ value: m, label: m }))} onChange={(m) => move({ month: m })} />}
          {slicers.map((s) => <Choice key={s.param} label={s.label} all={`${s.label}: all`} value={s.value} options={s.options} onChange={(v) => move({ [s.param]: v })} />)}
          {presets.length > 0 && <Choice label="Saved views" all="Saved views" value="" options={presets.map((p) => ({ value: p.href, label: p.name }))} onChange={(h) => { if (h) go(h); }} />}
        </>} on={on} onClear={reset}
        print={{ run: () => window.print(), says: `This page as shown, ${scope}. Pick Save as PDF in the print window` }}
        excel={{ run: exportExcel, busy: making, says: `${scope}. ${pages.length === 1 ? "Its page is a sheet" : `All ${pages.length} pages, a sheet each`}, the charts as Excel's own` }} />
      {wrong && <div className="new-says"><Notice tone="danger">{wrong}</Notice></div>}
      {sub && <p className="new-says hd-muted">{sub}</p>}
      <div className="strip-paper"><h2>{title}</h2><p>{[sub, scope].filter(Boolean).join(". ")}</p></div>
    </>
  );
}

export function MissingDay({ says, newest, word }: { says: string; newest: string; word: string }) {
  const move = useMove();
  return <Notice tone="warning" action={<Button onClick={() => move({ day: newest })}>{word}</Button>}>{says}</Notice>;
}
