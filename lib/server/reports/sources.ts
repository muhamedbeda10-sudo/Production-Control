import "server-only";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { formatDayShort } from "@/lib/domain/format";
import { factoryDayISO, isoOf } from "@/lib/domain/dates";
import { round1 } from "@/lib/domain/shifts";
import { DOWNTIME_REASONS, stopsPareto } from "@/lib/domain/downtime";
import { LINE_LABEL, PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { SourceId } from "@/lib/domain/reports/sources";
import { delayedMosHref } from "@/lib/domain/reports/links";
import type { Row } from "@/lib/domain/reports/template";
import { ENG, orderPartsOf } from "@/lib/tracking/engine";
import { DAY_STEPS, DASH_STAGES, dashMonths, dashView, trackerStagePick, type DashLine } from "@/lib/tracking/dashboard";
import { daysLateOf, managementReport, reasonOf, reportRows } from "@/lib/tracking/managementReport";
import { kpiRows } from "@/lib/tracking/kpis";
import {
  engineAssemblyReadiness, engineDelivery, engineDeliveryRisk, engineNotSupplied, engineStuckWork, engineWipAging, extraWorkOf, logView, machineOutputView, mtrPageView,
  mtrReconcileView, noAttendanceOfDay, papersOfDay, reportFor,
} from "@/lib/server/tracking";
import { papersOfDayOf } from "@/lib/tracking/papersNudge";
import { reportReadiness } from "@/lib/tracking/reportReadiness";
import { prisma } from "@/lib/db";
import { stopHoursByWindow, stopHoursIn } from "@/lib/server/downtime";
import { dashboardTrendOf } from "@/lib/server/dashboardTrend";
import { kpisOf } from "@/lib/server/kpis";
import { dataQuality } from "@/lib/server/dataQuality";
import { machineOutput } from "@/lib/tracking/machineOutput";
import { getDailyView } from "@/lib/server/capacity";
import type { ByLine } from "@/lib/tracking/watchList";

// The report sources' loaders (ADR 0107, #802): each reads what the engine and the screens already compute (the
// Dashboard's run, the Management report's rows, the KPIs, the Log, the MTR, the stops, Data quality) into flat rows
// with the columns lib/domain/reports/sources.ts names. No figure of their own: a sum or a share is the runner's, over
// these rows. A new kind of data is a new loader here and a catalogue entry there.

/** What a loader is asked for: the report's day (a recorded day, or the period's last), its period, shift and plan month. */
export interface SourceArgs { day: string; from: string; to: string; shift: "full" | "day" | "night"; month: string | null; now: Date }

const DASH_LINE: Record<DashLine, ProductLine> = { TX: "TR", LV: "LV", MB: "MB" };
const lineName = (l: ProductLine) => LINE_LABEL[l];
const SHIFT_WORD = { full: "", day: "Day", night: "Night" } as const;

/** The day's run, its plan month (null = all) and its views: shared by the day sources of one report. */
async function dayRun(a: SourceArgs) {
  const rep = await reportFor(a.day, a.shift);
  if (!rep?.out.result || rep.rd === null || isoOf(rep.rd) !== a.day) return null;
  const months = dashMonths(rep.out, ENG.monthsSort as (l: string[]) => string[]);
  const month = a.month && months.includes(a.month) ? a.month : null;
  return { rep, month, v: dashView(rep.out, month) };
}

async function lines(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  if (!run) return [];
  const whole = await reportFor(a.day, "full");
  const summary = new Map(whole?.out.result ? managementReport(whole.out).lines.map((l) => [l.summary.line, l.summary]) : []);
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
  const run = await dayRun(a);
  if (!run) return [];
  const d = run.v.day;
  return DAY_STEPS.map(([stage, word]) => ({
    stage, word, pieces: d.pcs[stage] ?? 0, day: d.pcsDay[stage] ?? 0, night: d.pcsNight[stage] ?? 0,
    split: a.shift === "full" ? `Day ${d.pcsDay[stage] ?? 0} · Night ${d.pcsNight[stage] ?? 0}` : `${SHIFT_WORD[a.shift]} shift`,
  }));
}

async function shiftRun(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  if (!run) return [];
  const [stops, noAtt] = await Promise.all([
    stopHoursIn(a.day, a.day, a.now).catch(() => null),
    noAttendanceOfDay(a.day, a.shift === "full" ? undefined : SHIFT_WORD[a.shift]).catch(() => []),
  ]);
  const d = run.v.day;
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
  return reportRows(managementReport(rep.out)).map((r) => ({
    ...r, lineName: lineName(r.line), daysLate: r.status === "Delayed" ? daysLateOf(r, a.day) : null,
    expectedHow: r.expected ? (r.expectedTyped ? "typed" : "computed") : null, cause: r.status === "Delayed" ? reasonOf(r) : null,
  }));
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

const shiftKept = (a: SourceArgs, shift: string) => a.shift === "full" || shift === SHIFT_WORD[a.shift];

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
  return v.rows.filter((r) => !r.gone).map((r) => ({ day: r.day || null, soi: r.soi, msn: r.msn, product: r.product, code: r.code, mtrNo: r.mtrNo, qty: r.qty, status: r.status, mo: r.mo }));
}

async function extraWork(a: SourceArgs): Promise<Row[]> {
  return (await extraWorkOf(a.from, a.to)).filter((e) => !e.voided && shiftKept(a, e.shift)).map((e) => ({
    day: e.day, shift: e.shift, line: e.line, lineName: lineName(e.line), kind: e.extra ?? "", stage: e.stage, machine: e.machine, fg: e.fg, part: e.part, partsNo: e.partsNo, qty: e.qty, mo: e.mo, note: e.note,
  }));
}

/** The run of the day asked (its shift), or null when the day has no run of its own. */
async function dayResult(a: SourceArgs, shift: SourceArgs["shift"] = a.shift) {
  const rep = await reportFor(a.day, shift);
  return rep?.out.result && rep.rd !== null && isoOf(rep.rd) === a.day ? rep.out.result : null;
}

/** Each figure's title by its records key (the Sources blocks' titles). */
const titlesOf = (recs: readonly { fig: string; title: string }[]) => new Map(recs.map((x) => [x.fig, x.title]));

async function departments(a: SourceArgs): Promise<Row[]> {
  const r = await dayResult(a);
  if (!r) return [];
  const title = titlesOf(r.production.records);
  return r.production.depts.map((d) => {
    const figTitle = (d.fig && title.get(d.fig)) || null; // a figure opens its paper rows only when it has some
    return {
      line: DASH_LINE[d.group], lineName: lineName(DASH_LINE[d.group]), dept: d.dept, stage: d.stage, component: d.component, label: d.label,
      units: d.units, pieces: d.pieces || null, shown: d.shown, shownFormat: typeof d.shown === "number" ? "int" : "text", target: d.target, achieved: d.achieved,
      fig: d.fig || null, figTitle, behind: figTitle ? "records" : d.stage === "Delivery" && d.shown !== null ? "mtr" : null,
    };
  });
}

const AREA_NAME = { TR: "Transformers", LV: "LV panels & meter boxes" } as const;

async function deptAttendance(a: SourceArgs): Promise<Row[]> {
  const r = await dayResult(a);
  return (r?.attendance ?? []).flatMap((x) => x.depts.map((d) => ({
    area: x.area, areaName: AREA_NAME[x.area], dept: String(d.dept), total: d.total, present: d.present, absent: d.absent, vacation: d.vacation, rental: d.rental, overtime: d.overtime, leadman: d.leadman,
  })));
}

async function machineLog(a: SourceArgs): Promise<Row[]> {
  const r = await dayResult(a);
  if (!r) return [];
  const title = titlesOf(r.production.records);
  return r.production.machines.map((m) => {
    const line = screenLineOf(m.line);
    return {
      stage: m.stage, machine: m.machine, line, lineName: line ? lineName(line) : null, sub: m.line, fgBom: m.fgBom, mo: m.mo || null, component: m.part, parts: m.parts,
      day: m.day || null, night: m.night || null, total: m.day + m.night, key: m.key, figTitle: title.get(m.key) ?? null,
    };
  });
}

async function records(a: SourceArgs): Promise<Row[]> {
  const r = await dayResult(a);
  return (r?.production.records ?? []).map((x) => ({ ...x, mo: x.mo || null, kva: x.kva || null, partsNo: x.partsNo || null }));
}

const MTR_COMP: Record<string, string> = { Core: "core", "Top Cover": "topCover", Tank: "tank", "Cable Box": "cableBox" };

async function mtrWeek(a: SourceArgs): Promise<Row[]> {
  const w = (await dayResult(a, "full"))?.production.mtrWeek;
  if (!w) return [];
  const weekLabel = `Week ${w.week} plan vs supplied · ${formatDayShort(w.from)} to ${formatDayShort(w.to)}`;
  return w.rows.map((x) => ({
    week: w.week, weekLabel, soi: x.soi, mo: x.mo || null, bom: x.bom, due: x.due, supplied: x.supplied, gap: x.gap, status: x.status, dueIn: x.dueIn || null,
    ...Object.fromEntries(x.comps.map((c) => [MTR_COMP[c.component] ?? c.component, `${c.supplied} / ${c.due}`])),
  }));
}

/** The day's checks before its figures go out (lib/tracking/reportReadiness.ts): the run of the day, its consistency
 *  checks, the papers and attendance expected, Data quality, the delay notes and the lines without a target. */
async function checks(a: SourceArgs): Promise<Row[]> {
  const whole = await reportFor(a.day, "full");
  const ran = whole?.rd !== null && whole?.rd !== undefined ? isoOf(whole.rd) : null;
  const ok = !!whole?.out.result && ran === a.day;
  const [chips, noAtt, quality, targets] = ok ? await Promise.all([
    papersOfDay(a.day).catch(() => null),
    noAttendanceOfDay(a.day, a.shift === "full" ? undefined : SHIFT_WORD[a.shift]).catch(() => []),
    dataQuality(a.now).catch(() => null),
    prisma.lineTarget.findMany({ select: { line: true, perDay: true } }).catch(() => null),
  ]) : [null, [], null, []] as const;
  const rows = ok ? reportRows(managementReport(whole!.out)) : [];
  const withTarget = new Set((targets ?? []).filter((t) => (t.perDay ?? 0) > 0).map((t) => t.line.trim().toUpperCase()));
  const noTarget = !targets ? [] : [...new Set(rows.filter((r) => r.status !== "Completed" && r.sub).map((r) => r.sub.trim().toUpperCase()))].filter((l) => !withTarget.has(l)).sort();
  const ready = reportReadiness({
    day: a.day, ranDay: ok ? a.day : null, failedChecks: ok ? whole!.out.result!.checks.filter((c) => !c.ok) : [],
    // a shift's report counts that shift's papers only (the other shift's chip = expected none)
    papers: chips ? papersOfDayOf(a.day, a.shift === "full" ? chips : chips.map((c) => ({ ...c, [a.shift === "day" ? "night" : "day"]: "none" as const }))) : null,
    noAttendance: noAtt, quality, rows, noTarget,
    ordersHref: delayedMosHref(a.day),
  });
  if (ok && !quality) ready.items.push({ level: "review", source: "Data quality", count: 1, what: "The data checks could not be read: look at Log › Data quality", href: "/log/quality" });
  if (ok && !targets) ready.items.push({ level: "review", source: "Targets", count: 1, what: "The daily targets could not be read: look at Factory settings", href: "/admin/library?table=lineTargets" });
  return ready.items.map((i) => ({ level: i.level === "blocked" ? "Blocked" : "Needs review", source: i.source, count: i.count, what: i.what, href: i.href }));
}

async function quality(a: SourceArgs): Promise<Row[]> {
  const q = await dataQuality(a.now);
  return (q?.issues ?? []).map((i) => ({ severity: i.severity, source: i.source, line: i.line, mo: i.mo, model: i.model, stage: i.stage, qty: i.qty, unit: i.unit, day: i.day, what: i.what, fix: i.fix, href: i.href }));
}


// ── the app's screens as sources (#832): each a flat read of the screen's own feed ─────────────────────────────────

/** The Plan Tracker's MOs of the day's run (the plan month picked): the Parts window's blocks with their line. */
async function moBlocks(a: SourceArgs) {
  const run = await dayRun(a);
  if (!run) return [];
  return orderPartsOf(run.rep.out).filter((b) => !run.month || b.month === run.month).map((b) => ({ b, line: DASH_LINE[b.line as DashLine] ?? null }));
}

async function moStages(a: SourceArgs): Promise<Row[]> {
  return (await moBlocks(a)).flatMap(({ b, line }) => b.components.flatMap((c) => c.stages.map((st) => ({
    line, lineName: line ? lineName(line) : null, month: b.month, mo: b.mo, soi: b.soi || null, fg: b.fgBom, bom: b.bom || null, status: b.status, planned: b.plannedQty,
    component: c.component, stage: st.stage || "All stages", plan: st.plan, done: st.done, left: st.left, progress: st.plan > 0 ? st.done / st.plan : null,
    nextUnit: st.nextUnit, missing: st.parts.filter((x) => x.missing).length || null,
  }))));
}

async function moParts(a: SourceArgs): Promise<Row[]> {
  return (await moBlocks(a)).flatMap(({ b, line }) => b.components.flatMap((c) => c.stages.flatMap((st) => st.parts.map((x) => ({
    line, lineName: line ? lineName(line) : null, month: b.month, mo: b.mo, fg: b.fgBom, status: b.status, component: c.component, stage: st.stage || "All stages",
    partsNo: x.no, part: x.name, key: x.key ? "yes" : "", perUnit: x.perUnit, needed: x.needed, done: x.done, left: x.left, next: x.next, missing: x.missing ? "yes" : "",
  })))));
}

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

async function machineOutputRows(a: SourceArgs): Promise<Row[]> {
  const v = await machineOutputView(a.from, a.to);
  if (!v) return [];
  return machineOutput(v.entries, { from: a.from, to: a.to }).machines.flatMap((m) => m.parts.map((p) => ({
    shop: m.shop, machine: m.machine, stage: p.stage, part: p.part, partsNo: p.partsNo || null, fgs: p.fgs.join(", "), pieces: p.pieces, rows: p.rows, days: p.days,
    perDay: p.days ? p.pieces / p.days : null, extra: p.extra ?? "", machinePieces: m.pieces, machineShifts: m.shifts,
  })));
}

/** Capacity's daily view on the report day's attendance (a day after today has none: the usual figures). */
const capacityDay = (a: SourceArgs) => getDailyView(null, null, a.day <= factoryDayISO(a.now) ? a.day : null).catch(() => null);

async function capacity(a: SourceArgs): Promise<Row[]> {
  const v = await capacityDay(a);
  if (!v) return [];
  const top = v.result.bottleneck?.key;
  return v.result.resources.map((r) => ({
    kind: r.kind, resource: r.label, machines: r.machines.join(", ") || null, hoursPerDay: r.hoursPerDay, loadHours: r.loadHours, util: r.util,
    requiredMin: r.requiredMin, availableMin: r.availableMin, deficitMin: r.deficitMin || null, bottleneck: r.key === top ? "yes" : "",
  }));
}

async function capacityItems(a: SourceArgs): Promise<Row[]> {
  return ((await capacityDay(a))?.result.items ?? []).map((i) => ({ line: i.line, code: i.code, name: i.name, target: i.target, expected: i.expected, maxAlone: i.maxAlone, limitedBy: i.limitedBy }));
}

async function mtrAlloc(): Promise<Row[]> {
  const v = await mtrReconcileView();
  return (v?.alloc ?? []).map((r) => ({
    soi: r.soi, component: r.component, counted: r.counted, byModel: r.byModel, pool: r.pool, allocated: r.allocated, excess: r.excess, noOrder: r.noOrder ? "yes" : "",
    dests: r.dests.map((d) => `${d.mo} ${d.supplied}/${d.need}`).join(", ") || null, review: r.review.length || null,
  }));
}

const LOADERS: Record<SourceId, (a: SourceArgs) => Promise<Row[]>> = {
  lines, shiftStages, shiftRun, unitsByDay, orders, delivery, kpis, stageDone, componentProgress, papers, attendance, stops, mtr, extraWork,
  departments, deptAttendance, machineLog, records, mtrWeek, checks, quality,
  moStages, moParts, atRisk, stuckWork, wipAging, notSupplied, assembly, machineOutput: machineOutputRows, capacity, capacityItems, mtrAlloc,
};

/** A source's rows for the report's filters; [] when the data cannot be read (the block says it is empty). */
export function loadSource(id: SourceId, a: SourceArgs): Promise<Row[]> {
  return LOADERS[id](a);
}
