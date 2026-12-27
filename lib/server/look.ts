import "server-only";
import { PIECE_MOST } from "@/lib/domain/cardPieces";
import { drawnDays, type Glance, type LookAsk, type LookList } from "@/lib/domain/look";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { isoOf, serialOf } from "@/lib/domain/dates";
import type { PageDay } from "@/lib/domain/pageDay";
import { componentName } from "@/lib/domain/componentName";
import { formatDateTime, formatDayShort, formatFigure } from "@/lib/domain/format";
import { rowsOfLine } from "@/lib/domain/lv";
import { LINE_NAME, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { HELD_LABEL, type HeldAt } from "@/lib/domain/orderBoard";
import { typeOf } from "@/lib/domain/orderCalls";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import { machineWorkCentre, WORK_CENTRE_LABEL } from "@/lib/domain/shifts";
import { prisma } from "@/lib/db";
import { deptsOfRow, lineOfGroup, rowLabel } from "@/lib/tracking/dayDepts";
import { dayMachines, rowMachine, type DayMachine } from "@/lib/tracking/dayMachines";
import { addedByDay, lastPaper, manyOf, orderWords, roadOf, roadWords, usualWords } from "@/lib/tracking/look";
import { inSheets, machineName } from "@/lib/tracking/machineDays";
import { expectedOf } from "@/lib/tracking/orderSays";
import { workByOrder, type WorkBy } from "@/lib/tracking/ordersNow";
import { planRoad } from "@/lib/tracking/planRoads";
import { WENT_LABEL } from "@/lib/tracking/rowPlaces";
import { kindRows, totals } from "@/lib/tracking/workRules";
import { componentFinishView } from "./componentFlow";
import { dashboardTrendOf } from "./dashboardTrend";
import { stopHoursByWindow } from "./downtime";
import { logError } from "./errorLog";
import { factDeptDays, factOrderDone } from "./facts";
import { linePlans, paceOf } from "./linePlans";
import { oneOrder } from "./oneOrder";
import { boardOfRun } from "./orderBoard";
import { lateList, wordsOf } from "./ordersByStation";
import { oncePerInputs } from "./perInputs";
import { monthPlans } from "./planViews";
import { dayDeptOf } from "./todayPage";
import { recordsFeed } from "./recordsPage";
import { engineTracker, logView, paperDay, recordedDays, recordedRows, recordingPapersOf, reportFor } from "./tracking";

// What stands behind a thing on a page (#1355), a glance per kind: the order, the BoM, the recorded row, the machine, the
// line, a month plan, a type of a line and a department. Each is put together from the reads the pages make, kept once per change of the
// inputs, so a card opens at once; no figure of its own.

/** The recorded days a glance draws. */
const DAYS = 10;
/** The recorded days up to a day, oldest first. */
async function lastDays(day: string, n = DAYS): Promise<string[]> {
  const at = serialOf(day)!;
  return ((await recordedDays()) ?? []).filter((x) => x <= at).slice(0, n).map(isoOf).reverse();
}
/** A read that is not there at once is left out: the card opens without it, says so (`partial`) and is not kept. */
const soon = <T,>(p: Promise<T>, ms = 250): Promise<T | null> => Promise.race([p.catch((e: unknown) => { logError("a glance's read failed", e); return null; }), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
const PARTIAL = { partial: true as const }, isWhole = (g: Glance | null) => !g?.partial;
const shortMo = (mo: string) => mo.replace(/^.*\/MO\//, "");
/** An order as it is named everywhere: its BoM first, its number after it (Beda 27-12). */
const named = (bom: string | undefined, mo: string) => [bom, shortMo(mo)].filter(Boolean).join(", ");
const listName = (bom: string | undefined, mo: string) => (bom ? { name: bom, sub: shortMo(mo) } : { name: shortMo(mo) });

/** Every row up to a day, each on the line the engine placed it on, as Today reads them. */
const logTo = oncePerInputs(async (day: string) => { const log = await logView("2000-01-01", day); return log && [...log.entries, ...log.extra]; }, 3);

// ---------- the order and the BoM ----------

type Run = NonNullable<Awaited<ReturnType<typeof engineTracker>>>;
/** The orders of the plans, as the rows' pieces are placed on them. */
const knownMos = (run: Run, lines: readonly ProductLine[] = PRODUCT_LINES) => new Set([...(lines.includes("TR") ? run.tr : []), ...lines.flatMap((l) => (l === "TR" ? [] : rowsOfLine(run.lv, l)))].map((r) => r.mo.trim().toUpperCase()));
/** The lists with something in them, as long as a card may ask for. */
const listed = (all: readonly LookList[]): LookList[] => all.flatMap((l) => (l.items.length ? [{ ...l, items: l.items.slice(0, PIECE_MOST), ...(l.items.length > PIECE_MOST ? { more: l.items.length - PIECE_MOST } : {}) }] : []));

interface Worked { day: string; pieces: number; stage: string; machine: string; by: WorkBy[] }
/** Every order's worked days, its pieces of each and the station that made most of them: Working now's own rule (#1324). */
const worked = oncePerInputs(async (day: string): Promise<Map<string, Worked[]>> => {
  const [log, run] = await Promise.all([logTo(day), engineTracker(day)]), out = new Map<string, Worked[]>();
  if (!log || !run) return out;
  const known = knownMos(run), byDay = new Map<string, typeof log>();
  for (const e of log) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  for (const [d, rows] of [...byDay].sort((a, b) => a[0].localeCompare(b[0]))) {
    for (const [mo, by] of workByOrder(rows, known).by) {
      const most = [...by].sort((a, b) => b.pieces - a.pieces)[0];
      if (most) out.set(mo, [...(out.get(mo) ?? []), { day: d, pieces: by.reduce((n, w) => n + w.pieces, 0), stage: most.stage, machine: most.machine, by }]);
    }
  }
  return out;
});

async function orderLook(line: ProductLine, of: { mo?: string; bom?: string }, day: string): Promise<Glance | null> {
  const [one, late, work, finish, days] = await Promise.all([oneOrder(line, of, day), lateList(day), worked(day), soon(componentFinishView(await paperDay(day)).then((got) => ({ got }))), lastDays(day)]);
  if (!one) return null;
  const mos = [...new Set(one.rows.map((r) => r.mo))], mine = (late ?? []).filter((o) => o.line === line && mos.some((m) => m.toUpperCase() === o.mo.toUpperCase()));
  const ordered = one.rows.reduce((n, r) => n + r.required, 0), left = one.rows.reduce((n, r) => n + r.left, 0), daysLate = mine.length ? Math.max(...mine.map((o) => o.daysLate)) : null;
  const says = orderWords({ ordered, left }, one.needs, finish?.got ? expectedOf(one.needs, mos, finish.got.rows.filter((r) => r.line === line)) : {}, daysLate);
  const by = new Map<string, number>(), all = mos.flatMap((m) => work.get(m.toUpperCase()) ?? []).sort((a, b) => a.day.localeCompare(b.day)), last = all.at(-1);
  for (const w of all) by.set(w.day, (by.get(w.day) ?? 0) + w.pieces);
  const at = totals(all.flatMap((w) => w.by), (w) => [w.stage, w.machine].filter(Boolean).join(", "), (w) => w.pieces);
  const [first] = one.rows, due = one.rows.map((r) => r.due).filter((d) => !!d).sort()[0], reason = of.mo ? mine[0]?.reason : null;
  return {
    ...(finish ? {} : PARTIAL), title: first.bom || shortMo(first.mo), of: [of.mo ? first.bom && shortMo(first.mo) : manyOf(mos.length, "order"), typeOf(line, first.kva), first.customer].filter(Boolean).join(", "),
    lead: says.lead, tone: says.tone, ring: { done: Math.max(0, ordered - left), of: ordered }, road: roadOf(one.needs), ...(says.holds ? { holds: says.holds } : {}),
    days: drawnDays({ label: "Pieces on it a day", days: days.map((d) => ({ day: d, n: by.get(d) ?? 0 })), mark: null }),
    lists: listed([
      { id: "made", label: "Finished of each component", share: true, items: one.needs.filter((r) => r.need > 0).map((r) => ({ name: r.name, n: Math.max(0, r.need - r.left), of: null, all: r.need })) },
      { id: "stations", label: "Pieces recorded on it, by station", items: at.map(([name, n]) => ({ name, n, of: null })) },
    ]),
    facts: [
      ...(due && left > 0 ? [{ id: "due", label: "Due", value: formatDayShort(due), ...(daysLate ? { tone: "danger" as const } : {}) }] : []),
      ...(says.expected ? [{ id: "expected", label: "Expected finish", value: formatDayShort(says.expected), ...(due && says.expected > due ? { tone: "danger" as const } : {}) }] : []),
      ...(last ? [{ id: "paper", label: "Last paper", value: lastPaper(last) }] : left > 0 ? [{ id: "paper", label: "Papers", value: "None names it yet" }] : []),
      ...(reason ? [{ id: "reason", label: "Why late", value: reason }] : []),
    ],
  };
}

// ---------- the machine and the recorded row ----------

/** The machines of a day against their usual one, as Today lists them. */
const machinesOf = oncePerInputs(async (day: string): Promise<{ days: string[]; machines: DayMachine[] }> => {
  const [rows, days, list] = await Promise.all([logTo(day).then((x) => x ?? []), lastDays(day), prisma.machine.findMany({ select: { name: true, dept: true, center: true } })]);
  const centre = new Map(list.map((m) => { const c = machineWorkCentre(m.dept, m.center); return [machineName(m.name).toLowerCase(), c ? WORK_CENTRE_LABEL[c] : m.dept]; }));
  const shown = days.includes(day) ? days : [...days, day];
  return { days: shown, machines: dayMachines(rows, rows.filter((r) => r.day === day), shown, (m) => centre.get(m.toLowerCase()) ?? "", []) };
});
const machineDays = (m: DayMachine, mine?: number): Glance["days"] => drawnDays({
  label: "Pieces a day, both shifts", mark: m.usual ? { value: Math.round(m.usual), label: "usual" } : null,
  days: m.days.map((d, i) => ({ day: d.day, n: d.pieces, ...(mine !== undefined && i === m.days.length - 1 ? { mine } : {}) })),
});

async function machineLook(name: string, day: string, floor: boolean, lines: readonly ProductLine[]): Promise<Glance | null> {
  const from = addDaysISO(day, -6), [{ machines }, stops, log, run] = await Promise.all([machinesOf(day), floor ? soon(stopHoursByWindow([{ from, to: day }], new Date())) : null, logTo(day), engineTracker(day)]);
  const m = machines.find((x) => x.key.toLowerCase() === name.toLowerCase());
  if (!m) return null;
  const mine = (stops?.[0] ?? []).filter((s) => machineName(s.machine).toLowerCase() === m.key.toLowerCase()), hours = mine.reduce((n, s) => n + s.hours, 0);
  const worked = run && workByOrder((log ?? []).filter((r) => r.day === day && lines.includes(r.line) && rowMachine(r)?.toLowerCase() === m.key.toLowerCase()), knownMos(run, lines)), offOrders = worked?.off.reduce((n, o) => n + o.pieces, 0) ?? 0, bomOf = new Map(run ? [...run.tr, ...run.lv].map((r) => [r.mo.trim().toUpperCase(), r.bom]) : []);
  return {
    ...(floor && !stops ? PARTIAL : {}), title: m.machine, of: m.station ? "A station that writes no machine" : m.centre, ...usualWords(m.pieces, m.usual), days: machineDays(m),
    lists: listed([
      { id: "made", label: "What it made that day", items: m.most.map((x) => ({ name: x.what, n: x.n, of: null })) },
      { id: "orders", label: "Its pieces that day, by order", items: [...[...(worked?.by ?? [])].map(([mo, by]) => ({ ...listName(bomOf.get(mo), mo), n: by.reduce((n, w) => n + w.pieces, 0), of: null })), ...(offOrders > 0 ? [{ name: "On no order yet", n: offOrders, of: null }] : [])].sort((a, b) => b.n - a.n) },
    ]),
    facts: [...(m.day !== null || m.night !== null ? [{ id: "shifts", label: "Day, night", value: `${formatFigure(m.day ?? 0)}, ${formatFigure(m.night ?? 0)}` }] : []), ...(hours > 0 ? [{ id: "stops", label: "Stopped, 7 days", value: `${formatFigure(Math.round(hours * 10) / 10)} h`, tone: "warning" as const }] : [])],
  };
}

async function rowLook(id: number, lines: readonly ProductLine[]): Promise<Glance | null> {
  const own = (await recordedRows()).find((r) => r.id === id);
  if (!own) return null;
  const [feed, { machines }, papers] = await Promise.all([recordsFeed(own.day, own.day), machinesOf(own.day), recordingPapersOf([own.recording])]);
  const e = [...(feed?.entries ?? []), ...(feed?.extra ?? [])].find((r) => r.id === id);
  if (!feed || !e) return null;
  const pieces = e.extra !== undefined ? e.qty ?? 0 : recordedPieces(e) ?? e.qty ?? 0, name = rowMachine(e), m = name ? machines.find((x) => x.key.toLowerCase() === name.toLowerCase()) : undefined;
  const paper = e.recording === null ? undefined : papers[e.recording], file = paper?.files[e.place?.file ?? 0], image = file?.url && /\.(jpe?g|png|webp|gif)$/i.test(file.name) ? file : null;
  const mo = e.went?.at === "orders" || e.went?.at === "waiting" ? e.placedMo : "", order = mo && lines.includes(e.line) ? await oneOrder(e.line, { mo }, own.day).catch(() => null) : null;
  const ordered = order?.rows.reduce((n, r) => n + r.required, 0) ?? 0, left = order?.rows.reduce((n, r) => n + r.left, 0) ?? 0, usual = m ? usualWords(m.pieces, m.usual) : null;
  const unit = e.extra !== undefined && inSheets(e) ? "sheet" : "piece";
  return {
    title: componentName(e.part) || "No part name", of: [e.partsName || (e.partsNo && `Part ${e.partsNo}`), `${e.stage}, ${e.shift.toLowerCase()} shift`, formatDayShort(e.day)].filter(Boolean).join(", "),
    lead: e.voided ? "Voided: counted in no figure" : `${manyOf(pieces, unit)}${name ? ` on ${name}` : ""}${m?.pieces && !e.extra ? `, of its ${formatFigure(m.pieces)} that day` : ""}`, ...(usual?.tone === "danger" ? { tone: "danger" as const } : {}),
    ...(m ? { days: machineDays(m, e.extra !== undefined || e.voided ? undefined : pieces) } : {}),
    ...(image ? { photo: { url: image.url!, turn: image.turn ?? 0, top: e.place?.top ?? 0, bottom: e.place?.bottom ?? 0 } } : {}),
    facts: [
      ...(e.went ? [{ id: "went", label: "Where it went", value: e.went.at === "orders" ? named(order?.rows[0].bom, e.placedMo) : e.went.at === "waiting" ? feed.waits[e.id] ?? WENT_LABEL.waiting : WENT_LABEL[e.went.at], ...(e.went.at === "nothing" ? { tone: "danger" as const } : e.went.at === "waiting" ? { tone: "warning" as const } : {}) }] : []),
      ...(order && ordered ? [{ id: "order", label: "That order", value: left > 0 ? `${formatFigure(left)} of ${formatFigure(ordered)} still to finish` : `All ${formatFigure(ordered)} finished` }] : []),
      ...(m?.usual ? [{ id: "usual", label: "Its usual day", value: manyOf(Math.round(m.usual), "piece") }] : []),
      ...(paper?.at ? [{ id: "recorded", label: "Recorded", value: [paper.by, formatDateTime(paper.at)].filter(Boolean).join(", ") }] : e.by || e.at ? [{ id: "recorded", label: "Recorded", value: [e.by, e.at && formatDateTime(e.at)].filter(Boolean).join(", ") }] : []),
      ...(e.note.trim() ? [{ id: "note", label: "Its note", value: e.note.trim() }] : []),
    ],
  };
}

// ---------- the line, its types and its departments ----------

const heldShares = (rows: readonly { held: HeldAt; left: number }[]): Glance["shares"] => {
  const of = totals(rows.filter((r) => r.held !== "closed"), (r) => HELD_LABEL[r.held], (r) => r.left).map(([label, n]) => ({ label, n }));
  return of.length ? { label: "Where what is left stands", of } : undefined;
};

const leftOfTypes = (line: ProductLine, open: readonly { kva: string; left: number; required: number }[]): LookList => {
  const of = new Map(totals(open, (r) => typeOf(line, r.kva), (r) => r.required));
  return { id: "types", label: "Left of each type, of what its open orders ask", items: totals(open, (r) => typeOf(line, r.kva), (r) => r.left).map(([name, n]) => ({ name, n, of: null, all: of.get(name) })) };
};

async function lineLook(line: ProductLine, day: string): Promise<Glance | null> {
  const own = paperDay(day).then((x) => reportFor(x, "full")), out = own.then((r) => r?.out ?? null);
  out.catch(() => {});
  const [run, rep, pace, late, trend] = await Promise.all([engineTracker(day), own, paceOf(day, out), lateList(day), dashboardTrendOf(day, DAYS)]);
  if (!run || !rep) return null;
  const road = planRoad(linePlans(run, [line], day, pace, String(rep.inp.settings.offDays ?? ""))[0]), mine = trend?.find((t) => t.line === line), at = mine?.points.at(-1);
  const board = boardOfRun(run, line, day).board.rows.filter((r) => r.required > 0 && (r.months[0] ?? "") === road.month), mos = new Set(board.map((r) => r.mo.toUpperCase()));
  const all = (late ?? []).filter((o) => o.line === line), lateOf = all.filter((o) => mos.has(o.mo.toUpperCase()));
  return {
    title: LINE_NAME[line], of: `The plan of ${road.month}`, ...roadWords(road), ring: { done: road.done, of: road.planned },
    days: mine ? drawnDays({ label: "Units finished a day", mark: at?.target ? { value: at.target, label: "target" } : null, days: mine.points.filter((p) => p.state !== "off").map((p) => ({ day: p.day, n: p.made, target: p.target })) }) : [],
    lists: listed([leftOfTypes(line, board.filter((r) => r.held !== "closed"))]), shares: heldShares(board),
    facts: [
      ...(at && at.made !== null ? [{ id: "finished", label: `Finished ${formatDayShort(at.day)}`, value: `${formatFigure(at.made)}${at.target === null ? "" : ` of ${formatFigure(at.target)}`}`, ...(at.diff !== null && at.diff < 0 ? { tone: "danger" as const } : {}) }] : []),
      { id: "late", label: "Late orders of it", value: formatFigure(lateOf.length), ...(lateOf.length ? { tone: "danger" as const } : {}) },
      ...(all.length > lateOf.length ? [{ id: "other", label: "Late from other plans", value: formatFigure(all.length - lateOf.length), tone: "danger" as const }] : []),
    ],
  };
}

/** A plan of a month, whichever it is: what is left of it by type and by station. */
async function planLook(key: string, day: string, lines: readonly ProductLine[]): Promise<Glance | null> {
  const [plans, run] = await Promise.all([keptPlans(day), engineTracker(day)]), plan = plans?.find((p) => p.key === key);
  if (!plan || !run || !lines.includes(plan.line)) return null;
  const { line, month } = plan, open = boardOfRun(run, line, day).board.rows.filter((r) => r.required > 0 && (r.months[0] ?? "") === month && r.held !== "closed");
  return {
    title: `${LINE_NAME[line]}, ${month || "no month"}`, of: manyOf(plan.orders, "order"), lead: plan.left > 0 ? `${formatFigure(plan.left)} of ${formatFigure(plan.planned)} still to finish` : `All ${formatFigure(plan.planned)} finished`,
    tone: plan.late ? "danger" : plan.left > 0 ? "warning" : "success", ring: { done: plan.made, of: plan.planned },
    lists: listed([leftOfTypes(line, open)]), shares: heldShares(open),
    facts: [{ id: "late", label: "Late orders", value: formatFigure(plan.late), ...(plan.late ? { tone: "danger" as const } : {}) }, ...(plan.changed || plan.cancelled ? [{ id: "changes", label: "Changed, cancelled", value: `${formatFigure(plan.changed)}, ${formatFigure(plan.cancelled)}` }] : [])],
  };
}
const keptPlans = oncePerInputs((day: string) => monthPlans(day));

/** The units done to date of every order over the last days, one read for every type. */
const doneToDate = oncePerInputs(async (day: string) => {
  const days = await lastDays(day, DAYS + 1), rows = days.length ? await factOrderDone(days[0], day) : [];
  return { days, rows: rows.map((r) => ({ day: isoDay(r.day), line: r.line, mo: r.mo.trim().toUpperCase(), done: r.orderDone ?? 0 })) };
});
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

async function typeLook(line: ProductLine, kind: string, day: string): Promise<Glance | null> {
  const [run, late, done] = await Promise.all([engineTracker(day), lateList(day), soon(doneToDate(day), 600)]);
  if (!run) return null;
  const of = (closed: boolean) => boardOfRun(run, line, day, closed).board.rows.filter((r) => r.required > 0 && typeOf(line, r.kva) === kind), open = of(false).filter((r) => r.held !== "closed");
  const words = wordsOf((late ?? []).filter((o) => o.line === line)), lateOf = open.flatMap((r) => { const w = words.get(r.mo.toUpperCase()); return w ? [{ mo: r.mo, bom: r.bom, days: w.daysLate }] : []; }).sort((a, b) => b.days - a.days);
  const [sum] = kindRows(open.map((r) => ({ kind, held: r.held, required: r.required, made: r.made, left: r.left, late: words.has(r.mo.toUpperCase()) })));
  if (!sum) return null;
  const mos = new Set(of(true).map((r) => r.mo.trim().toUpperCase())), mine = (done?.rows ?? []).filter((r) => r.line === line && mos.has(r.mo));
  const days = done ? addedByDay(done.days.map((d) => ({ day: d, done: mine.filter((r) => r.day === d).reduce((n, r) => n + r.done, 0) }))) : [];
  return {
    ...(done ? {} : PARTIAL), title: kind, of: `${LINE_NAME[line]}, ${manyOf(sum.orders, "open order")}`, lead: `${formatFigure(sum.left)} of ${formatFigure(sum.planned)} still to finish`, tone: sum.late ? "danger" : "warning", ring: { done: sum.made, of: sum.planned },
    days: drawnDays({ label: "Units finished a day", days, mark: null }),
    lists: listed([{ id: "latest", label: "Its late orders, days late", items: lateOf.map((o) => ({ ...listName(o.bom, o.mo), n: o.days, of: null })) }]), shares: heldShares(open),
    facts: [{ id: "late", label: "Late orders", value: formatFigure(sum.late), ...(sum.late ? { tone: "danger" as const } : {}) }, ...(lateOf[0] ? [{ id: "top", label: "The latest", value: `${named(lateOf[0].bom, lateOf[0].mo)}, ${manyOf(lateOf[0].days, "day")}`, tone: "danger" as const }] : [])],
  };
}

const deptDays = oncePerInputs(async (day: string) => { const days = await lastDays(day); return { days, rows: days.length ? await factDeptDays(days[0], day) : [] }; });
async function deptLook(line: ProductLine, key: string, d: Pick<PageDay, "day" | "shift">): Promise<Glance | null> {
  const [{ days, rows }, now] = await Promise.all([deptDays(d.day), dayDeptOf(d, line, key)]), depts = deptsOfRow(key, line, now?.cells ?? []);
  // `shares` stand in the order of the row's departments
  const at = depts.map((dept, i) => ({ dept, state: now?.shares[i]?.state ?? "nowork" })), made = at.filter((x) => x.state === "made").map((x) => x.dept), owed = at.filter((x) => x.state === "nopaper").map((x) => x.dept);
  if (!now || (!made.length && !owed.length)) return null;
  // a meter box's cutting and bending are counted in pieces, with no whole unit (ADR 0129): said by their share
  const cells = now.cells.filter((r) => lineOfGroup(r.group) === line && made.includes(r.dept)), own = cells.filter((r) => r.units !== null && r.target !== null), short = own.filter((r) => r.units! < r.target!).length;
  const shares = depts.flatMap((dept) => { const x = cells.find((r) => r.dept === dept && r.achieved !== null); return x ? [{ dept, share: Math.round(x.achieved! * 100) }] : []; });
  const name = (r: (typeof cells)[number]) => (depts.length > 1 ? `${componentName(r.label)}, ${r.dept.toLowerCase()}` : componentName(r.label)), pieces = cells.filter((r) => r.pieces > 0).sort((a, b) => b.pieces - a.pieces);
  return {
    title: rowLabel(key), of: [LINE_NAME[line], formatDayShort(d.day), d.shift !== "full" && `${d.shift} shift`].filter(Boolean).join(", "),
    ...(!made.length ? { lead: key === "deliver" ? "The MTR has no row of it yet" : "Its paper has not come in", tone: "warning" as const } : own.length ? { lead: short ? `${formatFigure(short)} of ${manyOf(own.length, "component")} under the day's target` : "Every component made its target", tone: short ? "danger" as const : "success" as const }
      : { lead: shares.length ? `Of the day's target: ${shares.map((x) => `${x.dept.toLowerCase()} ${formatFigure(x.share)}%`).join(", ")}` : "Nothing counted that day", ...(shares.length ? { tone: shares.every((x) => x.share >= 100) ? "success" as const : "danger" as const } : {}) }),
    lists: listed([own.length ? { id: "against", label: "Whole units against the target", items: [...own].sort((a, b) => a.units! / (a.target || 1) - b.units! / (b.target || 1)).map((r) => ({ name: name(r), n: r.units!, of: r.target })) }
      : { id: "against", label: "Pieces that day", items: pieces.map((r) => ({ name: name(r), n: Math.round(r.pieces), of: null })) }]),
    days: depts.flatMap((dept) => drawnDays({ label: `${depts.length > 1 ? `${dept}, share` : "Share"} of the target a day${d.shift === "full" ? "" : ", both shifts"}`, percent: true, mark: { value: 100, label: "target" }, days: days.map((on) => { const x = rows.find((r) => isoDay(r.day) === on && lineOfGroup(r.group) === line && r.dept === dept && r.achieved !== null); return { day: on, n: x ? Math.round(x.achieved! * 100) : null }; }) })),
    facts: made.length && owed.length ? [{ id: "owed", label: "No paper yet", value: owed.map((x) => x.toLowerCase()).join(", "), tone: "warning" as const }] : [],
  };
}

/** What the person asking may read. */
export interface LookSees { orders: readonly ProductLine[]; trace: boolean; records: boolean; floor: boolean; plans: readonly ProductLine[] }
const keptOrder = oncePerInputs((line: string, mo: string | null, bom: string | null, day: string) => orderLook(line as ProductLine, mo ? { mo } : { bom: bom! }, day), 200, isWhole);
const keptLine = oncePerInputs((line: string, day: string) => lineLook(line as ProductLine, day), 12);
const keptType = oncePerInputs((line: string, kind: string, day: string) => typeLook(line as ProductLine, kind, day), 60, isWhole);

/** A glance, or null when nothing is known of the thing or the person may not read it. */
export async function look(ask: LookAsk & { day: string }, sees: LookSees): Promise<Glance | null> {
  const { kind, id, line, day } = ask;
  if (kind === "row") return sees.records && /^\d{1,9}$/.test(id) ? rowLook(Number(id), sees.orders) : null;
  if (kind === "machine") return sees.records ? machineLook(id, day, sees.floor, sees.orders) : null;
  if (kind === "order" || kind === "bom") {
    if (!sees.trace) return null;
    // a link that names no line: the line that has the order
    for (const l of line ? [line] : sees.orders) if (sees.orders.includes(l)) { const got = await (kind === "order" ? keptOrder(l, id, null, day) : keptOrder(l, null, id, day)); if (got) return got; }
    return null;
  }
  if (kind === "plan") return planLook(id, day, sees.plans);
  const l = line ?? (kind === "line" ? sees.plans.find((x) => x === id) : undefined);
  if (!l || !sees.plans.includes(l)) return null;
  return kind === "line" ? keptLine(l, day) : kind === "type" ? keptType(l, id, day) : deptLook(l, id, { day, shift: ask.shift ?? "full" });
}
