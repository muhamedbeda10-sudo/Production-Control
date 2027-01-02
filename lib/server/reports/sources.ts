import "server-only";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { formatDayShort } from "@/lib/domain/format";
import { isoOf } from "@/lib/domain/dates";
import { round1 } from "@/lib/domain/shifts";
import { DOWNTIME_REASONS, stopsPareto } from "@/lib/domain/downtime";
import { LINE_LABEL, PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { Item } from "@/lib/domain/constants";
import type { SourceId } from "@/lib/domain/reports/sources";
import type { Row } from "@/lib/domain/reports/template";
import { ENG, closedNoPaperOf, orderPartsOf, weekCompsOf } from "@/lib/tracking/engine";
import { delayedBomRows } from "@/lib/tracking/delayedBoms";
import { mtrLive } from "@/lib/tracking/mtrView";
import { componentName, componentWords } from "@/lib/domain/componentName";
import { moWaitsOn } from "@/lib/domain/rules/stageWaits";
import { lvBendingIsCutting } from "@/lib/domain/rules/lvBending";
import { LV_PANELS, RECORD_STAGES, routingOf } from "@/lib/domain/rules/routing";
import { partsOfBom } from "@/lib/tracking/orderParts";
import { FAST_FIELD_IDS, FAST_FIELDS, figureOf } from "@/lib/domain/fastAction";
import { fastActionSheet } from "@/lib/server/fastAction";
import { designOf, designStages, FACT_SHIFT, reportBending } from "@/lib/tracking/facts";
import { mappedModels, partsNamesOf } from "@/lib/tracking/partsMap";
import type { PlanOrderLine, TrackingResult } from "@/lib/tracking/engine/result";
import type { OrderParts } from "@/lib/tracking/engine/types";
import { TX_PART } from "@/lib/tracking/engine/inputs/tables";
import { monthLabel } from "@/lib/tracking/engine/dates";
import { DAY_STEPS, DASH_STAGES, dashMonths, dashView, trackerStagePick, type DashLine } from "@/lib/tracking/dashboard";
import { daysLateOf, managementReport, reasonOf, reportRows } from "@/lib/tracking/managementReport";
import { kpiRows } from "@/lib/tracking/kpis";
import { targetRows } from "@/lib/tracking/plantSettings";
import { plantSettings } from "@/lib/server/plantSettings";
import { targetOn, targetState } from "@/lib/domain/rules/targets";
import {
  engineAssemblyReadiness, engineDelivery, engineDeliveryRisk, engineNotSupplied, engineStuckWork, engineTracker, engineWipAging, extraWorkOf, logView, machineOutputView, mtrPageView,
  mtrReconcileView, noAttendanceOfDay, reportFor,
} from "@/lib/server/tracking";
import { prisma } from "@/lib/db";
import { stopHoursByWindow, stopHoursIn } from "@/lib/server/downtime";
import { dashboardTrendOf } from "@/lib/server/dashboardTrend";
import { dayReadiness } from "@/lib/server/dayReadiness";
import { kpisOf } from "@/lib/server/kpis";
import { dataQualityKept } from "@/lib/server/dataQuality";
import { machineOutput } from "@/lib/tracking/machineOutput";
import { dayFacts, factPaperRows, factPartRows, factStageRows, shiftFacts } from "@/lib/server/facts";
import { deptsCompare, handedCompare } from "@/lib/server/monthCompare";
import type { Compared, DeptCompared, Sides } from "@/lib/tracking/monthCompare";
import { dayThings } from "@/lib/server/threeThings";
import { bottlenecksView, componentFinishView, forecastAccuracyView } from "@/lib/server/componentFlow";
import type { ByLine } from "@/lib/tracking/watchList";
import { withShotWait } from "@/lib/tracking/assemblyReadiness";
import { missingPartsOf } from "@/lib/tracking/missingParts";
import { ASK_STATE_LABEL } from "@/lib/domain/deptAsks";
import { delaysView } from "@/lib/server/delays";
import { deptAsks } from "@/lib/server/deptAsks";
import { machinePlan } from "@/lib/server/machinePlan";
import { followedOrders } from "@/lib/server/orderFollow";
import { bomTrees } from "@/lib/server/bomTree";
import { dayTree } from "@/lib/server/dayTree";
import { outsideFeed } from "@/lib/server/todayPage";
import { fitWords } from "@/lib/tracking/looseFits";
import { faultSays, shortName } from "@/lib/tracking/treeSays";
import { finishedOrders, workingOn } from "@/lib/server/ordersNow";
import { plansOverview } from "@/lib/server/plansPage";
import { STATION_LABEL } from "@/lib/domain/stationList";
import { queueLength } from "@/lib/domain/rules/queues";
import { GRID_STATE } from "@/lib/domain/planGrid";
import { planGrids } from "@/lib/server/planGrid";
import { monthPlans, planNeeds, weekPlan } from "@/lib/server/planViews";
import { weekRealityOf } from "@/lib/server/weekReality";
import { realityKey } from "@/lib/domain/weekReality";
import { oncePerInputs } from "@/lib/server/perInputs";
import { CLOSING_LABEL, FINISHED_LABEL, OFF_LABEL } from "@/lib/tracking/ordersNow";
import { TX_ITEM_PART } from "@/lib/tracking/oldTracker";
import { ROAD_LABEL } from "@/lib/tracking/planRoads";
import type { WeeklyPlanCell } from "@/lib/domain/weeklyPlanView";

// The report sources' loaders (ADR 0107, #802): each reads what the engine and the screens already compute (the
// Dashboard's run, the Management report's rows, the KPIs, the Log, the MTR, the stops, Data quality) into flat rows
// with the columns lib/domain/reports/sources.ts names. No figure of their own: a sum or a share is the runner's, over
// these rows. A new kind of data is a new loader here and a catalogue entry there.

/** What a loader is asked for: the report's day (a recorded day, or the period's last), its period, shift and plan month. */
export interface SourceArgs { day: string; from: string; to: string; shift: "full" | "day" | "night"; month: string | null; now: Date }

const DASH_LINE: Record<DashLine, ProductLine> = { TX: "TR", LV: "LV", MB: "MB" };
const lineName = (l: ProductLine) => LINE_LABEL[l];

/** The day's run (whole day: the run its facts are built from), its plan month (null = all) and its views: the to-date
 *  figures of the day sources of one report. A shift's own figures are the facts' (#1104): no source runs a shift. */
async function dayRun(a: SourceArgs) {
  const rep = await reportFor(a.day, "full");
  if (!rep?.out.result || rep.rd === null || isoOf(rep.rd) !== a.day) return null;
  const months = dashMonths(rep.out, ENG.monthsSort as (l: string[]) => string[]);
  const month = a.month && months.includes(a.month) ? a.month : null;
  return { rep, month, v: dashView(rep.out, month) };
}

async function lines(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  if (!run) return [];
  const summary = new Map(managementReport(run.rep.out).lines.map((l) => [l.summary.line, l.summary]));
  const blocks = orderPartsOf(run.rep.out).filter((b) => !run.month || b.month === run.month);
  return run.v.lines.map((l) => {
    const line = DASH_LINE[l.key];
    // the stage most open MOs wait at (their first component stage with pieces left), and the MOs missing parts
    const open = blocks.filter((b) => b.line === l.key && b.status !== "Finished" && b.plannedQty > 0);
    const waiting = new Map<string, Set<string>>();
    for (const b of open) for (const c of b.components) {
      const s = c.stages.find((x) => x.left > 0 && x.stage && x.stage !== "Delivery");
      if (s) waiting.set(s.stage, (waiting.get(s.stage) ?? new Set()).add(b.mo));
    }
    const top = [...waiting].sort((x, y) => y[1].size - x[1].size)[0];
    const missing = new Set(open.filter((b) => b.components.some((c) => c.stages.some((s) => s.stage !== "Delivery" && s.parts.some((p) => p.missing)))).map((b) => b.mo)).size;
    const w = summary.get(line);
    const made = w && !w.none ? w.madeOnDay : null;
    return {
      line, lineName: l.name, mos: l.mos, open: l.open, planned: l.none ? null : l.planned, done: l.none ? null : l.done, remaining: l.none ? null : l.remaining,
      complete: l.complete, achievement: l.achievement, delayed: l.none ? null : l.delayed, inProgress: l.inProgress, finished: l.finished,
      madeOnDay: made, madeDay: w && !w.none ? w.madeDay : null, madeNight: w && !w.none ? w.madeNight : null, suppliedOnDay: w?.suppliedOnDay ?? null,
      target: l.target || null, outputVsTarget: made !== null && l.target ? made / l.target : null, diff: made !== null && l.target ? made - l.target : null,
      waitingStage: top?.[0] ?? null, waitingPick: top ? trackerStagePick(l.key, top[0]) : null, waitingMos: top?.[1].size ?? null, missingMos: missing,
      none: l.none ? "yes" : "",
    };
  });
}

async function shiftStages(a: SourceArgs): Promise<Row[]> {
  const f = await shiftFacts(a.day, FACT_SHIFT[a.shift]);
  if (!f) return [];
  const by = new Map(f.stages.map((x) => [x.stage, x]));
  return DAY_STEPS.map(([stage, word]) => {
    const x = by.get(stage), day = x?.dayPieces ?? 0, night = x?.nightPieces ?? 0;
    return { stage, word, pieces: x?.pieces ?? 0, day, night, split: a.shift === "full" ? `Day ${day} · Night ${night}` : `${FACT_SHIFT[a.shift]} shift` };
  });
}

async function shiftRun(a: SourceArgs): Promise<Row[]> {
  const f = await shiftFacts(a.day, FACT_SHIFT[a.shift]);
  if (!f) return [];
  const [stops, noAtt] = await Promise.all([
    stopHoursIn(a.day, a.day, a.now).catch(() => null),
    noAttendanceOfDay(a.day, a.shift === "full" ? undefined : FACT_SHIFT[a.shift]).catch(() => []),
  ]);
  const d = f.summary;
  return [{
    machines: d.machines, entries: d.entries, flagged: d.issues || null, stopHours: stops ? round1(stopsPareto(stops).unplannedH) : null,
    present: d.present, presentTR: d.presentTR, presentLV: d.presentLV, absent: d.absent, noAttendance: noAtt.length, supplied: d.supplied, mtrLines: d.mtrLines,
  }];
}

const daysIn = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

async function unitsByDay(a: SourceArgs): Promise<Row[]> {
  const trend = await dashboardTrendOf(a.to, daysIn(a.from, a.to));
  if (!trend) return [];
  return trend.flatMap((t) => t.points.map((p) => ({
    day: p.day, label: formatDayShort(p.day), line: t.line, lineName: t.name, state: p.state, made: p.made, target: p.target, diff: p.diff,
  })));
}

async function orders(a: SourceArgs): Promise<Row[]> {
  const rep = await reportFor(a.day, "full");
  if (!rep?.out.result || rep.rd === null || isoOf(rep.rd) !== a.day) return [];
  // where each MO waits (#1078): its components' first stage with units left, off the whole day's Parts window; per BoM
  // (Beda 16-12: the Delayed MOs page a row per BoM) the same over the BoM's MOs of the same status, pooled (`partsOfBom`)
  const blocks = new Map(orderPartsOf(rep.out).map((b) => [b.key, b]));
  const rows = reportRows(managementReport(rep.out)).map((r) => {
    const b = blocks.get(r.key.slice(r.key.indexOf("|") + 1));
    return { r, b, bom: (b?.bom || b?.fgBom || r.fg || "").trim() || null };
  });
  const pools = new Map<string, OrderParts[]>();
  for (const { r, b, bom } of rows) if (b && bom && r.status !== "Completed") {
    const k = `${r.line}\u0000${r.status}\u0000${bom.toLowerCase()}`;
    pools.set(k, [...pools.get(k) ?? [], b]);
  }
  const bomWaits = new Map([...pools].map(([k, bs]) => [k, moWaitsOn(partsOfBom(k, bs)?.components ?? [], RECORD_STAGES)]));
  return rows.map(({ r, b, bom }) => ({
    ...r, lineName: lineName(r.line), daysLate: r.status === "Delayed" ? daysLateOf(r, a.day) : null, bom,
    waitingOn: r.status === "Completed" ? null : moWaitsOn(b?.components ?? [], RECORD_STAGES),
    bomWaitingOn: bom ? bomWaits.get(`${r.line}\u0000${r.status}\u0000${bom.toLowerCase()}`) ?? null : null,
    expectedHow: r.expected ? (r.expectedTyped ? "typed" : "computed") : null, expectedTyped: r.expectedTyped ? r.expected : null, cause: r.status === "Delayed" ? reasonOf(r) : null,
  }));
}

/** The Delayed MOs page a row per BoM (#1083): `delayedBomRows` over the whole day's report rows, Parts window and week days. */
async function delayedBoms(a: SourceArgs): Promise<Row[]> {
  const rep = await reportFor(a.day, "full");
  if (!rep?.out.result || rep.rd === null || isoOf(rep.rd) !== a.day) return [];
  return delayedBomRows(reportRows(managementReport(rep.out)), orderPartsOf(rep.out), weekCompsOf(rep.out), a.day).map((r) => ({ ...r, lineName: lineName(r.line) }));
}

async function delivery(a: SourceArgs): Promise<Row[]> {
  const [d, ready] = await Promise.all([engineDelivery(a.now), engineAssemblyReadiness(a.now).catch(() => null)]);
  if (!d) return [];
  return d.lines.map((l) => {
    const b = ready?.byLine[l.line].find((r) => r.blocker);
    return {
      line: l.line, lineName: lineName(l.line),
      onTime: l.onTime?.pct ?? null, onTimeText: !l.onTime ? "Not available" : l.onTime.pct === null ? "Nothing due" : null,
      onTimeQty: l.onTime?.onTime ?? null, qtyDue: l.onTime?.qtyDue ?? null, covered: l.onTime?.covered ?? null, dueLines: l.onTime?.lines ?? null,
      overdueQty: l.overdue.qty, overdueMos: l.overdue.mos, oldestDue: l.overdue.oldestDue,
      atRiskQty: l.atRisk.qty, atRiskMos: l.atRisk.mos, unassessed: l.atRisk.unassessed || null,
      kits: l.kits.pct, kitsText: l.kits.pct === null ? "Nothing due" : null, kitsReady: l.kits.ready, kitsNeed: l.kits.need,
      blocker: b?.blocker ? `${b.mo}: ${b.blocker.component} at ${b.blocker.stage}` : null, blockerMo: b?.mo ?? null, blockerHref: b?.href ?? null,
      asOf: d.asOf, riskTo: d.riskTo,
    };
  });
}

const KPI_FORMAT = { integer: "int", percent: "pct", decimal: "num" } as const;

async function kpis(a: SourceArgs): Promise<Row[]> {
  const periods = await kpisOf(a.day, a.now);
  if (!periods) return [];
  return periods.flatMap((p) => {
    const label = `${p.kind === "week" ? "Week" : "Month"} ${formatDayShort(p.from)} – ${formatDayShort(p.to)} · ${p.workingDays} working days`;
    const s = p.stops;
    const stops = s.hours > 0 ? `${s.hours} machine-hours lost to unplanned stops${s.topCause ? `; most by ${s.topCause}` : ""}${s.topMachine ? `, most on ${s.topMachine}` : ""}.` : "No unplanned machine stop recorded in the period.";
    return kpiRows(p).flatMap((r, i) => PRODUCT_LINES.map((line) => ({
      period: p.kind, periodLabel: label, line, lineName: lineName(line), kpi: r.kpi, how: r.how, value: r.values[line], format: KPI_FORMAT[r.format], order: i, stops,
    })));
  });
}

/** The engine's closed list of the day (whole day): what a later stage or the MTR closed with its own papers short. */
async function closedNoPaper(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  if (!run) return [];
  return closedNoPaperOf(run.rep.out).map((r) => ({
    line: DASH_LINE[r.line], lineName: lineName(DASH_LINE[r.line]), planLine: r.lineLabel, mo: r.mo, fgBom: r.fgBom, component: r.component,
    partsNo: r.partsNo, part: r.part || null, stage: r.stage, dept: r.dept, unit: r.unit, papers: r.papers, counted: r.counted, short: r.short,
    newOnDay: r.newOnDay === "" ? null : r.newOnDay, closedBy: r.closedBy || null, closedByQty: r.closedByQty === "" ? null : r.closedByQty,
    since: r.since === "" ? null : isoOf(r.since), kind: r.partsNo !== null ? "part" : r.stage === "Shot Blasting" ? "shot blasting" : "component",
  }));
}

async function stageDone(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  if (!run) return [];
  return run.v.stages.flatMap((s) => s.cells.map((c, k) => ({
    line: DASH_LINE[s.line], lineName: s.name, stage: DASH_STAGES[k], share: c.share, text: c.share === null ? null : c.text, pick: trackerStagePick(s.line, DASH_STAGES[k]),
  })));
}

async function componentProgress(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  if (!run) return [];
  return run.v.heat.flatMap((h) => {
    const name = run.v.lines.find((l) => l.key === h.line)?.name ?? h.line;
    return h.rows.flatMap((r) => r.cells.map((c, k) => ({
      line: DASH_LINE[h.line], lineName: name, component: r.name, stage: h.stages[k], share: c, pick: trackerStagePick(h.line, h.stages[k]),
    })));
  });
}

const shiftKept = (a: SourceArgs, shift: string) => a.shift === "full" || shift === FACT_SHIFT[a.shift];

async function papers(a: SourceArgs): Promise<Row[]> {
  const v = await logView(a.from, a.to);
  return (v?.entries ?? []).filter((e) => !e.voided && shiftKept(a, e.shift)).map((e) => ({
    day: e.day, shift: e.shift, line: e.line, lineName: lineName(e.line), stage: e.stage, machine: e.machine, fg: e.fg, bom: e.bom, mo: e.mo || e.placedMo,
    part: e.part, partsNo: e.partsNo, qty: e.qty, placed: e.placed, placedOk: e.placedOk ? "yes" : "no", note: e.note,
  }));
}

async function attendance(a: SourceArgs): Promise<Row[]> {
  const v = await logView(a.from, a.to);
  return (v?.att ?? []).filter((e) => shiftKept(a, e.shift)).map((e) => ({ day: e.day, shift: e.shift, dept: e.dept, present: e.present, absent: e.absent, overtime: e.overtime }));
}

async function stops(a: SourceArgs): Promise<Row[]> {
  const n = daysIn(a.from, a.to);
  const windows = Array.from({ length: n }, (_, i) => { const d = addDaysISO(a.from, i); return { from: d, to: d }; });
  const per = await stopHoursByWindow(windows, a.now);
  return per.flatMap((rows, i) => rows.map((r) => ({
    day: windows[i].from, dept: r.dept, machine: r.machine, reasonCode: r.reasonCode, reason: r.reason,
    cause: DOWNTIME_REASONS.find((c) => c.code === r.reasonCode)?.label ?? "Not coded",
    planned: DOWNTIME_REASONS.find((c) => c.code === r.reasonCode)?.planned ? "yes" : "no", hours: round1(r.hours),
  })));
}

async function mtr(a: SourceArgs): Promise<Row[]> {
  const v = await mtrPageView(a.from, a.to);
  return v.rows.filter(mtrLive).map((r) => ({ day: r.day || null, soi: r.soi, msn: r.msn, product: r.product, code: r.code, mtrNo: r.mtrNo, qty: r.qty, status: r.status, mo: r.mo }));
}

async function extraWork(a: SourceArgs): Promise<Row[]> {
  return (await extraWorkOf(a.from, a.to)).filter((e) => !e.voided && shiftKept(a, e.shift)).map((e) => ({
    day: e.day, shift: e.shift, line: e.line, lineName: lineName(e.line), kind: e.extra ?? "", stage: e.stage, machine: e.machine, fg: e.fg, part: e.part, partsNo: e.partsNo, qty: e.qty, mo: e.mo, note: e.note,
  }));
}

/** The Fast Action Meeting sheet (#1443); `cells` and `own` go with the row to the form that types over it. */
async function fastAction(a: SourceArgs): Promise<Row[]> {
  return ((await fastActionSheet(a.day)) ?? []).map((r) => {
    const n = (v: string) => { const x = figureOf(v); return typeof x === "number" ? x : null; }, asked = n(r.cells.target), made = n(r.cells.actual);
    return {
      row: r.id, section: r.section, centre: r.centre, centreName: r.name, work: r.work, station: `${r.work} · ${r.name.replace(/^SF-(LV|MB) /, "")}`, ...Object.fromEntries(FAST_FIELD_IDS.map((f) => [f, r.cells[f] || null])),
      asked, made, share: asked && made !== null ? made / asked : null, typed: r.typed.map((f) => FAST_FIELDS[f]).join(", ") || null,
      own: JSON.stringify(r.own),
    };
  });
}

/** The whole day's run of the day asked, or null when the day has no run of its own. */
async function dayResult(a: SourceArgs) {
  const rep = await reportFor(a.day, "full");
  return rep?.out.result && rep.rd !== null && isoOf(rep.rd) === a.day ? rep.out.result : null;
}

async function departments(a: SourceArgs): Promise<Row[]> {
  const f = await shiftFacts(a.day, FACT_SHIFT[a.shift]);
  return (f?.depts ?? []).map((d) => {
    const line = DASH_LINE[d.group as DashLine], shown = d.shownNum ?? d.shownText;
    return {
      line, lineName: lineName(line), dept: d.dept, stage: d.stage, component: d.component, label: d.label,
      units: d.units, pieces: d.pieces || null, shown, shownFormat: typeof shown === "number" ? "int" : "text", target: d.target, counted: d.counted, achieved: d.achieved,
      // a figure opens its paper rows only when it has some
      fig: d.fig || null, figTitle: d.figTitle, behind: d.figTitle ? "records" : d.stage === "Delivery" && shown !== null ? "mtr" : null,
      // the Sources table of its units (its pieces short of a whole unit are on day-pcs, Beda 21-12)
      drill: d.figTitle ? (d.units === null ? "day-pcs" : d.stage === "Shot Blasting" ? "shot-units" : "units-mos") : null,
    };
  });
}

/** The pieces behind the Daily Report cells, one row a cell x MO / BoM x part (#1245, Beda 22-12: a part was a row a
 *  paper, with its number only): the part by its name on the parts map, its design the BoM of its MO (#1250). Each shift's
 *  share: the night's own pieces, and the rest the day's (the oldest pieces go into the units first, so what is left of a
 *  day holds all that is left of its night). */
async function deptPieces(a: SourceArgs): Promise<Row[]> {
  const f = await shiftFacts(a.day, FACT_SHIFT[a.shift]);
  if (!f?.depts.some((d) => d.loose.length)) return [];
  const [night, rep] = await Promise.all([a.shift === "full" ? shiftFacts(a.day, "Night") : null, reportFor(null, "full")]);
  type Dept = (typeof f.depts)[number];
  const keyOf = (d: Dept, x: Dept["loose"][number]) => [d.group, d.dept, d.stage, d.component, x.ref, x.part].join("\u0000");
  const sums = (depts: readonly Dept[] | undefined) => {
    const out = new Map<string, number>();
    for (const d of depts ?? []) for (const x of d.loose) out.set(keyOf(d, x), (out.get(keyOf(d, x)) ?? 0) + x.pcs);
    return out;
  };
  const whole = (n: number) => Math.round(n * 100) / 100; // a piece shared over parts leaves a float's dust
  const all = sums(f.depts), byNight = sums(night?.depts);
  const pmap = rep?.inp.pmap ?? [], named = partsNamesOf(pmap), mapped = mappedModels(pmap);
  const bare = (part: string) => /^Part ([\d\s,|/+&-]+)$/.exec(part)?.[1]; // a bare Parts #: a unit's leftovers are named already
  // a paper that names its MO: its order's BoM and FG, never another design's part of the same number
  // (a unit's leftovers name it by its number alone, "MO 45410")
  const moNo = (mo: string) => mo.replace(/^.*(\/|MO )/i, "").toLowerCase();
  const byMo = f.depts.some((d) => d.loose.some((x) => !mapped.has(x.ref.toLowerCase())))
    ? new Map((await dayFacts(a.day))?.stages.map((st) => [moNo(st.mo), { bom: st.bom, fg: st.fg }])) : new Map<string, { bom: string; fg: string }>();
  const nameOf = (d: Dept, x: Dept["loose"][number]) => {
    const no = bare(x.part), model = mapped.has(x.ref.toLowerCase()) ? { bom: x.ref, fg: x.ref } : byMo.get(moNo(x.ref));
    return no && model ? `Part ${withoutCodes(named({ ...model, part: d.component, partsNo: no, stage: d.stage })) || no}` : x.part;
  };
  const rows = new Map<string, Row>();
  for (const d of f.depts) for (const x of d.loose) {
    const k = keyOf(d, x), line = DASH_LINE[d.group as DashLine], pieces = all.get(k) ?? 0, atNight = a.shift === "day" ? 0 : a.shift === "night" ? pieces : byNight.get(k) ?? 0, order = byMo.get(moNo(x.ref));
    if (!rows.has(k)) rows.set(k, {
      line, lineName: lineName(line), dept: d.dept, stage: d.stage, component: d.component, label: d.label, mo: x.ref || null, design: (order && designOf(order)) || x.ref || null, part: nameOf(d, x),
      day: whole(pieces - atNight) || null, night: whole(atNight) || null, pieces: whole(pieces),
    });
  }
  return [...rows.values()];
}

const AREA_NAME = { TR: "Transformers", LV: "LV panels & meter boxes" } as const;

async function deptAttendance(a: SourceArgs): Promise<Row[]> {
  const f = await shiftFacts(a.day, FACT_SHIFT[a.shift]);
  return (f?.attendance ?? []).map(({ area, ...d }) => ({ area, areaName: AREA_NAME[area as keyof typeof AREA_NAME], ...d }));
}

/** A part's names without the drawing codes typed after them ("SM box · 402-07-MB-00083 (blank)" -> "SM box"), so an
 *  item reads short (Beda 16-12, Machine Logs). */
const withoutCodes = (names: string) => names.replace(/\s*·\s*\d{3}-\d{2}-[A-Z]+-\d+[^·]*?(?=\s+·|$)/g, "").trim();

async function machineLog(a: SourceArgs): Promise<Row[]> {
  const f = await shiftFacts(a.day, FACT_SHIFT[a.shift]);
  // the Parts # named off the parts maps, as the Log names them (#1061, Beda 16-12: what each machine made by name)
  return (f?.machines ?? []).map((m) => {
    const line = screenLineOf(m.line);
    return {
      stage: m.stage, machine: m.machine, line, lineName: line ? lineName(line) : null, sub: m.line, fgBom: m.fgBom, mo: m.mo || null, component: m.part, parts: m.parts,
      partNames: m.partNames, item: `${m.part}${m.partNames ? ` · ${withoutCodes(m.partNames)}` : " · whole"}`,
      // where it was made: the stage and its machine (a stage's own work when none), Beda 16-12: a group per machine
      station: m.machine && m.machine !== "(no machine)" ? `${m.stage} · ${m.machine}` : String(m.stage ?? ""),
      day: m.dayPcs || null, night: m.nightPcs || null, total: m.dayPcs + m.nightPcs, key: m.key, figTitle: m.figTitle,
    };
  });
}

async function records(a: SourceArgs): Promise<Row[]> {
  const f = await shiftFacts(a.day, FACT_SHIFT[a.shift]);
  // component = its part's component under the name the report's Part slicer reads (a Daily cell's drill to its rows, #1225)
  return (f?.records ?? []).map(({ recShift, ...x }) => ({ ...x, shift: recShift, mo: x.mo || null, kva: x.kva || null, partsNo: x.partsNo || null, component: x.part || null }));
}

const MTR_COMP: Record<string, string> = { Core: "core", "Top Cover": "topCover", Tank: "tank", "Cable Box": "cableBox" };

async function mtrWeek(a: SourceArgs): Promise<Row[]> {
  const w = (await dayResult(a))?.production.mtrWeek;
  if (!w) return [];
  const weekLabel = `Week ${w.week} plan vs supplied · ${formatDayShort(w.from)} to ${formatDayShort(w.to)}`;
  // what the MTR sent on the day itself, per MO, else per SOI + BoM (an MTR row often has no MO): the rows to light (#1086)
  const k = (...xs: unknown[]) => xs.map((x) => String(x ?? "").trim().toLowerCase()).join("\u0000");
  const sent = new Map<string, Map<string, number>>(); // key -> item (the MTR's product) -> pieces
  for (const r of (await mtrPageView(a.day, a.day)).rows) if (mtrLive(r)) {
    const key = r.mo ? k("mo", r.mo) : k("sb", r.soi, r.msn); // MSN = the BoM
    const items = sent.get(key) ?? new Map<string, number>();
    items.set(r.product, (items.get(r.product) ?? 0) + (Number(r.qty) || 0));
    sent.set(key, items);
  }
  // the items an MTR row of the day sent for the plan row, with their pieces ("Tank 3 · Top Cover 2", #1094)
  const sentOf = (x: { mo?: string | null; soi: string; bom: string }) => {
    const all = new Map<string, number>();
    for (const m of [x.mo ? sent.get(k("mo", x.mo)) : undefined, sent.get(k("sb", x.soi, x.bom))]) for (const [it, q] of m ?? []) all.set(it, (all.get(it) ?? 0) + q);
    return { qty: [...all.values()].reduce((t, q) => t + q, 0) || null, items: [...all].map(([it, q]) => `${it} ${q}`).join(" · ") || null };
  };
  return w.rows.map((x) => ({
    week: w.week, weekLabel, soi: x.soi, mo: x.mo || null, bom: x.bom, due: x.due, supplied: x.supplied, gap: x.gap, status: x.status, dueIn: x.dueIn || null,
    suppliedDay: sentOf(x).qty, sentItems: sentOf(x).items,
    ...Object.fromEntries(x.comps.map((c) => [MTR_COMP[c.component] ?? c.component, `${c.supplied} / ${c.due}`])),
  }));
}

/** The day's checks before its figures go out (lib/server/dayReadiness.ts). */
async function checks(a: SourceArgs): Promise<Row[]> {
  const ready = await dayReadiness(a.day, a.shift, a.now);
  return ready.items.map((i) => ({ level: i.level === "blocked" ? "Blocked" : "Needs review", source: i.source, count: i.count, what: i.what, href: i.href }));
}

async function quality(a: SourceArgs): Promise<Row[]> {
  const q = await dataQualityKept(a.now);
  return (q?.issues ?? []).map((i) => ({ severity: i.severity, source: i.source, line: i.line, mo: i.mo, model: i.model, stage: i.stage, qty: i.qty, unit: i.unit, day: i.day, what: i.what, fix: i.fix, href: i.href }));
}


// ── the app's screens as sources (#832): each a flat read of the screen's own feed ─────────────────────────────────

/** The Plan Tracker's MOs of the day's run (the plan month picked): the Parts window's blocks with their line. */
async function moBlocks(a: SourceArgs) {
  const run = await dayRun(a);
  if (!run) return [];
  return orderPartsOf(run.rep.out).filter((b) => !run.month || b.month === run.month).map((b) => ({ b, line: DASH_LINE[b.line as DashLine] ?? null }));
}

/** A stage's short word on the plans' heads (the old MO Items and plan tabs). */
const STAGE_SHORT: Record<string, string> = { Cutting: "CUT", Bending: "BEND", Pressing: "PRESS", Welding: "WELD", Painting: "PAINT", Delivery: "DLV" };

/** The day's MO facts (#1104) of the plan month picked: the Plan Tracker's grid as the whole day's run gave it. */
async function moFacts(a: SourceArgs) {
  const f = await dayFacts(a.day);
  if (!f) return null;
  const inMonth = <T extends { month: string }>(r: T) => !a.month || r.month === a.month;
  return { stages: f.stages.filter(inMonth), parts: f.parts.filter(inMonth) };
}
/** An order x component x stage's key among the facts. */
const stageKey = (r: { orderKey: string; component: string; stage: string }) => [r.orderKey, r.component, r.stage].join("\u0000");

/** The day's additions of the shift picked (the other shift's empty). */
const madeOf = (a: SourceArgs, st: { madeDay: number; madeNight: number }) => {
  const madeDay = a.shift === "night" ? null : st.madeDay || null, madeNight = a.shift === "day" ? null : st.madeNight || null;
  return { madeDay, madeNight, today: (madeDay ?? 0) + (madeNight ?? 0) || null };
};

/** The Daily Report cells' units that moved no MO's stage, off the whole day's run like the MO rows, so the day's rows
 *  per MO + these sum to the cell: a row of the units over an MO's plan (Beda 17-12, #1141) and one per BoM no order on
 *  the plans asks for yet (Beda 27-12, ADR 0139). */
async function offOrderRows(a: SourceArgs): Promise<Row[]> {
  const f = await shiftFacts(a.day, FACT_SHIFT.full);
  return (f?.depts ?? []).flatMap((d) => {
    const line = DASH_LINE[d.group as DashLine];
    const row = (status: string, mo: string, design: string, day: number, night: number): Row[] => {
      const made = madeOf(a, { madeDay: day, madeNight: night });
      return made.today ? [{ line, lineName: lineName(line), mo, design, status, component: d.component, stage: d.stage, ...made }] : [];
    };
    return [...row("Over plan", "Over plan", "Over plan", d.overDay, d.overNight), ...d.noOrder.flatMap((u) => row("No order yet", `No order yet · ${u.bom}`, u.bom, u.day, u.night))];
  });
}

async function moStages(a: SourceArgs): Promise<Row[]> {
  const f = await moFacts(a);
  if (!f) return [];
  const missing = new Map<string, number>();
  for (const x of f.parts) if (x.missing) missing.set(stageKey(x), (missing.get(stageKey(x)) ?? 0) + 1);
  // where each component waits (#1064, Beda 16-12): its first stage, in order, with units still left
  const waits = new Map<string, string>();
  for (const st of f.stages) {
    const k = [st.orderKey, st.component].join("\u0000");
    if (st.stage && st.left > 0 && !waits.has(k)) waits.set(k, `${st.stage} (${st.left} left)`);
  }
  // the LV rows as the Daily Report counts them (USS bending = its cutting before 29-12, R040); an order's line is read off the newest day's
  // run, the one every day of a period shares, never a run a day
  let stages = f.stages;
  if (lvBendingIsCutting(a.day) && stages.some((st) => st.line === "LV" && (st.stage === "Cutting" || st.stage === "Bending") && (st.madeDay || st.madeNight))) {
    const label = new Map(((await reportFor(null, "full"))?.out.result?.orders ?? []).map((o) => [String(o.key), String(o.lineLabel ?? "")]));
    if (label.size) stages = reportBending(stages, (k) => label.get(k) ?? "", a.day);
  }
  const ofDesign = designStages(stages);
  const rows: Row[] = stages.map((st) => {
    const line = st.line as ProductLine | null, whole = ofDesign(st);
    return {
      line, lineName: line ? lineName(line) : null, month: st.month, mo: st.mo, soi: st.soi || null, fg: st.fg, bom: st.bom || null, design: designOf(st) || null, designPlan: whole.plan, designDone: whole.done, designLeft: whole.left, status: st.status, planned: st.planned,
      orderDone: st.orderDone, achievement: st.achievement,
      component: st.component, stage: st.stage || "All stages", stageShort: st.stage ? STAGE_SHORT[st.stage] ?? st.stage : "ALL", plan: st.plan, done: st.done, left: st.left, progress: st.plan > 0 ? st.done / st.plan : null,
      nextUnit: st.nextUnit, missing: missing.get(stageKey(st)) ?? null,
      ...madeOf(a, st),
      doneOf: st.plan ? `${st.done}/${st.plan}` : null, stuckAt: waits.get([st.orderKey, st.component].join("\u0000")) ?? null,
    };
  });
  return rows.concat(await offOrderRows(a));
}

async function moParts(a: SourceArgs): Promise<Row[]> {
  const f = await moFacts(a);
  if (!f) return [];
  const loose = new Set(f.parts.filter((x) => x.loose > 0).map(stageKey));
  return f.parts.map((x) => {
    const line = x.line as ProductLine | null;
    return {
      line, lineName: line ? lineName(line) : null, month: x.month, mo: x.mo, fg: x.fg, status: x.status, component: x.component, stage: x.stage || "All stages",
      partsNo: x.partsNo, part: x.part, key: x.key ? "yes" : "", perUnit: x.perUnit, needed: x.needed, done: x.done, left: x.left, next: x.next, missing: x.missing ? "yes" : "",
      loose: x.loose || null, hasLoose: loose.has(stageKey(x)) ? "yes" : "",
    };
  });
}

/** A part's pieces done split: in the whole units made (units x pieces a unit, up to what is done) and the rest. */
const piecesOf = (done: number, inMade: number) => {
  const inUnits = Math.min(done, inMade);
  return { inUnits: inUnits || null, loose: done - inUnits || null };
};

/** The pieces beyond whole units per BoM (#1051, Beda 16-12): the Parts window's BoM sum (`partsOfBom`) over the MOs of each BoM on
 *  the run, a row per component x stage x part: its pieces in whole units already and loose, the pieces short for the
 *  next unit, and per stage the whole units its pieces beyond whole units make together and the parts still missing for the next. */
async function bomParts(a: SourceArgs): Promise<Row[]> {
  const byBom = new Map<string, { line: ProductLine | null; bom: string; blocks: OrderParts[] }>();
  for (const { b, line } of await moBlocks(a)) {
    const bom = (b.bom || b.fgBom || "").trim();
    if (!bom) continue;
    const k = `${line}\u0000${bom.toLowerCase()}`;
    const got = byBom.get(k);
    if (got) got.blocks.push(b); else byBom.set(k, { line, bom, blocks: [b] });
  }
  const out: Row[] = [];
  for (const { line, bom, blocks } of byBom.values()) {
    const sum = partsOfBom(bom, blocks);
    if (!sum) continue;
    const head = { line, lineName: line ? lineName(line) : null, bom, mos: blocks.length, mosList: blocks.map((b) => b.mo).join(", ") };
    for (const c of sum.components) for (const st of c.stages) {
      const hasLoose = st.parts.some((x) => x.loose > 0) ? "yes" : "";
      const keys = st.parts.filter((x) => x.key && x.perUnit > 0);
      const together = st.stage && keys.length ? Math.min(Math.max(Math.min(...keys.map((x) => Math.floor(x.done / x.perUnit))) - st.done, 0), st.left) : 0;
      const needs = st.parts.filter((x) => Math.round(x.next ?? 0) > 0).map((x) => `${x.no !== null ? `#${x.no} ` : ""}${x.name} ×${Math.round(x.next!)}`).join(" · ");
      for (const x of st.parts) out.push({
        ...head, component: c.component, stage: st.stage || "All stages", plan: st.plan, made: st.done, left: st.left,
        together: together || null, needs: needs || null, hasLoose,
        partsNo: x.no, part: x.name, key: x.key ? "yes" : "", perUnit: x.perUnit, needed: x.needed, done: x.done,
        ...piecesOf(x.done, st.done * x.perUnit), next: x.next, missing: x.missing ? "yes" : "",
      });
    }
  }
  return out;
}

/** The three plans' order lines (#900, the old plan tabs): each MO's order cells as the plan holds them, its figures, and
 *  a row per part x stage cell with its pieces done to date or the plan's mark. */
async function planLines(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  const plans = run?.rep.out.result?.plans;
  if (!plans) return [];
  const txt = (v: unknown) => (v === null || v === undefined || v === "" ? null : typeof v === "number" ? v : String(v).trim() || null);
  const monthOf = (v: unknown) => (typeof v === "number" ? monthLabel(v) : txt(v));
  const fig = (c: { v: unknown } | unknown) => { const v = (c as { v?: unknown })?.v ?? c; return typeof v === "number" ? v : null; };
  // what the day (the shift picked) added to each MO's part at each stage, from its facts (the old MO Items' TODAY)
  const today = new Map<string, ReturnType<typeof madeOf>>();
  for (const st of (await moFacts(a))?.stages ?? []) if (st.stage) today.set([st.mo, st.component, st.stage].join("\u0000"), madeOf(a, st));
  const out: Row[] = [];
  for (const plan of ["TX", "MB", "LV"] as const) {
    const line = DASH_LINE[plan];
    for (const l of plans[plan] as PlanOrderLine[]) {
      const month = monthOf(l.month);
      if (run!.month && month !== run!.month) continue;
      const tx = l.line === "TX" ? l : null, box = l.line !== "TX" ? l : null;
      const head = {
        line, lineName: lineName(line), plan, month, status: tx ? tx.status || null : null, sn: txt(l.sn), soi: txt(l.soi), urgent: txt(tx?.urgent), customer: txt(tx?.customer),
        fg: txt(l.fg), mo: txt(l.mo), bom: txt(tx ? tx.bom : box!.design), product: txt(box?.product), kva: txt(tx?.kva), rating: txt(tx?.rating), type: txt(tx?.type), pt: txt(tx?.pt),
        secItem: txt(l.secItem), qty: fig(l.qty), ospFins: txt(tx?.fins), ospTank: txt(tx?.ospTank), ospCore: txt(tx?.ospCore), sfm: txt(tx?.sfm), ral: txt(tx?.ral), crc: txt(tx?.crc),
        remarks: txt(tx?.remarks), planned: fig(l.planned), done: fig(l.done), remaining: fig(l.remaining), achievement: fig(l.achievement),
      };
      for (const p of l.parts) for (const cell of p.stages) {
        const mark = cell.mark === "osp" ? "OSP" : cell.mark === "none" ? "-" : null;
        const value = mark ?? (typeof cell.value === "number" ? cell.done : txt(cell.value));
        const t = today.get([String(head.mo ?? ""), p.part, cell.stage].join("\u0000"));
        out.push({
          ...head, part: p.part, partLabel: partLabelOf(plan, p.part), stage: cell.stage, stageShort: STAGE_SHORT[cell.stage] ?? cell.stage, cell: value, cellFormat: typeof value === "number" ? "int" : "text",
          // the Plan Tracker's colour of the cell (#1086): done in full, started, not started, or the plan's own mark
          cellState: mark ? "Mark" : typeof head.planned === "number" && head.planned > 0 && cell.done >= head.planned ? "Done" : cell.done > 0 ? "Started" : "Not started",
          madeDay: t?.madeDay ?? null, madeNight: t?.madeNight ?? null, today: t?.today ?? null,
        });
      }
    }
  }
  return out;
}

/** A part as its plan heads it: a TX part by its code and name ('CF · Core Frame'), the others by their name. */
const TX_CODE_OF: Record<string, string> = Object.fromEntries(Object.entries(TX_PART).map(([code, part]) => [part, code]));
const partLabelOf = (plan: keyof TrackingResult["plans"], part: string) =>
  plan === "TX" && TX_CODE_OF[part] ? `${TX_CODE_OF[part]} · ${part === "Core" ? "Core Frame" : part}` : part;

/** A watch's orders of every line, with the line's name. */
const watchRows = <T extends { line: ProductLine }>(byLine: ByLine<T> | undefined, row: (o: T) => Row): Row[] =>
  !byLine ? [] : PRODUCT_LINES.flatMap((l) => byLine[l].map((o) => ({ line: o.line, lineName: lineName(o.line), ...row(o) })));

async function atRisk(a: SourceArgs): Promise<Row[]> {
  return watchRows((await engineDeliveryRisk(a.now))?.byLine, (o) => ({
    mo: o.mo, planLine: o.lineLabel, product: o.product, planned: o.planned, done: o.done, remaining: o.remaining, due: o.due, projected: o.projected, daysAfterDue: o.daysAfterDue, href: o.href,
  }));
}

async function stuckWork(a: SourceArgs): Promise<Row[]> {
  return watchRows((await engineStuckWork(a.now))?.byLine, (o) => ({
    mo: o.mo, bom: o.bom, required: o.required, complete: o.complete, remaining: o.remaining, lastPaper: o.lastPaper, waitsAt: o.waitsAt, onHold: o.onHold ? "yes" : "", href: o.href,
  }));
}

async function wipAging(a: SourceArgs): Promise<Row[]> {
  return watchRows((await engineWipAging(a.now))?.byLine, (o) => ({
    mo: o.mo, bom: o.bom, required: o.required, complete: o.complete, remaining: o.remaining, firstPaper: o.firstPaper, ageDays: o.ageDays, href: o.href,
  }));
}

async function notSupplied(a: SourceArgs): Promise<Row[]> {
  return watchRows((await engineNotSupplied(a.now))?.byLine, (o) => ({ mo: o.mo, product: o.product, planned: o.planned, done: o.done, supplied: o.supplied, waiting: o.waiting, href: o.href }));
}

async function assembly(a: SourceArgs): Promise<Row[]> {
  return watchRows((await engineAssemblyReadiness(a.now))?.byLine, (o) => ({
    mo: o.mo, bom: o.bom, planned: o.planned, kits: o.kits, transferred: o.transferred, free: o.free, due: o.due,
    blockComponent: o.blocker?.component ?? null, blockStage: o.blocker?.stage ?? null,
    blockParts: o.blocker?.parts.map((p) => `${p.part} ×${p.nextKit}`).join(", ") || null, releases: o.blocker?.releases ?? null, href: o.href,
  }));
}

async function kitComponents(a: SourceArgs): Promise<Row[]> {
  const r = await engineAssemblyReadiness(a.now);
  return !r ? [] : PRODUCT_LINES.flatMap((l) => r.byLine[l].flatMap((o) => o.components.map((c) => ({
    line: o.line, lineName: lineName(o.line), mo: o.mo, bom: o.bom, planned: o.planned, kits: o.kits, transferred: o.transferred, due: o.due,
    component: c.component, ready: c.ready, missing: Math.max(0, o.planned - c.ready), holds: yes(c.holds), waitsAt: c.waitsAt, href: o.href,
  }))));
}

/** Every MO started and not finished with what its stages still lack (#1130): a row per stage with units left, then a
 *  row per part of it with pieces left (`missingPartsOf`, over the day's whole-day run). */
async function missingParts(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  if (!run) return [];
  const routing = routingOf(run.rep.inp.settings.routing);
  const orders = missingPartsOf(run.rep.out, withShotWait(run.rep.out, orderPartsOf(run.rep.out), routing, a.day), (line, component) => routing.finishOf(line, component)).filter((o) => !run.month || o.month === run.month);
  return orders.flatMap((o) => {
    const head = { line: o.line, lineName: lineName(o.line), month: o.month, mo: o.mo, soi: o.soi || null, fgBom: o.fgBom || null, status: o.status, due: o.due, planned: o.planned, orderDone: o.done, href: o.href };
    return o.components.flatMap((c) => c.stages.flatMap((s, i) => {
      const at = { ...head, component: c.component, waitsAt: c.waitsAt, stage: s.stage, stageOrder: i + 1 };
      return [
        { ...at, kind: "stage", unitsPlan: s.plan, unitsDone: s.done, unitsLeft: s.left, partsShort: s.parts.length || null },
        ...s.parts.map((p) => ({
          ...at, kind: "part", partsNo: p.no, part: p.name || null, key: yes(p.key), perUnit: p.perUnit, needed: p.needed, piecesDone: p.done, piecesLeft: p.left,
          next: p.next || null, holds: yes(p.missing),
        })),
      ];
    }));
  });
}

// ── the component flow (#1109, ADR 0125) ──
async function bottlenecks(a: SourceArgs): Promise<Row[]> {
  return ((await bottlenecksView(a.day))?.rows ?? []).map((b) => ({ ...b, lineName: lineName(b.line), byTarget: yes(b.byTarget), queue: queueLength(b.daysToClear), worst: yes(b.worst) }));
}
async function componentFinish(a: SourceArgs): Promise<Row[]> {
  return ((await componentFinishView(a.day))?.rows ?? []).map((f) => ({ ...f, lineName: lineName(f.line), late: yes(f.late) }));
}
async function forecastChecks(a: SourceArgs): Promise<Row[]> {
  return ((await forecastAccuracyView(a.from, a.to))?.checks ?? []).map((c) => ({ ...c, lineName: lineName(c.line) }));
}

async function machineOutputRows(a: SourceArgs): Promise<Row[]> {
  const [v, settings] = await Promise.all([machineOutputView(a.from, a.to), plantSettings()]);
  if (!v) return [];
  // the machine's target a day valid on the period's last day (#1011, ADR 0123): its part's / stage's own when set
  const rows = targetRows(settings.targets);
  const targetOf = (shop: string, machine: string, stage: string, part: string) =>
    (shop === "TR" ? ["TX"] : ["MB", ...LV_PANELS]).map((line) => targetOn(rows, { line, machine, stage, component: part }, a.to)).find((t) => t !== null) ?? null;
  return machineOutput(v.entries, { from: a.from, to: a.to }).machines.flatMap((m) => m.parts.map((p) => ({
    shop: m.shop, machine: m.machine, stage: p.stage, part: p.part, partsNo: p.partsNo || null, fgs: p.fgs.join(", "), pieces: p.pieces, rows: p.rows, days: p.days,
    perDay: p.days ? p.pieces / p.days : null, extra: p.extra ?? "", machinePieces: m.pieces, machineShifts: m.shifts, ...vsTarget(p.days ? p.pieces / p.days : null, targetOf(m.shop, m.machine, p.stage, p.part)),
  })));
}

const vsTarget = (perDay: number | null, target: number | null) => ({ target, vsTarget: perDay !== null && target ? perDay / target : null });

/** Every target row with its state on the period's last day (#1011): the targets' history. */
async function targets(a: SourceArgs): Promise<Row[]> {
  const rows = await prisma.target.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
  return rows.map((t) => ({
    line: t.line, stage: t.stage || "Any", component: t.component || "Any", machine: t.machine || "Any", perDay: t.perDay,
    from: t.fromDay || null, to: t.toDay || null, state: targetState({ from: t.fromDay, to: t.toDay }, a.to), note: t.note || null,
  }));
}

async function mtrAlloc(): Promise<Row[]> {
  const v = await mtrReconcileView();
  return (v?.alloc ?? []).map((r) => ({
    soi: r.soi, component: r.component, counted: r.counted, byModel: r.byModel, pool: r.pool, allocated: r.allocated, excess: r.excess, noOrder: r.noOrder ? "yes" : "",
    dests: r.dests.map((d) => `${d.mo} ${d.supplied}/${d.need}`).join(", ") || null, review: r.review.length || null,
  }));
}

// ── the facts (#974, ADR 0119): the stored rows of each recorded day of the period ───────────────────────────────

const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const yes = (b: boolean) => (b ? "yes" : "");

async function delays(): Promise<Row[]> {
  return (await delaysView()).rows.map((r) => ({
    ...withLine(r.line), noted: r.noted, mo: r.mo, soi: r.soi, so: r.so, fg: r.fg, product: r.product, reason: r.reason, action: r.action, expected: r.expected,
    revision: r.revision, before: r.before, latest: yes(r.latest), state: r.state, status: r.status, due: r.due, finished: r.finished,
    lateDue: r.lateDue, lateExpected: r.lateExpected, by: r.by,
  }));
}
async function machinePlanRows(): Promise<Row[]> {
  const plan = (await machinePlan())?.plan;
  return (plan?.resources ?? []).flatMap((r) => r.jobs.flatMap((j, i) => {
    const row = (day: string | null, state: string, planned: number) => ({
      machine: r.key, centre: r.centre, turn: i + 1, day, state, ...withLine(j.line), bom: j.bom, mo: j.mo, component: j.component, stage: j.stage, parts: j.partNames, planned, unit: j.unit === "pcs" ? "pieces" : "units",
      left: j.amount, daysLate: j.daysLate, due: j.due, crewDay: r.crew.day, crewNight: r.crew.night, stopped: r.stopped,
    });
    return [...plan!.days.flatMap((day, n) => (j.days[n] ? [row(day, j.fixed[n] ? "Approved" : "Proposed", j.days[n])] : [])), ...(j.later ? [row(null, j.noSpeed ? "No days" : "After these days", j.later)] : [])];
  }));
}
async function asks(): Promise<Row[]> {
  return (await deptAsks()).rows.map((r) => ({
    ...withLine(r.line), askedOn: r.askedOn, to: r.to, mo: r.mo, bom: r.bom, component: r.part, qty: r.qty, words: r.words, due: r.due,
    came: r.came, short: r.short, state: ASK_STATE_LABEL[r.state], reached: r.reached, beside: r.beside, by: r.by,
  }));
}
const THING_NAME = { late: "The late orders", ask: "The requests to the departments", queue: "The queues of the stations", paper: "The papers still owed" };
async function dayThingRows(a: SourceArgs): Promise<Row[]> {
  const { things, failed } = await dayThings(a.day);
  // what could not be read is a row of its own: its silence is no good news
  return [...things.map((t, i) => ({ ...t, ...withLine(t.line), rank: i + 1 as number | null })), ...failed.map((kind) => ({ kind, ...withLine(null), rank: null, to: "", bom: "", mo: "", figure: null, unit: "", title: `${THING_NAME[kind]} could not be read`, says: "", href: "" }))];
}
async function monthCompareRows(a: SourceArgs): Promise<Row[]> {
  const [handed, depts] = await Promise.all([handedCompare(a.day), deptsCompare(a.day, PRODUCT_LINES)]), sides = depts?.sides;
  const row = (kind: string, r: Compared, s: Sides) => ({ kind, ...withLine(r.line), name: r.name, unit: "components", before: r.before, now: r.now, change: (r.now - r.before) as number | null, percent: r.share, compared: "yes", days: s.days, daysBefore: null as number | null, daysNow: null as number | null, nowFrom: s.now.from, nowTo: s.now.to, beforeFrom: s.before.from, beforeTo: s.before.to });
  const dept = (fair: string) => (r: DeptCompared) => ({ ...row("department", r, sides!), unit: r.pieces ? "pieces" : "components", compared: fair, ...(fair === "no" ? { change: null, percent: null } : {}), daysBefore: r.days[0], daysNow: r.days[1] });
  const none = (kind: string, name: string) => ({ kind, ...withLine(null), name, unit: "", compared: "no", days: null });
  return [...(handed?.sides ? handed.rows.map((r) => row("handed over", r, handed.sides)) : [none("handed over", "Not enough days of the MTR to compare yet")]), ...(sides ? [...depts.rows.map(dept("yes")), ...depts.left.map(dept("no"))] : [none("department", "Not enough days with papers to compare yet")])];
}
const withLine = (l: string | null) => { const line = (PRODUCT_LINES as readonly string[]).includes(l ?? "") ? (l as ProductLine) : null; return { line, lineName: line ? lineName(line) : null }; };

async function factStages(a: SourceArgs): Promise<Row[]> {
  return (await factStageRows(a.from, a.to)).filter((r) => !a.month || r.month === a.month).map(({ day, line, stage, ...r }) => ({
    ...r, day: dayOf(day), ...withLine(line), stage: stage || "All stages", madeDay: r.madeDay || null, madeNight: r.madeNight || null,
  }));
}

async function factParts(a: SourceArgs): Promise<Row[]> {
  return (await factPartRows(a.from, a.to)).filter((r) => !a.month || r.month === a.month).map(({ day, line, stage, key, missing, ...r }) => ({
    ...r, day: dayOf(day), ...withLine(line), stage: stage || "All stages", key: yes(key), missing: yes(missing), loose: r.loose || null,
  }));
}

async function factPapers(a: SourceArgs): Promise<Row[]> {
  const shift = FACT_SHIFT[a.shift];
  return (await factPaperRows(a.from, a.to)).filter((r) => !shift || r.shift === shift).map(({ day, line, counted, ...r }) => ({
    ...r, day: dayOf(day), ...withLine(line), counted: yes(counted), mo: r.mo || null,
  }));
}

// ── the Orders and Plans pages' own reads (#1332) ──
/** One read of the day's work for its two sources. */
const workOfDay = oncePerInputs((day: string, shift: string) => workingOn(day, PRODUCT_LINES, shift as SourceArgs["shift"]), 3);
async function workedOrders(a: SourceArgs): Promise<Row[]> {
  return ((await workOfDay(a.day, a.shift))?.rows ?? []).map((r) => ({
    ...withLine(r.line), mo: r.mo, bom: r.bom, soi: r.soi, customer: r.customer, type: r.type, pieces: r.pieces, made: r.made, planned: r.required, left: r.left,
    due: r.due, daysLate: r.daysLate, urgent: yes(r.urgent), next: r.next, holds: r.holds || null,
  }));
}
async function orderWork(a: SourceArgs): Promise<Row[]> {
  const w = await workOfDay(a.day, a.shift);
  return !w ? [] : [
    ...w.rows.flatMap((r) => r.work.map((x) => ({ ...withLine(r.line), mo: r.mo, stage: x.stage, machine: x.machine || null, pieces: x.pieces, noOrder: "" }))),
    ...w.off.map((x) => ({ ...withLine(x.line), mo: null, stage: null, machine: null, pieces: x.pieces, noOrder: OFF_LABEL[x.why] })),
  ];
}
async function finished(a: SourceArgs): Promise<Row[]> {
  const f = await finishedOrders(a.day, PRODUCT_LINES);
  return (f?.rows ?? []).map((r) => ({
    ...withLine(r.line), mo: r.mo, bom: r.bom, soi: r.soi, customer: r.customer, type: r.type, months: r.months.join(", "), units: r.units, due: r.due,
    kind: FINISHED_LABEL[r.kind], here: r.here, madeOn: r.madeOn, handedOn: r.handedOn, madeOrBefore: yes(r.madeOn !== null && r.madeOn === f!.first), handedOrBefore: yes(r.handedOn !== null && r.handedOn === f!.first), closing: CLOSING_LABEL[r.closing],
  }));
}
const followed = oncePerInputs((from: string, to: string) => followedOrders(from, to, PRODUCT_LINES), 3);
async function orderFollow(a: SourceArgs): Promise<Row[]> {
  return ((await followed(a.from, a.to))?.rows ?? []).map((r) => ({
    ...withLine(r.line), mo: r.mo, bom: r.bom, soi: r.soi, customer: r.customer, type: r.type, worked: yes(r.pieces > 0), pieces: r.pieces, stages: r.stages.join(", ") || null, finished: yes(r.finished),
    stopped: yes(r.stopped), lastPaper: r.lastPaper, left: r.left, due: r.due, daysLate: r.daysLate, willBeLate: yes(r.lateOn !== null), lateOn: r.lateOn, next: r.next || null, holds: r.holds || null,
  }));
}
const SHORT_STAGE: Record<string, string> = { Cut: "Cutting", Press: "Pressing", Bend: "Bending", Weld: "Welding", Blast: "Shot Blasting", Paint: "Painting", Delivered: "Delivery" };
async function bomTreeRows(a: SourceArgs): Promise<Row[]> {
  return (await bomTrees(a.day)).flatMap((t) => t.components.flatMap((c) => {
    const head = { ...withLine(t.line), bom: t.bom, ordered: t.ordered, component: c.name, holds: c.holds ? SHORT_STAGE[c.holds] : null, unitsLeft: c.counted ? c.left : null };
    const own = { ...head, partsNo: null, part: null, perUnit: null, needed: null, made: null, stage: null, short: null, check: c.fault ? faultSays(c.fault, null) : "" };
    return [...(c.fault || !c.parts.length ? [own] : []), ...c.parts.map((p) => {
      const at = p.cells.find((x) => x.stage === p.at) ?? p.cells.at(-1);
      return { ...head, partsNo: p.no, part: shortName(p.name) || null, perUnit: p.per, needed: p.need || null, made: at?.done ?? null, stage: at ? SHORT_STAGE[at.stage] : null, short: p.short || null, check: p.fault ? faultSays(p.fault, p.no) : "" };
    })];
  }));
}
async function dayTreeRows(a: SourceArgs): Promise<Row[]> {
  const tree = await dayTree(a.day, { shift: a.shift === "full" ? undefined : a.shift });
  return (tree?.boms ?? []).flatMap((b) => b.components.flatMap((c) => c.stages.map((s) => ({ ...withLine(b.line), bom: b.bom, component: c.name, stage: s.stage, pieces: s.pieces, units: s.step ? null : s.units, noOrder: c.went.outside || null, waitsFor: c.lacks.map((x) => `${/^\d+$/.test(x.no) ? `#${x.no} ` : ""}${shortName(x.name)}`.trim()).join(", ") || null }))));
}
async function looseRows(a: SourceArgs): Promise<Row[]> {
  return (await outsideFeed(a.from, a.to)).filter((r) => r.kind === "beyond" && (a.shift === "full" || r.shift.toLowerCase() === a.shift)).map((r) => {
    const to = r.fits?.[0];
    return { day: r.day, shift: r.shift, ...withLine(r.line), bom: r.unit, component: r.what, stage: r.stage, pieces: r.n, whole: yes(!!r.whole), goesTo: to?.bom ?? null, goesNeed: to?.left ?? null, why: to ? fitWords(to) : null };
  });
}
/** Units a working day as the page shows them: whole from 10 up, else to one decimal. */
const perDayShown = (x: number | null | undefined) => (x == null ? null : x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
async function plansOfMonths(a: SourceArgs): Promise<Row[]> {
  const [plans, now] = await Promise.all([monthPlans(a.day), plansOverview(a.day, PRODUCT_LINES)]);
  return (plans ?? []).map((p) => {
    const road = now?.roads.find((r) => r.line === p.line && r.month === p.month);
    return {
      ...withLine(p.line), month: p.month, inWork: yes(!!road), orders: p.orders, planned: road?.planned ?? p.planned, made: road?.done ?? p.made, left: road?.left ?? p.left, late: p.late,
      state: road ? ROAD_LABEL[road.state] : null, pace: perDayShown(road?.pace), needs: perDayShown(road?.needs), workDays: road?.workDays ?? null, ends: road?.ends ?? null, end: road && road.end !== null ? Math.round(road.end) : null,
      came: p.came, added: p.added, changed: p.changed, cancelled: p.cancelled, later: p.later,
    };
  });
}
const GRID_STAGE: Readonly<Record<string, string>> = { Cut: "Cutting", Punching: "Cutting", ShotBlast: "Shot Blasting", Delivered: "Delivery" };
async function planGridRows(a: SourceArgs): Promise<Row[]> {
  const grids = (await Promise.all(PRODUCT_LINES.map((l) => planGrids(a.day, l)))).flat();
  return grids.flatMap((g) => g.rows.flatMap((r) => (r.orders.length ? r.orders : [r])).flatMap((o) => g.steps.flatMap((s) => {
    const cell = o.cells[s.id];
    return cell ? [{ ...withLine(g.line), month: g.month, bom: o.bom || null, mo: o.mo, type: o.type, component: s.label, stage: GRID_STAGE[s.stage] ?? s.stage, needed: cell.need, done: cell.done, left: cell.need - cell.done, required: o.required, made: o.made, state: GRID_STATE[o.state], daysLate: o.daysLate, notCut: yes(o.idle > 0), waits: yes(o.waits === s.id), due: o.due }] : [];
  })));
}
async function planStations(a: SourceArgs): Promise<Row[]> {
  return ((await monthPlans(a.day)) ?? []).flatMap((p) => p.at.flatMap((x) => x.orders.map((o) => ({ ...withLine(p.line), month: p.month, station: STATION_LABEL[x.station], mo: o.mo, bom: o.bom || null, type: o.kva || null, units: o.units }))));
}
async function cutProgramRows(a: SourceArgs): Promise<Row[]> {
  return ((await engineTracker(a.day))?.programs ?? []).flatMap((p) => p.programs.map((x) => ({
    ...withLine("LV"), fg: p.fg, since: p.from, units: p.units, said: p.said, no: x.no, program: x.name, runs: x.runs, needed: p.needed, lacking: yes(x.lacking), machine: x.machine || null, sheet: x.thickness, minutes: x.minutes, mos: p.mos.join(", ") || null,
  })));
}
async function planChanges(a: SourceArgs): Promise<Row[]> {
  return ((await monthPlans(a.day)) ?? []).flatMap((p) => p.days.flatMap((d) => d.moves.map((m) => ({
    ...withLine(p.line), month: p.month, day: d.day, mo: m.mo, change: m.kind, units: m.units, fields: m.fields?.join(", ") || null, was: m.was ?? null, what: m.words || null, from: d.file ? "file" : "typed", reason: m.reason || null,
  }))));
}
async function weekOfPlan(a: SourceArgs): Promise<Row[]> {
  const [feed, real] = await Promise.all([weekPlan(null, a.day), weekRealityOf(a.day)]), plan = feed?.plan;
  return (plan?.days ?? []).flatMap((d) => {
    const carried = d.iso.endsWith("-balance");
    // a project on several orders has each on a row of its own
    return d.rows.flatMap((r) => (r.orders?.length ? r.orders.map((o) => ({ mo: o.mo, items: o.items, likely: real?.rows[realityKey(d.iso, r.bom, o.mo)] })) : [{ mo: r.mos[0] ?? null, items: r.items, likely: real?.rows[realityKey(d.iso, r.bom)] }]).flatMap(({ mo, items, likely }) =>
      (Object.entries(items) as [Item, WeeklyPlanCell][]).map(([component, c]) => ({
        ...withLine("TR"), week: plan!.planNo, day: carried ? null : d.iso, carried: yes(carried), passed: yes(d.isPast && !carried), mo, bom: r.bom, soi: (mo && feed!.orders[mo]?.soi) || r.soi, component: TX_ITEM_PART[component] ?? component, asked: c.req, finished: c.finish, left: Math.max(0, c.req - c.finish),
        likely: likely?.items[component]?.finish ?? null, fits: likely?.items[component]?.fits ?? null, why: { papers: "too few papers", made: "finished on its order already", noPart: "its order does not list this component", noPlan: "its order is on no month plan", none: null }[likely?.items[component]?.why ?? "none"],
      }))));
  });
}

const LOADERS: Record<SourceId, (a: SourceArgs) => Promise<Row[]>> = {
  lines, shiftStages, shiftRun, unitsByDay, closedNoPaper, orders, delayedBoms, delivery, kpis, stageDone, componentProgress, papers, attendance, stops, mtr, extraWork,
  departments, deptPieces, fastAction, deptAttendance, machineLog, records, mtrWeek, checks, quality,
  moStages, moParts, bomParts, planLines, atRisk, stuckWork, wipAging, notSupplied, assembly, machineOutput: machineOutputRows, mtrAlloc, delays, asks, machinePlan: machinePlanRows, dayThings: dayThingRows, monthCompare: monthCompareRows, targets,
  factStages, factParts, factPapers, bottlenecks, componentFinish, kitComponents, forecastChecks, missingParts,
  workedOrders, orderWork, finishedOrders: finished, orderFollow, bomTree: bomTreeRows, dayTree: dayTreeRows, looseParts: looseRows, monthPlans: plansOfMonths, planGrid: planGridRows, planStations, cutPrograms: cutProgramRows, planChanges, weekPlan: weekOfPlan,
};

/** What a source says as of one day over its rows, a run of that day (the whole day's plan needs): put on the rows read,
 *  a period's on its last recorded day alone, never worked out for each of its days (#1423). */
export const AS_OF: Partial<Record<SourceId, (rows: Row[], day: string) => Promise<Row[]>>> = {
  departments: async (rows, day) => {
    const needs = await planNeeds(day);
    return rows.map((r) => ({ ...r, needs: r.line ? needs(r.line as ProductLine, String(r.stage)) : null }));
  },
};

/** A source's rows for the report's filters; [] when the data cannot be read (the block says it is empty). */
export async function loadSource(id: SourceId, a: SourceArgs): Promise<Row[]> {
  return (await LOADERS[id](a)).map(named);
}

/** The fields that hold a component (or a part) by itself, and those that name one inside their words. */
const NAME_FIELDS = ["component", "part", "label", "partLabel", "blockComponent"], WORD_FIELDS = ["item", "what", "waitingOn", "blocker", "title", "figTitle"];

/** A row with its components by their one name (#1254), so the screen, its filters and the Excel file say the same. */
function named(row: Row): Row {
  let out = row;
  const put = (f: string, read: (v: string) => string) => {
    const v = row[f];
    if (typeof v !== "string") return;
    const name = read(v);
    if (name !== v) out = { ...out, [f]: name };
  };
  for (const f of NAME_FIELDS) put(f, componentName);
  for (const f of WORD_FIELDS) put(f, componentWords);
  return out;
}
