"use client";

import { Fragment, useMemo, useState } from "react";
import { BomPrepTag } from "@/components/BomPrepPopup";
import { bomPrepKey, type BomPrepMark } from "@/lib/domain/bomPrep";
import { History, PencilLine, Search } from "lucide-react";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { OrderEditModal } from "@/components/OrderEditModal";
import { HistoryModal } from "@/components/HistoryModal";
import Link from "next/link";
import { MoCode, pctClass, Soi } from "@/components/ui";
import { SearchBox, FilterBar, IconToggle, CloseoutPick, useSavedFilter } from "@/components/FilterControls";
import { STAGE_ICON } from "@/components/icons";
import { CornerDownRight, EyeOff } from "lucide-react";
import { PlanViewToggle, WeekPlanPicker } from "@/components/PlanViewToggle";
import { PrintScope } from "@/components/PrintHeader";
import { RING_GRID, RingCard } from "@/components/ProgressRing";
import { WEEKLY_STAGES, filterWeeklyDays, owedOf, weeklyCoverage, weeklyMetricOf, weeklyStagesFor, weeklyStagesOf, type WeeklyStage } from "@/lib/domain/weeklyPlanView";
import { itemColor } from "@/lib/domain/productColors";
import { ITEMS, ITEM_NAME, isPaintExempt, type Item } from "@/lib/domain/constants";
import { orderHref, traceHref } from "@/lib/domain/links";
import { showsCloseoutColumns } from "@/lib/domain/trackerSummary";
import { CloseoutCell } from "@/components/TrackerColumns";
import { SheetButton, SheetEmpty, SheetProvider, useSheet, TableFrame } from "@/components/DataTable";
import { IconTag } from "@/components/Badge";
import type { SheetCols } from "@/lib/domain/sheet";
import type { WeeklyPlanTracker, WeeklyPlanDay } from "@/lib/server/weeklyPlanTracker";
import type { WeeklyMonth, WeeklyPlanMoRow, WeeklyPlanRow } from "@/lib/domain/weeklyPlanView";

/* One weekly plan by DELIVERY DAY. The date runs down the left edge as a rail
   so it never breaks the grid, and every day repeats its own column headers —
   each day asks for different components, so each day gets its own columns. */

const TINT: Record<WeeklyStage, string> = {
  cut: "var(--cut-tint)", weld: "var(--weld-tint)", shb: "var(--paint-tint)", finish: "var(--paint-tint)", delivered: "var(--dlvd-tint)",
};

/** The stages a component is made through — every one but Delivered. */
type MadeStage = Exclude<WeeklyStage, "delivered">;

/** The tracker stage whose icon stands for each weekly stage in the Dept filter. */
const WEEKLY_STAGE_DEPT: Record<WeeklyStage, string> = { cut: "Cut", weld: "Welding", shb: "ShotBlast", finish: "Painting", delivered: "Delivered" };

/** What the measured stage DID to a component — the core is shot blasted, not
 *  painted, so its finishing card has to say so. */
const doneWord = (metric: WeeklyStage, it: Item): string =>
  metric === "cut" ? "fabricated"
  : metric === "weld" ? "welded"
  : metric === "shb" ? "shot blasted"
  : metric === "delivered" ? "delivered"
  : isPaintExempt(it) ? "shot blasted" : "painted";

export function WeeklyPlanTrackerTable({ data, lineSwitch, seeCloseout = true, seeDelivered = true, canEdit = false, prepMarks }: {
  data: WeeklyPlanTracker;
  /** Each BOM's drawing & nesting mark, read only here — marked on the monthly sheet (lib/domain/bomPrep.ts). */
  prepMarks?: Record<string, BomPrepMark>;
  /** The account may open "Edit order" from a row's right-click (components/OrderEditModal.tsx). */
  canEdit?: boolean;
  /** The Close-out and the Delivered columns, each switched off per account on
   *  Users & Permissions (lib/domain/tabs.ts — TRACKER_PARTS). */
  seeCloseout?: boolean;
  seeDelivered?: boolean;
  /** The Plan Tracker's Transformers | LV Panels switch, first in the filter bar. */
  lineSwitch?: React.ReactNode;
}) {
  // the weekly sheet records nothing: production is recorded on the monthly
  // sheet. An order's row opens a menu — edit it, its trace, its history
  const rowMenu = useContextMenu<string>();
  const [editOf, setEditOf] = useState<string | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const menuEntries = (mo: string): MenuEntry[] => [
    { heading: mo },
    ...(canEdit ? [{ key: "edit", icon: PencilLine, label: "Edit order…", hint: "The order's data, its Required and Closed (Odoo) quantities", onSelect: () => setEditOf(mo) }, { sep: true as const }] : []),
    { key: "trace", icon: Search, label: "Open trace", href: traceHref({ mo, line: "TR" }) },
    { key: "history", icon: History, label: "History", hint: "Who changed this order and its records, and when", onSelect: () => setHistoryOf(mo) },
  ];
  const [q, setQ] = useSavedFilter("wtracker.q");
  const [savedStage, setStage] = useSavedFilter("wtracker.stage");
  // Delivered is never picked by whom its column is switched off
  const stageOpts = useMemo(() => WEEKLY_STAGES.filter((o) => seeDelivered || o.value !== "delivered"), [seeDelivered]);
  const stage = useMemo(() => stageOpts.map((o) => o.value).filter((v) => savedStage.split(",").includes(v)).join(","), [savedStage, stageOpts]);
  const [hideDone, setHideDone] = useSavedFilter("wtracker.hideDone");

  const stages = useMemo((): WeeklyStage[] => weeklyStagesOf(stage).filter((s) => seeDelivered || s !== "delivered"), [stage, seeDelivered]);
  const toggleStage = (v: WeeklyStage) => {
    const sel = new Set(stage.split(",").filter(Boolean));
    if (sel.has(v)) sel.delete(v); else sel.add(v);
    setStage(stageOpts.map((o) => o.value).filter((x) => sel.has(x)).join(","));
  };

  // Close-out is one more pick of the Dept filter: its columns show with nothing
  // picked, and once anything is picked only when Close-out is picked too
  const [closeoutSaved, setCloseoutPick] = useSavedFilter("wtracker.closeout"); // "1" = picked
  const closeoutPicked = seeCloseout && closeoutSaved === "1";
  const showCloseout = showsCloseoutColumns(seeCloseout, !!stage || closeoutPicked, closeoutPicked);
  // the stage columns shown: the picked ones, every one with nothing picked, none with the ERP picked alone
  const colStages = useMemo((): WeeklyStage[] => (!stage && closeoutPicked ? [] : stages), [stage, closeoutPicked, stages]);

  // (Close-out picked alone leaves the measure at finishing)
  const metric = weeklyMetricOf(stages, !!stage);

  // the rail totals follow the SAME stage and the SAME rows as the table, so
  // the day header can never disagree with the rows under it
  const days = useMemo(() => filterWeeklyDays(data.days, { q, hideDone: hideDone === "1" }, metric), [data.days, q, hideDone, metric]);

  // one card per component the plan asks for, measured at the SAME stage as the
  // table — required across every day in view against how much is covered
  const itemStats = useMemo(() => {
    const stats = ITEMS.map((it) => ({ it, need: 0, done: 0 }));
    for (const d of days) {
      for (const r of d.rows) {
        for (const st of stats) {
          const c = r.items[st.it];
          if (!c) continue;
          st.need += owedOf(c);
          st.done += c[metric];
        }
      }
    }
    return stats.filter((s) => s.need > 0);
  }, [days, metric]);

  const shown = days.reduce((s, d) => s + d.rows.length, 0);
  const total = data.days.reduce((s, d) => s + d.rows.length, 0);
  const hasActive = !!q || !!stage || closeoutPicked || hideDone === "1";

  const metricLabel = WEEKLY_STAGES.find((o) => o.value === metric)!.label;
  const deptToggle = (o: (typeof WEEKLY_STAGES)[number]) => (
    <IconToggle
      key={o.value}
      icon={STAGE_ICON[WEEKLY_STAGE_DEPT[o.value]]}
      pressed={stage.split(",").includes(o.value)}
      onClick={() => toggleStage(o.value)}
      label={`${o.label} — pick one or more departments to narrow the columns`}
    />
  );

  return (
    // the cards and filters stay put and ONLY the table scrolls — the page
    // itself never does, so the headline is always on screen. `print-flow`
    // hands the height back to the paper: a fixed-height scroller would print
    // one page and clip everything under it.
    <div className="view-pinned print-flow space-y-3 md:flex md:flex-col md:space-y-0 md:gap-3 md:h-[var(--page-fill)]">
      {/* what the sheet is showing — filters don't survive onto paper otherwise */}
      <PrintScope
        parts={[
          `Measured at: ${metricLabel}`,
          (!!stage || closeoutPicked) && `Departments: ${[...WEEKLY_STAGES.filter((o) => colStages.includes(o.value)).map((o) => o.short), ...(closeoutPicked ? ["Closed"] : [])].join(", ")}`,
          !!q && `Search: "${q}"`,
          hideDone === "1" && "Finished rows and components hidden",
          `${shown} of ${total} rows`,
        ]}
      />

      <FilterBar wrapUp
        count={shown}
        total={total}
        hasActive={hasActive}
        onReset={() => { setQ(""); setStage(""); setCloseoutPick(""); setHideDone(""); }}
      >
        {lineSwitch}
        <PlanViewToggle value="weekly" />
        <WeekPlanPicker plans={data.planNos} value={data.planNo} current={data.currentPlanNo} />
        <SearchBox value={q} onChange={setQ} placeholder="Search project / MO / SOI…" />
        <div className="col-span-full flex min-w-0 flex-col gap-1 text-sm sm:col-span-1 sm:flex-row sm:items-center sm:gap-1.5">
          <span className="filter-label max-sm:hidden">Dept</span>
          <div className="chip-row sm:flex sm:flex-wrap sm:gap-1">
            {stageOpts.filter((o) => o.value !== "delivered").map(deptToggle)}
            {/* Close-out sits where its column does: after the making stages, before Delivered */}
            {seeCloseout && <CloseoutPick pressed={closeoutPicked} onToggle={() => setCloseoutPick(closeoutPicked ? "" : "1")} />}
            {stageOpts.filter((o) => o.value === "delivered").map(deptToggle)}
          </div>
        </div>
        <IconToggle label={`Hide finished — the rows ${metricLabel} has finished, and in the rows left the components it has finished`} icon={EyeOff} pressed={hideDone === "1"} onClick={() => setHideDone(hideDone === "1" ? "" : "1")} />
      </FilterBar>

      {/* the component cards — each a full-width row */}
      {itemStats.length > 0 && (
        <div className={`print-keep ${RING_GRID}`}>
          {itemStats.map(({ it, need, done }) => (
            <RingCard key={it} label={it} name={ITEM_NAME[it]} color={itemColor(it)} note={doneWord(metric, it)} done={done} need={need} wide compact />
          ))}
        </div>
      )}

      {data.planNo === null ? (
        <div className="bg-surface border rounded-xl p-8 text-center text-muted">
          No weekly plans have been imported yet. Import one on the <Link href="/orders?view=weekly" className="text-brand-ink font-bold underline">Orders Registry</Link>.
        </div>
      ) : days.length === 0 ? (
        <div className="bg-surface border rounded-xl p-8 text-center text-muted">Nothing matches these filters.</div>
      ) : (
        <TableFrame className="print-flow print-fit print-tracker bg-surface border rounded-xl overflow-auto md:shrink md:min-h-0" density="own">
          <table className="w-full text-sm border-collapse" data-cols-named>
            {days.map((d) => <DayBlock prepMarks={prepMarks} key={d.iso} day={d} stages={colStages} metric={metric} q={q} seeCloseout={showCloseout} onMoMenu={rowMenu.open} />)}
          </table>
        </TableFrame>
      )}
      {rowMenu.menu && <ContextMenu x={rowMenu.menu.x} y={rowMenu.menu.y} entries={menuEntries(rowMenu.menu.payload)} target={rowMenu.menu.target} onClose={rowMenu.close} />}
      {editOf && <OrderEditModal mo={editOf} onClose={() => setEditOf(null)} />}
      {historyOf && <HistoryModal title={historyOf} query={`mo=${encodeURIComponent(historyOf)}`} onClose={() => setHistoryOf(null)} />}
    </div>
  );
}

/** Pieces made past everything this plan asks of the order — they count as
 *  done on the Plan Tracker and fill the order's next weekly plan. */
function AheadTag({ n, stage }: { n: number; stage: string }) {
  if (!(n > 0)) return null;
  return (
    <span
      className="block text-[11px] font-bold text-brand-ink whitespace-nowrap"
      title={`${n} more pcs at ${stage} past this plan's promise for the order — done on the Plan Tracker, and they fill its next weekly plan`}
    >
      +{n} ahead
    </span>
  );
}

/** A row's monthly plan added over the components the day shows — null when none is on it. */
function monthTotal(month: WeeklyPlanRow["month"], items: readonly Item[], pick: (m: WeeklyMonth) => number): number | null {
  const ms = items.map((it) => month?.[it]).filter((m): m is WeeklyMonth => !!m);
  return ms.length > 0 ? ms.reduce((n, m) => n + pick(m), 0) : null;
}

/** The monthly plan beside a row: the orders' total and what is still left of
 *  it at the measured stage. One figure when every component reads the same,
 *  else a line per component. */
function MonthCells({ month, items, stage }: { month: WeeklyPlanRow["month"]; items: readonly Item[]; stage: WeeklyStage }) {
  const shown = items.filter((it) => month?.[it]);
  const cell = (pick: (m: WeeklyMonth) => number, tone: (n: number) => string) => {
    const vals = shown.map((it) => ({ it, n: pick(month![it]!) }));
    if (vals.length === 0) return <span className="text-muted opacity-40">—</span>;
    if (vals.every((v) => v.n === vals[0].n)) return <span className={tone(vals[0].n)}>{vals[0].n}</span>;
    return vals.map((v) => (
      <span key={v.it} className="block whitespace-nowrap"><span className="text-muted text-[11px] font-semibold">{v.it}</span> <span className={tone(v.n)}>{v.n}</span></span>
    ));
  };
  return (
    <>
      <td className="px-2 py-1 text-right tabnum text-xs font-bold">{cell((m) => m.req, () => "")}</td>
      <td className="px-2 py-1 text-right tabnum text-xs font-bold">{cell((m) => m.left[stage], (n) => (n === 0 ? "text-ok-fg" : ""))}</td>
    </>
  );
}

/** One delivery day: its date as a vertical rail down the left, its own header
 *  row, then a row per project. Each day is its own <tbody> so the rail can
 *  span exactly that day's rows. */
function DayBlock({ day, stages, metric, q = "", seeCloseout = true, onMoMenu, prepMarks }: { day: WeeklyPlanDay; stages: readonly WeeklyStage[]; metric: WeeklyStage; q?: string; seeCloseout?: boolean; onMoMenu?: (e: React.MouseEvent, mo: string) => void; prepMarks?: Record<string, BomPrepMark> }) {
  // each component: Req, the stages it is made through, Close-out, then Delivered
  // — the core frame has no finishing column, its shot blast is its last stage
  const madeOf = useMemo(() => Object.fromEntries(day.items.map((it) => [it, weeklyStagesFor(it, stages).filter((s): s is MadeStage => s !== "delivered")])) as Partial<Record<Item, MadeStage[]>>, [day.items, stages]);
  const showsDelivered = stages.includes("delivered");
  const spanOf = (it: Item) => 1 + madeOf[it]!.length + (showsDelivered ? 1 : 0) + (seeCloseout ? 1 : 0);
  const metricLabel = WEEKLY_STAGES.find((o) => o.value === metric)!;
  const pct = day.req > 0 ? day.covered / day.req : null;
  const late = day.isPast && (pct ?? 1) < 1; // the delivery date passed unfinished

  // the day's heads sort and filter its own projects like a spreadsheet's
  // (components/SheetHead.tsx): a column per field, and per component its
  // promise, each stage and its Close-out closings; a component the project owes
  // nothing of today reads blank
  const sheetCols = useMemo((): SheetCols<WeeklyPlanRow> => ({
    bom: (r) => r.bom,
    mo: (r) => r.mos.join(", "),
    soi: (r) => r.soi,
    monthReq: (r) => monthTotal(r.month, day.items, (m) => m.req),
    monthLeft: (r) => monthTotal(r.month, day.items, (m) => m.left[metric]),
    done: { get: (r) => weeklyCoverage(r, metric), text: (v) => (typeof v === "number" ? `${Math.round(v * 100)}%` : "") },
    ...Object.fromEntries(day.items.flatMap((it) => [
      [`${it}:req`, (r: WeeklyPlanRow) => r.items[it]?.req ?? null],
      ...[...madeOf[it]!, ...(showsDelivered ? ["delivered" as const] : [])].map((st) => [`${it}:${st}`, (r: WeeklyPlanRow) => (r.items[it] && owedOf(r.items[it]) > 0 ? r.items[it][st] : null)]),
      [`${it}:closeout`, (r: WeeklyPlanRow) => (r.items[it] && owedOf(r.items[it]) > 0 ? r.items[it].closeout ?? null : null)],
    ])),
  }), [day.items, madeOf, showsDelivered, metric]);
  const sheet = useSheet(day.rows, sheetCols);
  // the projects whose fold was flipped (a project on several MOs) — folded
  // first, like the Cascade; a search naming one of its MOs unfolds it
  const [openMos, setOpenMos] = useState<ReadonlySet<string>>(() => new Set());
  const needle = q.trim().toLowerCase();
  const isOpen = (r: WeeklyPlanRow) => !!r.orders && openMos.has(r.bom) !== (!!needle && r.orders.some((o) => o.mo.toLowerCase().includes(needle)));
  const toggleMos = (bom: string) => setOpenMos((cur) => {
    const next = new Set(cur);
    if (next.has(bom)) next.delete(bom); else next.add(bom);
    return next;
  });
  const orderRows = sheet.rows.reduce((n, r) => n + (isOpen(r) ? r.orders!.length : 0), 0);

  // a row's component cells — the project's, or one of its orders'. Both
  // record: an order's row on its MO, a project's merged row spread over its
  // MOs in the plan's order, the week's promises first.
  const cellsOf = (r: WeeklyPlanRow, { items, finished }: Pick<WeeklyPlanMoRow, "items" | "finished">) =>
    day.items.map((it) => {
      const c = items[it];
      const span = spanOf(it);
      if (!c && finished?.includes(it)) {
        // Hide finished took it off the row: every piece it owes is through
        // the measured stage — blank, where a component not due is hatched
        return (
          <td key={it} colSpan={span} className="px-1 py-1 border-l" title={`${it} is finished at ${metricLabel.label} — hidden by Hide finished`}>
            <span className="sr-only">{it} finished at {metricLabel.label}, hidden</span>
          </td>
        );
      }
      if (!c) {
        // this project owes nothing of this component today — say so once
        return (
          // hatched, like a component an order does not need on the monthly tracker
          <td key={it} colSpan={span} className="na-cell px-1 py-1 border-l" title={`Nothing of ${it} is due from this project today`} aria-label={`${it} not due`}>
            <span className="sr-only">not due</span>
          </td>
        );
      }
      const owed = owedOf(c);
      if (owed === 0) {
        // the whole promise is N/A on the order, or the sheet already
        // asked for it earlier this week — it stays visible so the
        // plan's ask is on the sheet, but it is not work we will do
        const repeat = c.over >= c.na;
        const why = repeat
          ? `The order only needs ${c.req - c.over} of these, and the plan already asked for them earlier this week — this line repeats that promise, so it is not counted again`
          : "This component is marked N/A on the order — it will not be manufactured and does not count in any total";
        return (
          <Fragment key={it}>
            <td className="px-1 py-1 tabnum text-xs border-l text-muted line-through opacity-50" title={why}>
              {c.req}
            </td>
            <td colSpan={span - 1} className="px-1 py-1 text-[11px] font-bold text-muted opacity-60" title={why}>
              {repeat ? "Already promised earlier this week" : "N/A — not manufactured"}
            </td>
          </Fragment>
        );
      }
      return (
        <Fragment key={it}>
          <td className="px-1 py-1 tabnum text-xs font-bold border-l">
            {c.req}
            {c.na > 0 && (
              // part of the promise is N/A — the numbers run against the rest
              <span className="block text-[11px] font-normal text-muted" title={`${c.na} of ${c.req} pcs are marked N/A on the order — only ${owed} will be manufactured`}>
                N/A {c.na}
              </span>
            )}
            {c.over > 0 && (
              // the sheet asked for more than the order needs — the
              // surplus repeats an earlier day and is not work
              <span className="block text-[11px] font-normal text-muted" title={`${c.over} of ${c.req} pcs were already promised earlier this week — the order does not need them twice, so only ${owed} count here`}>
                REPEAT {c.over}
              </span>
            )}
            {c.osp > 0 && (
              <span className="block text-[11px] font-bold text-brand-ink" title={`${c.osp} pcs of this day's promise are outsourced (OSP) — made outside, not by our departments`}>
                OSP {c.osp}
              </span>
            )}
          </td>
          {madeOf[it]!.map((s) => {
            const stageWord = WEEKLY_STAGES.find((o) => o.value === s)!.label;
            return (
              <td key={s} className={`px-1 py-1 tabnum text-xs ${c[s] >= owed ? "font-bold" : ""}`} style={{ background: TINT[s] }}>
                {c[s] || <span className="text-muted opacity-40">—</span>}
                <AheadTag n={c.ahead?.[s] ?? 0} stage={stageWord} />
              </td>
            );
          })}
          {seeCloseout && (
            <CloseoutCell
              className="px-1 py-1 text-xs"
              value={c.closeout ?? 0}
              of={c.closeoutOf ?? owed}
              label={`${r.bom} · ${it}${(c.closeoutOf ?? owed) < owed ? " (the orders' own pieces; those with no MO are no order's to close)" : ""}`}
            />
          )}
          {/* Delivered comes after Closed: made, closed on the ERP, then handed over */}
          {showsDelivered && (
            <td className={`px-1 py-1 tabnum text-xs ${c.delivered >= owed ? "font-bold" : ""}`} style={{ background: TINT.delivered }}>
              {c.delivered || <span className="text-muted opacity-40">—</span>}
            </td>
          )}
        </Fragment>
      );
    });


  return (
    <SheetProvider sheet={sheet}>
    <tbody className="border-t-4 border-border-strong">
      <tr>
        {/* the date rail — spans BOTH header rows plus every project row. It
            carries the date and nothing else; today and late read as colour. */}
        <th
          rowSpan={sheet.rows.length + orderRows + 2 + (sheet.emptied ? 1 : 0)}
          // vertical text needs no width — a narrow rail buys the table columns
          className={`p-0 w-7 align-middle border-r-2 border-border-strong ${day.isToday ? "bg-brand-fill text-white" : "bg-brand-light/40"}`}
          // a delivery date that passed unfinished reads red — colour alone, no extra text
          style={late && !day.isToday ? { background: "var(--bad-bg)", color: "var(--bad-fg)" } : undefined}
        >
          <div className="mx-auto py-2 text-xs font-bold whitespace-nowrap" style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}>
            {day.label}
          </div>
        </th>
        <th rowSpan={2} className="px-2 py-1 text-left bg-brand-fill text-white align-middle">Project (BOM)<SheetButton col="bom" name="Project (BOM)" /></th>
        <th rowSpan={2} className="px-2 py-1 text-left bg-brand-fill text-white align-middle" title="The orders this project's promise is on">MO<SheetButton col="mo" name="MO" /></th>
        <th rowSpan={2} className="px-2 py-1 text-left bg-brand-fill text-white align-middle" title="Sales order item">SOI<SheetButton col="soi" name="SOI" /></th>
        <th rowSpan={2} className="px-2 py-1 bg-brand-fill text-white align-middle text-right" title="The monthly plan: what the orders are for in all — on a project's row every order its month's plan lists, on an MO's row that order">
          Month req<SheetButton col="monthReq" name="Monthly plan required" />
        </th>
        <th rowSpan={2} className="px-2 py-1 bg-brand-fill text-white align-middle text-right" title={`What is still left of the monthly plan at ${metricLabel.label}, over the whole order — whatever week it was done in`}>
          Left<SheetButton col="monthLeft" name={`Left of the monthly plan (${metricLabel.label})`} />
          <span className="block text-[11px] font-normal">{metricLabel.short}</span>
        </th>
        <th rowSpan={2} className="px-2 py-1 bg-brand-fill text-white align-middle" title={`How much of this day's promise ${metricLabel.label} has covered`}>
          Done<SheetButton col="done" name={`Done (${metricLabel.label})`} />
          <span className="block text-[11px] font-normal">{metricLabel.short}</span>
        </th>
        {day.items.map((it) => (
          <th key={it} colSpan={spanOf(it)} className="px-2 py-1 bg-brand-fill text-white border-l border-border-strong">{it}</th>
        ))}
      </tr>
      {/* each sub-header sits over the column it labels — one <th> each, never a
          joined-up string that only looks aligned */}
      <tr className="bg-brand-dark text-white text-[11px]">
        {day.items.map((it) => (
          <Fragment key={it}>
            <th data-col={`${it}:req`} className="px-1 py-0.5 font-medium border-l border-border-strong">Req<SheetButton col={`${it}:req`} name={`${ITEM_NAME[it]} required`} /></th>
            {madeOf[it]!.map((s) => (
              // the core is never painted: its shot blast is its last stage, and what it is finished by
              <th key={s} data-col={`${it}:${s}`} className="px-1 py-0.5 font-medium" title={s === "shb" && isPaintExempt(it) ? "The core frame is never painted — its shot blast is its last stage" : undefined}>
                {WEEKLY_STAGES.find((o) => o.value === s)!.short}
                <SheetButton col={`${it}:${s}`} name={`${ITEM_NAME[it]} ${WEEKLY_STAGES.find((o) => o.value === s)!.label.toLowerCase()}`} />
              </th>
            ))}
            {seeCloseout && <th data-col={`${it}:closeout`} className="closeout-col px-1 py-0.5 font-medium" title="Closed — the day's orders' Delivered when this column was opened, plus their Closing rows ticked Done since, each on the MO it was recorded against, filling the earliest promise first">Closed<SheetButton col={`${it}:closeout`} name={`${ITEM_NAME[it]} closed`} /></th>}
            {showsDelivered && (
              <th data-col={`${it}:delivered`} className="px-1 py-0.5 font-medium" title="Delivered — what was handed over to PF01, typed on the monthly Plan Tracker">
                {WEEKLY_STAGES.find((o) => o.value === "delivered")!.short}<SheetButton col={`${it}:delivered`} name={`${ITEM_NAME[it]} delivered`} />
              </th>
            )}
          </Fragment>
        ))}
      </tr>

      {sheet.emptied && (
        <tr><td colSpan={6 + day.items.reduce((n, it) => n + spanOf(it), 0)} className="p-0"><SheetEmpty sheet={sheet} /></td></tr>
      )}
      {sheet.rows.map((r) => {
        const cov = weeklyCoverage(r, metric);
        const orders = r.orders ?? [];
        const open = isOpen(r);
        // the components an order owes today with no material registered (Fabrication)
        return (
          <Fragment key={r.bom}>
          {/* opened into its MOs: the project and its orders in one frame (the Cascade in app/globals.css) */}
          <tr
            className={`text-center border-t transition-colors ${orders.length > 0 ? `casc-head ${open ? "is-open" : ""}` : "hover:bg-brand-light/20"}`}
            // a project of one order is that order's row
            onContextMenu={onMoMenu && r.mos.length === 1 ? (e) => onMoMenu(e, r.mos[0]) : undefined}
          >
            <td className="px-2 py-1 text-left whitespace-nowrap font-bold">
              {r.urgent && <IconTag kind="urgent" className="mr-1" />}
              {/* the code opens its orders on the monthly Plan Tracker — only
                  that sheet's own links open the Trace */}
              <Link
                href={orderHref({ bom: r.bom, line: "TR" })}
                className="text-brand-ink hover:underline"
                title={`${r.soi ? r.soi + " · " : ""}Open ${r.bom} on the Plan Tracker`}
              >
                {r.bom}
              </Link>
              {prepMarks && <span className="ml-1 inline-flex align-middle"><BomPrepTag line="TR" bom={r.bom} mark={prepMarks[bomPrepKey(r.bom)]} readOnly /></span>}
            </td>
            <td className="px-2 py-1 text-left text-xs font-semibold">
              {orders.length > 0 ? (
                // several orders: the project's row folds them, like the Cascade's BOM groups
                <button
                  type="button"
                  onClick={() => toggleMos(r.bom)}
                  aria-expanded={open}
                  className={`print-as-text whitespace-nowrap rounded px-1 font-bold hover:underline text-brand-ink`}
                  title={`${open ? "Fold" : "Show"} the ${orders.length} MO${orders.length === 1 ? "" : "s"} of ${r.bom} — ${orders.map((o) => o.mo).join(", ")}`}
                >
                  <span className={`inline-block mr-1 transition-transform duration-150 ${open ? "rotate-90" : ""}`} aria-hidden>▶</span>
                  {orders.length} MO{orders.length === 1 ? "" : "s"}
                  <span className="sr-only"> of {r.bom}</span>
                </button>
              ) : r.mos.length === 0 ? <span className="text-muted">—</span> : r.mos.map((mo) => (
                <MoCode key={mo} mo={mo} className="block w-fit" />
              ))}
            </td>
            <td className="px-2 py-1 text-left whitespace-nowrap">
              <Soi soi={r.soi} />
            </td>
            <MonthCells month={r.month} items={day.items} stage={metric} />
            <td className={`px-2 py-1 tabnum font-bold ${pctClass(cov)}`}>
              {cov === null ? <span className="text-muted opacity-40">—</span> : `${Math.round(cov * 100)}%`}
            </td>
            {cellsOf(r, r)}
          </tr>
          {open && orders.map((o, i) => {
            const oCov = weeklyCoverage(o, metric);
            return (
              <tr key={o.mo} className={`text-center transition-colors casc-row ${i === orders.length - 1 ? "casc-end" : ""}`} onContextMenu={onMoMenu ? (e) => onMoMenu(e, o.mo) : undefined}>
                <td className="px-2 py-1 text-left whitespace-nowrap text-muted">
                  <CornerDownRight size={12} className="inline ml-2 text-muted" aria-hidden />
                  <span className="sr-only">Order of {r.bom}</span>
                  {o.urgent && <IconTag kind="urgent" className="ml-1" />}
                </td>
                <td className="px-2 py-1 text-left text-xs font-semibold">
                  <MoCode mo={o.mo} className="block w-fit" />
                </td>
                <td className="px-2 py-1" />
                <MonthCells month={o.month} items={day.items} stage={metric} />
                <td className={`px-2 py-1 tabnum font-bold ${pctClass(oCov)}`}>
                  {oCov === null ? <span className="text-muted opacity-40">—</span> : `${Math.round(oCov * 100)}%`}
                </td>
                {cellsOf(r, o)}
              </tr>
            );
          })}
          </Fragment>
        );
      })}
    </tbody>
    </SheetProvider>
  );
}
