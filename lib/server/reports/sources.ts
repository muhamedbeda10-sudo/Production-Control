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
import { ENG, orderPartsOf, weekCompsOf } from "@/lib/tracking/engine";
import { delayedBomRows } from "@/lib/tracking/delayedBoms";
import { moWaitsOn } from "@/lib/domain/rules/stageWaits";
import { RECORD_STAGES } from "@/lib/domain/rules/routing";
import { partsOfBom } from "@/lib/tracking/orderParts";
import { partsNamesOf } from "@/lib/tracking/partsMap";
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
  engineAssemblyReadiness, engineDelivery, engineDeliveryRisk, engineNotSupplied, engineStuckWork, engineWipAging, extraWorkOf, logView, machineOutputView, mtrPageView,
  mtrReconcileView, noAttendanceOfDay, papersOfDay, reportFor,
} from "@/lib/server/tracking";
import { papersOfDayOf } from "@/lib/tracking/papersNudge";
import { reportReadiness } from "@/lib/tracking/reportReadiness";
import { prisma } from "@/lib/db";
import { stopHoursByWindow, stopHoursIn } from "@/lib/server/downtime";
import { dashboardTrendOf } from "@/lib/server/dashboardTrend";
import { kpisOf } from "@/lib/server/kpis";
import { dataQualityKept } from "@/lib/server/dataQuality";
import { machineOutput } from "@/lib/tracking/machineOutput";
import { factPaperRows, factPartRows, factStageRows } from "@/lib/server/facts";
import { bottlenecksView, componentFinishView, forecastAccuracyView } from "@/lib/server/componentFlow";
import type { ByLine } from "@/lib/tracking/watchList";
import { requestsView } from "@/lib/server/requests";
import { delaysView } from "@/lib/server/delays";
import { isOpenRequest, isOverdue, requestKindLabel, requestPriorityLabel, requestStatusLabel } from "@/lib/domain/requests";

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
      units: d.units, pieces: d.pieces || null, shown: d.shown, shownFormat: typeof d.shown === "number" ? "int" : "text", target: d.target, counted: d.counted, achieved: d.achieved,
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
  const rep = await reportFor(a.day, a.shift);
  const r = rep?.out.result && rep.rd !== null && isoOf(rep.rd) === a.day ? rep.out.result : null;
  if (!r) return [];
  const title = titlesOf(r.production.records);
  // the Parts # by their names off the parts maps, as the Log names them (#1061, Beda 16-12: what each machine made by name)
  const named = partsNamesOf(rep!.inp.pmap);
  return r.production.machines.map((m) => {
    const line = screenLineOf(m.line);
    const fgBom = String(m.fgBom ?? ""), [fg, bom] = fgBom.includes("·") ? fgBom.split("·").map((x) => x.trim()) : [fgBom, fgBom.replace(/^[A-Z]+-/, "")];
    const nos = String(m.parts ?? "").trim(), whole = !nos || /^whole$/i.test(nos);
    const partNames = whole ? null : named({ bom, fg, part: String(m.part), partsNo: nos, stage: m.stage }) || nos;
    return {
      stage: m.stage, machine: m.machine, line, lineName: line ? lineName(line) : null, sub: m.line, fgBom: m.fgBom, mo: m.mo || null, component: m.part, parts: m.parts,
      partNames, item: `${m.part}${partNames ? ` · ${partNames}` : " · whole"}`,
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
  // what the MTR sent on the day itself, per MO, else per SOI + BoM (an MTR row often has no MO): the rows to light (#1086)
  const k = (...xs: unknown[]) => xs.map((x) => String(x ?? "").trim().toLowerCase()).join("\u0000");
  const sent = new Map<string, Map<string, number>>(); // key -> item (the MTR's product) -> pieces
  for (const r of (await mtrPageView(a.day, a.day)).rows) if (!r.gone) {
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

/** The day's checks before its figures go out (lib/tracking/reportReadiness.ts): the run of the day, its consistency
 *  checks, the papers and attendance expected, Data quality, the delay notes and the lines without a target. */
async function checks(a: SourceArgs): Promise<Row[]> {
  const whole = await reportFor(a.day, "full");
  const ran = whole?.rd !== null && whole?.rd !== undefined ? isoOf(whole.rd) : null;
  const ok = !!whole?.out.result && ran === a.day;
  const [chips, noAtt, quality] = ok ? await Promise.all([
    papersOfDay(a.day).catch(() => null),
    noAttendanceOfDay(a.day, a.shift === "full" ? undefined : SHIFT_WORD[a.shift]).catch(() => []),
    dataQualityKept(a.now).catch(() => null),
  ]) : [null, [], null] as const;
  const rows = ok ? reportRows(managementReport(whole!.out)) : [];
  // a line with no target valid on the day (#1011: the targets are dated)
  const targets = ok ? targetRows(whole!.inp.settings.targets) : [];
  const noTarget = [...new Set(rows.filter((r) => r.status !== "Completed" && r.sub).map((r) => r.sub.trim().toUpperCase()))].filter((l) => (targetOn(targets, { line: l }, a.day) ?? 0) <= 0).sort();
  const ready = reportReadiness({
    day: a.day, ranDay: ok ? a.day : null, failedChecks: ok ? whole!.out.result!.checks.filter((c) => !c.ok) : [],
    // a shift's report counts that shift's papers only (the other shift's chip = expected none)
    papers: chips ? papersOfDayOf(a.day, a.shift === "full" ? chips : chips.map((c) => ({ ...c, [a.shift === "day" ? "night" : "day"]: "none" as const }))) : null,
    noAttendance: noAtt, quality, rows, noTarget,
    ordersHref: delayedMosHref(a.day),
  });
  if (ok && !quality) ready.items.push({ level: "review", source: "Data quality", count: 1, what: "The data checks could not be read: look at Log › Data quality", href: "/log/quality" });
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

async function moStages(a: SourceArgs): Promise<Row[]> {
  const run = await dayRun(a);
  // the MO's own figures (done, achievement) by its key, as the engine gives them
  const orders = new Map((run?.rep.out.result?.orders ?? []).map((o) => [String(o.key), o]));
  return (await moBlocks(a)).flatMap(({ b, line }) => {
    const o = orders.get(b.key);
    return b.components.flatMap((c) => {
      // where the component waits (#1064, Beda 16-12): its first stage, in order, with units still left
      const at = c.stages.find((st) => st.stage && st.left > 0);
      const stuckAt = at ? `${at.stage} (${at.left} left)` : null;
      return c.stages.map((st) => {
        // the day's additions of the shift picked (the other shift's empty)
        const madeDay = a.shift === "night" ? null : st.madeDay || null, madeNight = a.shift === "day" ? null : st.madeNight || null;
        return {
          line, lineName: line ? lineName(line) : null, month: b.month, mo: b.mo, soi: b.soi || null, fg: b.fgBom, bom: b.bom || null, status: b.status, planned: b.plannedQty,
          orderDone: typeof o?.done === "number" ? o.done : null, achievement: typeof o?.achievement === "number" ? o.achievement : null,
          component: c.component, stage: st.stage || "All stages", stageShort: st.stage ? STAGE_SHORT[st.stage] ?? st.stage : "ALL", plan: st.plan, done: st.done, left: st.left, progress: st.plan > 0 ? st.done / st.plan : null,
          nextUnit: st.nextUnit, missing: st.parts.filter((x) => x.missing).length || null,
          madeDay, madeNight, today: (madeDay ?? 0) + (madeNight ?? 0) || null,
          doneOf: st.plan ? `${st.done}/${st.plan}` : null, stuckAt,
        };
      });
    });
  });
}

async function moParts(a: SourceArgs): Promise<Row[]> {
  return (await moBlocks(a)).flatMap(({ b, line }) => b.components.flatMap((c) => c.stages.flatMap((st) => {
    const hasLoose = st.parts.some((x) => x.loose > 0) ? "yes" : "";
    return st.parts.map((x) => ({
      line, lineName: line ? lineName(line) : null, month: b.month, mo: b.mo, fg: b.fgBom, status: b.status, component: c.component, stage: st.stage || "All stages",
      partsNo: x.no, part: x.name, key: x.key ? "yes" : "", perUnit: x.perUnit, needed: x.needed, done: x.done, left: x.left, next: x.next, missing: x.missing ? "yes" : "",
      loose: x.loose || null, hasLoose,
    }));
  })));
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
  // what the day (the shift picked) added to each MO's part at each stage, from its Parts window (the old MO Items' TODAY)
  const today = new Map<string, { madeDay: number | null; madeNight: number | null }>();
  for (const { b } of await moBlocks(a)) for (const c of b.components) for (const st of c.stages) if (st.stage)
    today.set([b.mo, c.component, st.stage].join("\u0000"), { madeDay: a.shift === "night" ? null : st.madeDay || null, madeNight: a.shift === "day" ? null : st.madeNight || null });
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
          madeDay: t?.madeDay ?? null, madeNight: t?.madeNight ?? null, today: (t?.madeDay ?? 0) + (t?.madeNight ?? 0) || null,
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
    component: c.component, ready: c.ready, holds: yes(c.holds), waitsAt: c.waitsAt, href: o.href,
  }))));
}

// ── the component flow (#1109, ADR 0124) ──
async function bottlenecks(a: SourceArgs): Promise<Row[]> {
  return ((await bottlenecksView(a.day))?.rows ?? []).map((b) => ({ ...b, lineName: lineName(b.line), byTarget: yes(b.byTarget), worst: yes(b.worst) }));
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
    (shop === "TR" ? ["TX"] : ["MB", "USS", "PSS"]).map((line) => targetOn(rows, { line, machine, stage, component: part }, a.to)).find((t) => t !== null) ?? null;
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

async function requests(a: SourceArgs): Promise<Row[]> {
  const today = factoryDayISO(a.now);
  return (await requestsView()).rows.map((r) => ({
    id: r.id, received: r.received, from: r.fromName, subject: r.subject, ask: r.ask, kind: requestKindLabel(r.kind), priority: requestPriorityLabel(r.priority),
    due: r.due, status: requestStatusLabel(r.status), open: yes(isOpenRequest(r.status)), overdue: yes(isOverdue(r, today)),
    lines: r.lines.join(", "), refs: r.refs.join(", "), orders: r.summary || null, answer: r.answer || null,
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
  const shift = SHIFT_WORD[a.shift];
  return (await factPaperRows(a.from, a.to)).filter((r) => !shift || r.shift === shift).map(({ day, line, counted, ...r }) => ({
    ...r, day: dayOf(day), ...withLine(line), counted: yes(counted), mo: r.mo || null,
  }));
}

const LOADERS: Record<SourceId, (a: SourceArgs) => Promise<Row[]>> = {
  lines, shiftStages, shiftRun, unitsByDay, orders, delayedBoms, delivery, kpis, stageDone, componentProgress, papers, attendance, stops, mtr, extraWork,
  departments, deptAttendance, machineLog, records, mtrWeek, checks, quality,
  moStages, moParts, bomParts, planLines, atRisk, stuckWork, wipAging, notSupplied, assembly, machineOutput: machineOutputRows, mtrAlloc, requests, delays, targets,
  factStages, factParts, factPapers, bottlenecks, componentFinish, kitComponents, forecastChecks,
};

/** A source's rows for the report's filters; [] when the data cannot be read (the block says it is empty). */
export function loadSource(id: SourceId, a: SourceArgs): Promise<Row[]> {
  return LOADERS[id](a);
}
