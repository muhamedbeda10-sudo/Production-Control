import "server-only";
import { createHash } from "node:crypto";
import type { MachineDayPlan, Prisma } from "@prisma/client";
import { prisma, withAuditReason } from "@/lib/db";
import { componentName, PLAN_PARTS } from "@/lib/domain/componentName";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, isoOf, parseISODate, serialOf, toISODate } from "@/lib/domain/dates";
import { formatDayShort } from "@/lib/domain/format";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { PLAN_DAYS, stationKey, workKey, type ApprovedJob, type DayOutcome, type MachinePlan, type Measure, type Placed, type Resource, type Speed, type Work, type WorkPart } from "@/lib/domain/machinePlan";
import { planRowKey } from "@/lib/domain/orderBoard";
import { mbKindOfProduct, mbPiecesOfPlanPart } from "@/lib/domain/rules/meterBoxPieces";
import { partNos, recordedPieces } from "@/lib/domain/rules/partNumbers";
import { PAPER_DAYS } from "@/lib/domain/rules/queues";
import { machineNames, planStageOf, routingOf, SHOT } from "@/lib/domain/rules/routing";
import { targetRowOn } from "@/lib/domain/rules/targets";
import { machineWorkCentre, WORK_CENTRE_LABEL } from "@/lib/domain/shifts";
import { FINS, stationListOf, type Station } from "@/lib/domain/stationList";
import type { CrewInput, MoveInput, QueueInput } from "@/lib/schemas/machinePlan";
import { isOff } from "@/lib/tracking/engine";
import { machineName } from "@/lib/tracking/machineDays";
import { approvedKey, dayJobs, machinePlanOf, makersOf, outcomeOf, routeMachines, speedsOf, stillOf, type DayMade, type MadeRow } from "@/lib/tracking/machinePlan";
import { monthName } from "@/lib/tracking/oldTracker";
import { rowDept } from "@/lib/tracking/paperGrid";
import { paperPartOf, RECORDED_AS, STATION_STAGE } from "@/lib/tracking/panelSays";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { targetRows } from "@/lib/tracking/plantSettings";
import { bottlenecksView } from "./componentFlow";
import { UserError } from "./errors";
import { factStageRows } from "./facts";
import { notIn, owedPapers } from "./machinePapers";
import { boardOfRun } from "./orderBoard";
import { lateList, wordsOf } from "./ordersByStation";
import { oncePerInputs } from "./perInputs";
import { planBomOf } from "./planBoms";
import { engineTracker, logView, trackingInputs } from "./tracking";

// The plan of the machines (ADR 0153): read, arranged and approved here, by the page, the API's cards and the assistant
// alike. What is left and ready is the Orders page's own; how fast a machine goes, where work goes and on which day is
// lib/tracking/machinePlan.ts. Nothing here changes a figure.

/** How far back the papers are read for who makes a part and how fast. */
const BACK_DAYS = 45;
/** The stations a paper of names no machine at, as the stored facts call them. */
const STATION_STAGES = ["Welding", SHOT, "Painting"] as const;
const PLANNED: ReadonlySet<Station> = new Set(["Cut", "Pressing", "Bending", "Welding", "ShotBlast", "Painting"]);
/** The plan lines whose work is counted in pieces, as the targets name them. */
const TARGET_LINES = ["TX", "MB"] as const;
const lc = (s: string) => s.trim().toLowerCase();
const day0 = (s: string) => parseISODate(s)!;

type By = { id: number | null; name: string | null };

// ---------- what is read from the plans and the papers ----------

/** A component the plans name, as against a loose piece. */
const isComponent = (part: string) => Object.hasOwn(PLAN_PARTS, part.trim().toUpperCase());
const isFins = (e: Pick<LogEntry, "part">) => /^fins\b/i.test(e.part.trim());
/** What a recorded row made, a part a row; the panels' whole components and the fins count in units. A loose piece of a panel
 *  (a washer, a gasket holder) is pieces. */
function madeOf(e: LogEntry): MadeRow[] {
  const machine = machineName(e.machine), parts = partNos(e.partsNo), base = { day: e.day, machine, line: e.line, component: isFins(e) ? "Fins" : e.part };
  if (!machine || e.voided || !e.qty || parts === null) return [];
  const unit: Measure = isFins(e) || (e.line === "LV" && !parts.length && isComponent(e.part)) ? "units" : "pcs";
  return parts.length ? parts.map((n) => ({ ...base, unit, part: String(n), amount: e.qty! })) : [{ ...base, unit, part: "", amount: recordedPieces(e) ?? e.qty }];
}

interface Base {
  today: string; papersTo: string | null; days: string[]; works: Work[]; machines: { name: string; centre: string }[];
  stations: { key: string; stage: string; line: ProductLine }[];
  mayOf: (w: Work, x: WorkPart, among?: readonly string[]) => string[]; routeOf: (w: Work, x: WorkPart) => string[];
  speeds: (machine: string, line?: string) => Record<Measure, Speed | null>; paceOf: (w: Work) => Speed | null;
}

/** All that does not move with what a person arranged: kept until the papers, the plans, the settings or the day change. */
const baseOf = oncePerInputs(async (): Promise<Base | null> => {
  const now = new Date(), today = factoryDayISO(now), [run, inputs, queues, rows] = await Promise.all([engineTracker(), trackingInputs(), bottlenecksView(), prisma.machine.findMany({ where: { active: true }, orderBy: [{ dept: "asc" }, { sortOrder: "asc" }, { id: "asc" }] })]);
  if (!run || !inputs) return null;
  const papersTo = run.papersTo, late = await lateList(papersTo && papersTo > today ? papersTo : today), log = await logView(addDaysISO(papersTo ?? today, -BACK_DAYS), papersTo ?? today);
  const routing = routingOf(inputs.settings.routing), targets = targetRows(inputs.settings.targets);

  // the first day no paper has touched yet, then the working days after it
  const days: string[] = [];
  for (let d = serialOf(papersTo && papersTo >= today ? addDaysISO(papersTo, 1) : today)!; days.length < PLAN_DAYS; d++) if (!isOff(d, inputs.settings.offDays)) days.push(isoOf(d));

  const made = (log?.entries ?? []).flatMap(madeOf), makers = makersOf(made);
  const machines = rows.map((m) => { const c = machineWorkCentre(m.dept, m.center); return { name: m.name, centre: c ? WORK_CENTRE_LABEL[c] : m.dept }; }), names = machines.map((m) => m.name);
  // a route that names no machine: those that did this stage of the line, else the station itself
  const did = new Map<string, Set<string>>();
  for (const e of log?.entries ?? []) if (!e.voided && e.machine.trim()) { const k = `${e.line}|${lc(String(planStageOf(e.stage)))}`; did.set(k, (did.get(k) ?? new Set()).add(machineName(e.machine))); }

  const works: Work[] = [], stations = new Map<string, Base["stations"][number]>();
  for (const line of PRODUCT_LINES) {
    const { board } = boardOfRun(run, line, papersTo ?? today), blocks = new Map(run.parts.filter((b) => screenLineOf(b.line) === line).map((b) => [planRowKey(b.mo.toUpperCase(), monthName(b.month)), b]));
    const place = new Map(board.rows.map((r, i) => [planRowKey(r.mo, r.months[0]), { i, r }]));
    for (const s of stationListOf(board, wordsOf((late ?? []).filter((o) => o.line === line)), line === "TR" ? run.finsLeft : undefined).rows) {
      if (!PLANNED.has(s.station) || s.ready <= 0 || s.hold) continue;
      const fins = s.partKey === FINS, component = fins ? "Fins" : paperPartOf(line, { key: s.partKey, name: s.part }), stage = RECORDED_AS[STATION_STAGE[s.station]], at = place.get(planRowKey(s.mo, s.month));
      const block = blocks.get(planRowKey(s.mo.toUpperCase(), s.month)), stages = block?.components.find((c) => lc(c.component) === lc(component))?.stages ?? [], here = stages.find((x) => planStageOf(x.stage) === planStageOf(stage)), before = stages[stages.indexOf(here!) - 1];
      const machineWork = fins || !(STATION_STAGES as readonly string[]).includes(stage), mine = machineWork && line !== "LV" ? here?.parts ?? [] : [];
      const parts = mine.flatMap((p): WorkPart[] => {
        const came = s.station === "Cut" ? p.left : Math.min(p.left, Math.max(0, (before?.parts.find((b) => b.no === p.no && b.name === p.name)?.done ?? p.needed) - p.done));
        return came > 0 ? [{ key: p.no === null ? p.name.replace(/,/g, " ") : String(p.no), name: p.name, left: Math.ceil(came) }] : [];
      });
      // Orders counts a box's part in pieces (three hinge covers a box); the stations' paces are in boxes
      const per = line === "MB" ? mbPiecesOfPlanPart(component, mbKindOfProduct(s.product)) : 1, units = Math.ceil(s.ready / per);
      const whole = !parts.length, unit: Measure = !machineWork || fins || line === "LV" || (line === "TR" && whole) ? "units" : "pcs";
      if (!machineWork) stations.set(stationKey(stage, line), { key: stationKey(stage, line), stage, line });
      const w = { line, mo: s.mo, month: s.month, component, stage };
      works.push({
        ...w, key: workKey(w), bom: s.bom, unit, units, coming: Math.ceil((s.coming ?? 0) / per), daysLate: s.late?.daysLate ?? null, due: s.due, urgent: s.priority, rank: at?.i ?? 9999,
        begun: !!at && Object.values(at.r.cells).some((c) => c.segments.some((x) => x.done > 0)),
        parts: whole ? [{ key: "", name: "", left: unit === "pcs" ? Math.ceil(s.ready) : units }] : parts,
      });
    }
  }
  const isStation = (w: Work) => w.component !== "Fins" && (STATION_STAGES as readonly string[]).includes(w.stage);
  const routeOf = (w: Work, x: WorkPart): string[] => {
    if (isStation(w)) return [stationKey(w.stage, w.line)];
    const step = routing.stepFor(w.line, w.component, Number(x.key) || 0, w.stage), words = machineNames(step?.machines ?? "");
    if (words.length) return routeMachines(words, names);
    const own = names.filter((m) => did.get(`${w.line}|${lc(String(planStageOf(w.stage)))}`)?.has(machineName(m)));
    return own.length ? own : [stationKey(w.stage, w.line)];
  };
  for (const w of works) for (const x of w.parts) for (const key of routeOf(w, x)) if (!names.includes(key)) stations.set(key, { key, stage: w.stage, line: w.line });
  const paces = new Map((queues?.rows ?? []).map((q) => [`${q.line}|${lc(q.component)}|${lc(String(planStageOf(q.stage)))}`, q]));
  return {
    today, papersTo, days, works, machines, stations: [...stations.values()], routeOf,
    mayOf: (w, x, among) => { const route = among ? [...among] : routeOf(w, x); return isStation(w) ? route : makers({ line: w.line, component: w.component, part: x.key }, route); },
    // a target set for the machine itself, never its line's: a machine's target counts pieces as the papers write them
    speeds: speedsOf(made, (m) => TARGET_LINES.map((line) => targetRowOn(targets, { line, machine: m }, days[0])).find((r) => r?.machine && r.perDay)?.perDay ?? null),
    paceOf: (w) => { const q = paces.get(`${w.line}|${lc(w.component)}|${lc(String(planStageOf(w.stage)))}`); return q?.pace && (q.byTarget || q.paperDays >= PAPER_DAYS.enough) ? { perDay: q.pace, days: q.paperDays, byTarget: q.byTarget } : null; },
  };
}, 2);

// ---------- what a person arranged ----------

const placedOf = (json: Prisma.JsonValue): Placed[] => (Array.isArray(json) ? json.flatMap((x) => (x && typeof x === "object" && !Array.isArray(x) && typeof x.work === "string" ? [{ work: x.work, parts: String(x.parts ?? "") }] : [])) : []);
const approvedOf = (json: Prisma.JsonValue): ApprovedJob[] => (Array.isArray(json) ? (json as unknown as ApprovedJob[]) : []);

export interface ApprovedDay { day: string; by: string | null; at: string }
export interface MachinePlanFeed {
  plan: MachinePlan; today: string; papersTo: string | null;
  /** The days approved, those of the plan and the ones before them that no paper has shown yet. */ approved: ApprovedDay[];
  /** The first day of the plan that waits for its approval, with what its work reads as. */ next: { day: string; stamp: string; jobs: number } | null;
  /** Each machine's arrangement: its version (0 = none). */ versions: Record<string, number>;
  /** Machines in use with nothing to do now. */ idle: string[];
  /** Machines that stand still, with work on them or not. */ still: { machine: string; since: string }[];
  /** The newest approved day whose papers are in. */ last: { day: string; planned: number; met: number; /** Short, and their department's papers are not in. */ waits: number } | null;
}

/** What a day's work reads as: what is approved is what was on the page. */
const stampOf = (jobs: ReturnType<typeof dayJobs>) => createHash("sha256").update(JSON.stringify(jobs)).digest("hex").slice(0, 32);

/** How far back a day's missing papers hold what was approved on it: one nobody will bring does not hold it for ever. */
const PAPERS_BACK = 7;

async function planNow(tx: Pick<typeof prisma, "machineQueue" | "machineDayPlan" | "machineDowntime"> = prisma) {
  const base = await baseOf();
  if (!base) throw new UserError("The tracking data is not loaded yet: try again in a minute.");
  const papersTo = base.papersTo ?? "2000-01-01", [queues, all, stops] = await Promise.all([
    tx.machineQueue.findMany(), tx.machineDayPlan.findMany({ where: { day: { gt: day0(addDaysISO(papersTo, -PAPERS_BACK)) } }, orderBy: [{ day: "asc" }, { id: "asc" }] }),
    tx.machineDowntime.findMany({ where: { isOpen: true }, select: { date: true, customName: true, machine: { select: { name: true } } }, orderBy: { date: "asc" } }),
  ]);
  // a day some department's papers are still out on: what they have not shown yet counts as made, as on a day with none in
  const kept = all.filter((k) => toISODate(k.day) > papersTo), began = Map.groupBy(all.filter((k) => toISODate(k.day) <= papersTo), (k) => toISODate(k.day));
  const out = (await Promise.all([...began].map(async ([day, rows]) => { const owed = await owedPapers(day); return owed && notIn(owed).length ? wentOfDay(day, rows) : null; }))).flatMap((d) => d?.jobs.filter((j) => j.waits).map((j) => stillOf(j, j.made)) ?? []);
  // an approved day is shown though it was made a day off since
  const days = [...new Set([...base.days, ...kept.map((k) => toISODate(k.day)).filter((d) => d >= base.today)])].sort();
  const of = new Map(queues.map((q) => [q.machine, q])), stood = new Map<string, string>();
  for (const s of stops) { const k = lc(machineName(s.machine?.name ?? s.customName ?? "")); if (!stood.has(k)) stood.set(k, toISODate(s.date)); }
  const resources: Resource[] = [
    ...base.machines.map((m): Resource => ({ key: m.name, kind: "machine", centre: m.centre, line: null, stage: "", crew: { day: of.get(m.name)?.crewDay ?? null, night: of.get(m.name)?.crewNight ?? null }, stopped: stood.get(lc(machineName(m.name))) ?? null })),
    ...base.stations.map((s): Resource => ({ ...s, kind: "station", centre: s.stage, crew: { day: of.get(s.key)?.crewDay ?? null, night: of.get(s.key)?.crewNight ?? null }, stopped: null })),
  ];
  // and so is what was approved on a machine that left the list, or at a station with nothing else to do
  for (const k of kept) {
    const j = approvedOf(k.jobs)[0];
    if (!j || resources.some((r) => r.key === k.machine)) continue;
    const station = k.machine === stationKey(j.stage, j.line), crew = { day: of.get(k.machine)?.crewDay ?? null, night: of.get(k.machine)?.crewNight ?? null };
    resources.push({ key: k.machine, kind: station ? "station" : "machine", centre: station ? j.stage : "Not in the machine list", line: station ? j.line : null, stage: station ? j.stage : "", crew, stopped: null, gone: !station });
  }
  const speeds = (r: Resource) => (r.kind === "station" ? { pcs: null, units: null } : base.speeds(r.key)), shown = new Set(days);
  const plan = machinePlanOf({
    days, resources, works: base.works, mayOf: base.mayOf, routeOf: base.routeOf, speeds,
    speedOf: (r, w) => (r.kind === "station" ? base.paceOf(w) : base.speeds(r.key, w.line)[w.unit]),
    placed: new Map(queues.map((q) => [q.machine, placedOf(q.jobs)])),
    approved: new Map(kept.filter((k) => shown.has(toISODate(k.day))).map((k) => [approvedKey(k.machine, toISODate(k.day)), approvedOf(k.jobs)])),
    awaited: [...out, ...kept.filter((k) => !shown.has(toISODate(k.day))).flatMap((k) => approvedOf(k.jobs))],
  });
  return { base, queues, kept, plan };
}

/** The plan as it stands now: its days, each machine's queue, what is approved and what waits for it. Null while nothing
 *  is recorded. */
export async function machinePlan(): Promise<MachinePlanFeed | null> {
  if (!(await baseOf())) return null;
  const { base, queues, kept, plan } = await planNow(), approved = new Map<string, ApprovedDay>();
  for (const k of kept) { const day = toISODate(k.day); if (!approved.has(day)) approved.set(day, { day, by: k.approvedBy, at: k.createdAt.toISOString() }); }
  const wait = plan.days.find((d) => !approved.has(d)), jobs = wait ? dayJobs(plan, wait) : [], busy = plan.resources.filter((r) => r.jobs.length);
  const last = base.papersTo ? await prisma.machineDayPlan.findFirst({ where: { day: { lte: day0(base.papersTo) } }, orderBy: { day: "desc" }, select: { day: true } }) : null, went = last ? await machineDay(toISODate(last.day)) : null;
  return {
    plan: { ...plan, resources: busy }, today: base.today, papersTo: base.papersTo, approved: [...approved.values()],
    next: wait ? { day: wait, stamp: stampOf(jobs), jobs: jobs.reduce((n, r) => n + r.jobs.length, 0) } : null,
    versions: Object.fromEntries(queues.map((q) => [q.machine, q.version])),
    // a name that stands for two machines, or one no route names, is not missed
    idle: plan.resources.filter((r) => r.kind === "machine" && !r.jobs.length && !r.stopped && (r.speed.pcs || r.speed.units)).map((r) => r.key),
    still: plan.resources.flatMap((r) => (r.stopped ? [{ machine: r.key, since: r.stopped }] : [])),
    last: went ? { day: went.day, planned: went.jobs.length, met: went.jobs.filter((j) => j.made >= j.amount).length, waits: went.jobs.filter((j) => j.waits).length } : null,
  };
}

/** An approved day beside its papers (R047); null when nobody approved it. */
export async function machineDay(day: string): Promise<DayOutcome | null> {
  return wentOfDay(day, await prisma.machineDayPlan.findMany({ where: { day: day0(day) }, orderBy: { id: "asc" } }));
}
async function wentOfDay(day: string, kept: readonly MachineDayPlan[]): Promise<DayOutcome | null> {
  const run = kept.length ? await engineTracker(day) : null;
  if (!run) return null;
  const planned = kept.map((k) => ({ resource: k.machine, jobs: approvedOf(k.jobs) })), inputs = await trackingInputs(), routing = routingOf(inputs?.settings.routing ?? []);
  const read = run.papersTo !== null && day <= run.papersTo, log = read ? await logView(day, day) : null, made: DayMade[] = [];
  if (read) {
    const bomOf = planBomOf(run, day), stationsOf = new Set(planned.map((p) => p.resource));
    for (const e of log?.entries ?? []) {
      const own = madeOf(e);
      if (!own.length) continue;
      const component = own[0].component, stage = String(routing.recorded(e.line, component, e.stage, day).stage), at = bomOf(e);
      made.push({ resource: own[0].machine, line: at.line, bom: at.bom, component, stage: stageWord(stage), unit: own[0].unit, amount: own.reduce((n, x) => n + x.amount, 0), what: [at.bom, componentName(component)].filter(Boolean).join(" ") });
    }
    // a station writes no machine: the units its orders took through it that day, as the engine counted them
    const boms = new Map(PRODUCT_LINES.flatMap((line) => boardOfRun(run, line, day, true).board.rows.map((r) => [r.mo.toUpperCase(), r.bom] as const)));
    for (const f of await factStageRows(day, day)) {
      const line = screenLineOf(f.line ?? ""), amount = f.madeDay + f.madeNight, resource = line && f.stage ? stationKey(f.stage, line) : "";
      if (!line || amount <= 0 || !stationsOf.has(resource)) continue;
      const bom = boms.get(f.mo.toUpperCase()) ?? f.bom;
      made.push({ resource, line, bom, component: f.component, stage: stageWord(f.stage), unit: "units", amount, what: [bom, componentName(f.component)].filter(Boolean).join(" ") });
    }
  }
  // the papers name a machine without what stands in brackets behind it
  const names = new Map(planned.map((p) => [lc(machineName(p.resource)), p.resource])), { jobs, beside } = outcomeOf(planned.map((p) => ({ ...p, jobs: p.jobs.map((j) => ({ ...j, stage: stageWord(j.stage) })) })), made.flatMap((m) => { const r = names.get(lc(machineName(m.resource))); return r ? [{ ...m, resource: r }] : []; }));
  const owed = read && jobs.some((j) => j.made < j.amount) ? await owedPapers(day) : null, missing = owed ? notIn(owed) : [];
  const waits = (j: (typeof jobs)[number]) => read && j.made < j.amount && missing.some((m) => { const line = screenLineOf(m.line); return (!line || line === j.line) && m.dept === rowDept({ stage: j.stage, machine: j.resource === stationKey(j.stage, j.line) ? "" : j.resource, part: j.component, line: j.line }); });
  return { day, read, approvedBy: kept[0].approvedBy, approvedAt: kept[0].createdAt.toISOString(), jobs: jobs.map((j) => ({ ...j, waits: waits(j) })), beside };
}
/** A box's Pressing stands in its Bending, as the plans count it. */
const stageWord = (stage: string) => String(planStageOf(stage));

// ---------- what a person changes ----------

const STALE = "Somebody changed this machine since the page opened: refresh it.";
const resourceOf = (plan: MachinePlan, key: string) => plan.resources.find((r) => r.key === key);
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
/** One change of the plan at a time: the second waits, then meets what the first left. */
const locked = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('machine-plan'))`; return fn(tx); }, { timeout: 30_000, maxWait: 15_000 });
const jsonOf = (x: readonly unknown[]) => x as unknown as Prisma.InputJsonValue;

/** Puts a machine's jobs in the turn a person gave them; an empty list gives the queue back to the app's own order. */
export async function arrangeQueue(q: QueueInput, by: By): Promise<{ version: number }> {
  await planNow(); // the engine's runs, before the lock
  return locked(async (tx) => {
    const { plan } = await planNow(tx), r = resourceOf(plan, q.machine);
    if (!r) throw new UserError(`${q.machine} is not in the plan: refresh the page.`, "stale");
    const here = new Map(r.jobs.map((j) => [j.work, j.parts])), seen = new Set<string>();
    const jobs = q.jobs.filter((j) => here.has(j.work) && !seen.has(j.work) && !!seen.add(j.work)).map((j) => ({ work: j.work, parts: here.get(j.work)! }));
    if (q.jobs.length && !jobs.length) throw new UserError("None of these jobs is on the machine now: refresh the page.", "stale");
    const was = await tx.machineQueue.findUnique({ where: { machine: q.machine } });
    if ((was?.version ?? 0) !== q.version) throw new UserError(STALE, "conflict");
    // what stands on it by hand and works elsewhere while it stands still keeps its place behind
    if (r.stopped && jobs.length) jobs.push(...placedOf(was?.jobs ?? []).filter((j) => !here.has(j.work)));
    return tx.machineQueue.upsert({ where: { machine: q.machine }, create: { machine: q.machine, jobs: jsonOf(jobs), updatedBy: by.name }, update: { jobs: jsonOf(jobs), version: { increment: 1 }, updatedBy: by.name }, select: { version: true } });
  });
}

/** Gives a job to another machine of its route, first in its queue; it leaves the one it was on. */
export async function moveJob(m: MoveInput, by: By): Promise<void> {
  await planNow(); // the engine's runs, before the lock
  await locked(async (tx) => {
    const { plan } = await planNow(tx), from = resourceOf(plan, m.from), to = resourceOf(plan, m.to), job = from?.jobs.find((j) => j.work === m.job.work);
    if (!from || !to || !job) throw new UserError("That job is not on the machine now: refresh the page.", "stale");
    // what is approved stays where it was approved; what is left of the job may go
    const i = plan.days.findIndex((_, n) => job.fixed[n] && job.days[n] > 0);
    if (i >= 0 && !job.leftParts.length) throw new UserError(`All of it is approved on ${m.from} for ${formatDayShort(plan.days[i])}: take that day back first.`);
    if (m.from === m.to || !job.may.includes(m.to)) throw new UserError(`${m.to} is not on the route of this work.`);
    if (to.stopped) throw new UserError(`${m.to} stands still since ${formatDayShort(to.stopped)}.`);
    const rows = new Map((await tx.machineQueue.findMany({ where: { machine: { in: [m.from, m.to] } } })).map((r) => [r.machine, r])), there = placedOf(rows.get(m.to)?.jobs ?? []), same = there.find((j) => j.work === job.work);
    // the parts of it that stand there already come along with it
    const parts = job.parts === "" || same?.parts === "" ? "" : [...new Set([...(same?.parts.split(",") ?? []), ...job.parts.split(",")])].filter(Boolean).join(",");
    const keep = (machine: string, jobs: Placed[]) => tx.machineQueue.upsert({ where: { machine }, create: { machine, jobs: jsonOf(jobs), updatedBy: by.name }, update: { jobs: jsonOf(jobs), version: { increment: 1 }, updatedBy: by.name } });
    if (rows.has(m.from)) await keep(m.from, placedOf(rows.get(m.from)!.jobs).filter((j) => j.work !== job.work));
    await keep(m.to, [{ work: job.work, parts }, ...there.filter((j) => j.work !== job.work)]);
  });
}

/** How many people a machine or a station takes, by day and by night. */
export async function setCrew(c: CrewInput, by: By): Promise<void> {
  await planNow(); // the engine's runs, before the lock
  await locked(async (tx) => {
    if (!resourceOf((await planNow(tx)).plan, c.machine)) throw new UserError(`${c.machine} is not in the plan: refresh the page.`, "stale");
    await tx.machineQueue.upsert({ where: { machine: c.machine }, create: { machine: c.machine, crewDay: c.day, crewNight: c.night, updatedBy: by.name }, update: { crewDay: c.day, crewNight: c.night, updatedBy: by.name } });
  });
}

/** Approves a day as the page showed it: its jobs are kept as they stand and the plan goes on around them. */
export async function approveDay(a: { day: string; stamp: string }, by: By): Promise<{ machines: number; jobs: number }> {
  await planNow(); // the engine's runs, before the lock
  return locked(async (tx) => {
    const { kept, plan } = await planNow(tx), has = new Set(kept.map((k) => toISODate(k.day))), next = plan.days.find((d) => !has.has(d));
    if (has.has(a.day)) throw new UserError(`${formatDayShort(a.day)} is approved already.`, "conflict");
    if (a.day !== next) throw new UserError(next ? `Approve ${formatDayShort(next)} first: the days go in their order.` : "Every day of the plan is approved.");
    const jobs = dayJobs(plan, a.day);
    if (!jobs.length) throw new UserError("No machine has work on that day.");
    if (stampOf(jobs) !== a.stamp) throw new UserError("The plan moved since the page opened: refresh it and look again.", "stale");
    await tx.machineDayPlan.createMany({ data: jobs.map((r) => ({ day: day0(a.day), machine: r.resource, jobs: jsonOf(r.jobs), approvedBy: by.name })) });
    return { machines: jobs.length, jobs: jobs.reduce((n, r) => n + r.jobs.length, 0) };
  });
}

/** Takes an approval back while no paper of the day is in: the day is planned again. What it held stays in Change history. */
export async function takeBackDay(day: string): Promise<void> {
  const base = await baseOf();
  if (!base || (base.papersTo && day <= base.papersTo)) throw new UserError("The papers of that day are in: its plan stays as it was approved.");
  await withAuditReason("Approval taken back", () => locked(async (tx) => {
    const later = await tx.machineDayPlan.findFirst({ where: { day: { gt: day0(day) } }, orderBy: { day: "desc" }, select: { day: true } });
    if (later) throw new UserError(`Take ${formatDayShort(toISODate(later.day))} back first: it was planned after this one.`);
    // approved-delete: ADR 0153 an approval taken back before its day; the audit trigger keeps its rows
    const { count } = await tx.machineDayPlan.deleteMany({ where: { day: day0(day) } });
    if (!count) throw new UserError("That day is not approved: refresh the page.", "stale");
  }));
}
