"use client";

import { createContext, useCallback, useContext, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, Printer } from "lucide-react";
import { Button, DateRange, IconButton, Notice, PageBar, PageHead, Segmented, Select } from "hadi-ui";
import { downloadMade } from "@/components/downloadXlsx";
import { DayShift } from "@/components/pages/DayShift";
import { InTop } from "@/components/pages/Frame";
import { Pick } from "@/components/pages/Pick";
import { ViewTabs } from "@/components/pages/ViewTabs";
import { stepPeriod } from "@/lib/domain/dateSlicer";
import { LINE_NAME, PRODUCT_LINES } from "@/lib/domain/lines";
import { SHIFT_WORD, type PageDay } from "@/lib/domain/pageDay";
import type { FilterKind } from "@/lib/domain/reports/spec";
import { BehindFigures, type Behind } from "./behind";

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

/** A report's name and its two exports (ADR 0107, Beda 15-12): its Excel file from the server for the filters shown, and
 *  the page printed as a PDF; with the other reports a pick away. */
export function ReportHead({ title, about, sub, excel, scope, pages, reports, slug }: { title: string; about?: string; sub: string; excel: string; /** What the filters on screen cover, in words. */ scope: string; pages: number; reports: { value: string; label: string }[]; slug: string }) {
  const go = useContext(Moves), [making, setMaking] = useState(false), [wrong, setWrong] = useState("");
  const exportExcel = async () => { setMaking(true); setWrong((await downloadMade(excel)) ?? ""); setMaking(false); };
  return (<>
    <PageHead title={title} named sub={<span title={about}>{sub}</span>} actions={<span className="new-named hd-no-print">
      {reports.length > 1 && <Select aria-label="Report" value={slug} options={reports} onChange={(e) => go(`/reports/${e.target.value}`)} />}
      <Button icon={<Printer size={16} aria-hidden />} title={`This page as shown, ${scope}. Pick Save as PDF in the print window`} onClick={() => window.print()}>PDF</Button>
      <Button variant="main" busy={making} icon={<Download size={16} aria-hidden />} onClick={() => void exportExcel()} title={`${scope}. ${pages === 1 ? "Its page is a sheet" : `All ${pages} pages, a sheet each`}, the charts as Excel's own`}>{making ? "Making the file" : "Export Excel"}</Button>
    </span>} />
    {wrong && <Notice tone="danger">{wrong}</Notice>}
  </>);
}

export interface Slicer { param: string; label: string; value: string; options: { value: string; label: string }[] }
const SHIFTS = ["full", "day", "night"] as const, SOME = 4;

/** A report's pages and the filters its definition offers: the day or a period and the shift in the top bar as on every
 *  page, then the line, the plan month and its own fields. Each choice is in the address, so a link or a refresh keeps it. */
export function ReportFilters({ offers, d, value, defaults, months, slicers, presets, pages, page }: {
  offers: readonly FilterKind[]; d: PageDay;
  value: { from: string; to: string; shift: string; month: string; line: string };
  /** What the shift and the period read when the address names none. */ defaults: { from: string; to: string; shift: string };
  months: readonly string[]; slicers: Slicer[]; presets: { name: string; href: string }[];
  pages: { value: string; label: string; href: string }[]; page: string;
}) {
  const move = useMove(), go = useContext(Moves), has = (k: FilterKind) => offers.includes(k);
  const oldest = d.days.at(-1), last = d.today > d.newest ? d.today : d.newest;
  const on = [value.month, value.line, ...slicers.map((s) => s.value)].filter(Boolean).length;
  const reset = () => move(Object.fromEntries(["month", "line", ...slicers.map((s) => s.param)].map((k) => [k, ""])));
  const setPeriod = (p: { from: string; to: string } | null) => move(p && (p.from !== defaults.from || p.to !== defaults.to) ? { from: p.from, to: p.to } : { from: "", to: "" });
  const before = stepPeriod(value.from, value.to, -1, oldest ?? value.from, last), after = stepPeriod(value.from, value.to, 1, oldest ?? value.from, last);
  const picks = <div className="new-picks">
    {has("line") && <Segmented label="Line" value={value.line} onChange={(l) => move({ line: l })} options={[{ value: "", label: "All lines" }, ...PRODUCT_LINES.map((l) => ({ value: l, label: LINE_NAME[l] }))]} />}
    {has("planMonth") && <Pick label="Plan month" all="All plan months" value={value.month} options={months.map((m) => ({ value: m, label: m }))} onChange={(m) => move({ month: m })} />}
    {slicers.map((s) => <Pick key={s.param} label={s.label} all={`All: ${s.label.toLowerCase()}`} value={s.value} options={s.options} onChange={(v) => move({ [s.param]: v })} />)}
    {presets.length > 0 && <Pick label="Saved views" all="Saved views" value="" options={presets.map((p) => ({ value: p.href, label: p.name }))} onChange={(h) => { if (h) go(h); }} />}
    {on > 0 && <Button variant="quiet" onClick={reset}>Clear the filters</Button>}
  </div>;
  const any = has("line") || has("planMonth") || slicers.length > 0 || presets.length > 0;
  return (
    <>
      {has("day") ? <DayShift d={d} shift={has("shift")} /> : (has("period") || has("shift")) && <InTop>
        {has("period") && <div className="new-day" role="group" aria-label="Period">
          <IconButton label="The period before" variant="quiet" icon={<ChevronLeft size={18} aria-hidden />} disabled={!before} onClick={() => setPeriod(before)} />
          <DateRange label="From and to" min={oldest} max={last} value={{ from: value.from, to: value.to }} onChange={setPeriod} />
          <IconButton label="The period after" variant="quiet" icon={<ChevronRight size={18} aria-hidden />} disabled={!after} onClick={() => setPeriod(after)} />
        </div>}
        {has("shift") && <Segmented label="Shift" value={value.shift} onChange={(s) => move({ shift: s === defaults.shift ? "" : s })} options={SHIFTS.map((s) => ({ value: s, label: SHIFT_WORD[s] }))} />}
      </InTop>}
      {(any || pages.length > 1) && <div className="new-report-bar hd-no-print" data-many={pages.length > SOME || undefined}>
        <PageBar label="Report: pages and filters" on={on} views={pages.length > 1 ? <ViewTabs label="Pages of the report" value={page} tabs={pages} /> : undefined} filters={any ? picks : undefined} />
      </div>}
    </>
  );
}

export function MissingDay({ says, newest, word }: { says: string; newest: string; word: string }) {
  const move = useMove();
  return <Notice tone="warning" action={<Button onClick={() => move({ day: newest })}>{word}</Button>}>{says}</Notice>;
}
