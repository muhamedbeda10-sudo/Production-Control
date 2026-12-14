import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { audited } from "@/lib/server/audited";
import { UserError } from "@/lib/server/errors";
import { planner, plannerAccepted, plannerActuals } from "@/lib/server/plannerApi";
import { getRecordingSlot } from "@/lib/server/recordingSlot";
import { engineTracker, reportFor } from "@/lib/server/tracking";
import { isItem } from "@/lib/domain/constants";
import { parseISODate, toISODate, serialOf } from "@/lib/domain/dates";
import {
  carryFromReplaced, carryPieces, completeUnits, creditedUnits, leftoverParts, orderKey, planLines, planMachineCode, unitKey,
  type LeftoverPart, type PlannerPlan, type ProgressLine,
} from "@/lib/domain/cutPlan";
import type { PlanOrderUnits } from "@/lib/domain/weekPlanCompare";
import type { MasterTrackerRow } from "@/lib/tracking/trackerRows";
import { cutLogRows, lineCuts, partNamesOf, type CutLine, type CutLogRow, type LineCutsCtx } from "@/lib/tracking/cutPlanFeed";
import type { TrackInputs } from "@/lib/tracking/engine";

// The machine plan (lib/domain/cutPlan.ts): the planner's accepted plans
// brought in line by line onto the plant's machines (Machine.planCode), each
// line ticked by the cutting papers (Record papers → the engine's Log; owner
// 10-12: nothing is typed on the plan and nothing is written from it), and
// each plan's complete units read by Planning live for its backlog
// (planUnitsDone). One record of what was cut — the papers — read by the
// Plan Tracker, Planning and this plan alike.

// ---------------------------------------------------------------- planner side

export interface PlannerPlanRow {
  path: string;
  name: string;
  mtime: number;
  verdict: string | null;
  /** Accepted in Planning: its units are the open demand being cut. */
  accepted: boolean;
  /** Already brought in here: the machine plan's id. */
  imported: { id: number; active: boolean; records: number } | null;
}

/** The planner's app-built plans, newest first, each marked accepted or not
 *  and whether it is in the machine plan already. */
export async function plannerPlans(limit = 12): Promise<PlannerPlanRow[]> {
  const list = await planner<{ name: string; path: string; mtime: number; app_run?: boolean; check?: { verdict?: string | null } }[]>("/api/plans");
  const mine = list.filter((p) => p.app_run).slice(0, limit);
  const accepted = await Promise.all(
    mine.map((p) => plannerAccepted(p.path).then((a) => a ?? false)),
  );
  const have = await prisma.cutPlan.findMany({
    where: { plannerPath: { in: mine.map((p) => p.path) } },
    select: { id: true, plannerPath: true, active: true, lines: { select: { _count: { select: { partRecords: true } } } } },
  });
  const by = new Map(have.map((h) => [h.plannerPath, { id: h.id, active: h.active, records: h.lines.reduce((s, l) => s + l._count.partRecords, 0) }]));
  return mine.map((p, i) => ({ path: p.path, name: p.name, mtime: p.mtime, verdict: p.check?.verdict ?? null, accepted: accepted[i], imported: by.get(p.path) ?? null }));
}

export interface PlanImportResult {
  id: number;
  lines: number;
  skipped: number;
  missing: string[];
  inactive: string[];
  /** The older plans this one replaced (they cover days it covers, or end before it). */
  replaced: string[];
  /** Pieces those plans cut that no complete unit used, counted on this plan's lines… */
  carriedPcs: number;
  /** …and those no line of this plan takes (ahead). */
  aheadPcs: number;
}

/** Bring an accepted plan in (or bring it in again while nothing is recorded
 *  on it): its lines on their machines by plan code. It replaces every older
 *  open plan that starts by its last day (spec #124, decision 4): those close,
 *  read-only, and the pieces they cut beyond the units Planning counted for
 *  them are carried onto this plan's lines of the same part (decision 13). A
 *  plan older than an open plan on the machines for its days is refused, and
 *  so is a re-plan while the plan it re-planned still keeps today (ADR 0072). */
/** A plan brought in, in the words the Machine plan and the API's card show. */
export function planImportText(r: PlanImportResult): string {
  const parts = [`${r.lines} line(s) on the machines`];
  if (r.skipped) parts.push(`${r.skipped} row(s) without a day, machine or pieces left out`);
  if (r.missing.length) parts.push(`no machine set up for ${r.missing.join(", ")} — give a machine that plan code on Plant setup`);
  if (r.inactive.length) parts.push(`the machine with plan code ${r.inactive.join(", ")} is deactivated — activate it on Plant setup`);
  if (r.replaced.length) parts.push(`replaces ${r.replaced.join(", ")} (closed, read-only)`);
  if (r.carriedPcs) parts.push(`${r.carriedPcs} piece(s) already cut there count on its lines`);
  if (r.aheadPcs) parts.push(`${r.aheadPcs} piece(s) cut there are not in this plan (ahead)`);
  return parts.join(" · ");
}

export async function importPlannerPlan(path: string, by: string | null): Promise<PlanImportResult> {
  const acc = await plannerActuals(path);
  if (!acc?.accepted) throw new UserError("Only a plan accepted in Planning comes onto the machines — accept it there first.");
  // ADR 0072: a re-plan takes over the day after the one the plan it re-planned keeps. Until that day is over that plan
  // is the one on the machines: brought in earlier, this one's window would take that day's papers from it
  if (acc.replan && toISODate((await getRecordingSlot()).date) <= acc.replan.kept_until) {
    throw new UserError(`This plan is a re-plan: plan ${acc.replan.of} keeps its days up to ${acc.replan.kept_until} and stays on the machines until then. Bring this one in from the day after.`);
  }
  const plan = await planner<PlannerPlan>(`/api/plan?path=${encodeURIComponent(path)}`, { timeoutMs: 120_000 });
  const { lines, skipped } = planLines(plan, new Date());
  if (lines.length === 0) throw new UserError("The plan has no lines to cut (no day, machine or pieces on any row).");
  const machines = await prisma.machine.findMany({ where: { planCode: { not: null } }, select: { id: true, planCode: true, active: true } });
  const byCode = new Map(machines.map((m) => [planMachineCode(m.planCode!), m]));
  const unmatched = [...new Set(lines.map((l) => l.planMachine).filter((c) => !byCode.get(c)?.active))].sort();
  // no machine has the code, or a deactivated one holds it (to be activated, not another given the code)
  const missing = unmatched.filter((c) => !byCode.has(c));
  const inactive = unmatched.filter((c) => byCode.has(c));
  const days = lines.map((l) => l.day).sort();
  const firstDay = parseISODate(days[0])!;
  const lastDay = parseISODate(days[days.length - 1])!;

  // the open plans on its days: a newer one refuses it; the older ones' units Planning counted, read now (outside the write)
  const open = await prisma.cutPlan.findMany({
    where: { plannerPath: { not: path }, firstDay: { lte: lastDay }, OR: [{ active: true }, { replacedBy: { plannerPath: path } }] },
    select: { id: true, name: true, plannerPath: true, firstDay: true, active: true },
  });
  const newer = open.filter((p) => p.active && p.firstDay > firstDay);
  if (newer.length) {
    throw new UserError(`${newer.map((p) => p.name).join(", ")} is on the machines for these days and is newer — this plan is older; bring in a newer one instead.`);
  }
  const [counted, feed] = await Promise.all([Promise.all(open.map((p) => plannerActuals(p.plannerPath))), open.length ? paperFeed() : null]);
  const credited = new Map(open.map((p, i) => [p.id, counted[i]?.accepted ? creditedUnits(counted[i]!.rows ?? []) : undefined]));
  // the older plans' windows end the day before this one's starts
  const replacedBy = { firstDay, importedAt: new Date() };

  return prisma.$transaction(async (tx) => {
    const before = await tx.cutPlan.findUnique({ where: { plannerPath: path }, select: { id: true } });
    let replacedLines = 0;
    if (before) {
      const recorded = await tx.partRecord.count({ where: { cutPlanLine: { cutPlanId: before.id } } });
      if (recorded > 0) throw new UserError(`${recorded} cut(s) are already recorded on this plan — it is not brought in again.`);
      replacedLines = (await tx.cutPlanLine.deleteMany({ where: { cutPlanId: before.id } })).count;
    }
    // the plans it replaces, locked: two bringing-ins at once wait for each other
    let older: { id: number; name: string; firstDay: Date; importedAt: Date }[] = [];
    let leftover = new Map<string, number>();
    if (open.length) {
      older = await tx.$queryRaw`SELECT id, name, "firstDay", "importedAt" FROM "CutPlan" WHERE id IN (${Prisma.join(open.map((p) => p.id))}) ORDER BY id FOR UPDATE`;
      const olderLines = await tx.cutPlanLine.findMany({
        where: { cutPlanId: { in: older.map((o) => o.id) } },
        select: { id: true, cutPlanId: true, day: true, planMachine: true, model: true, mo: true, item: true, part: true, units: true, qtyPcs: true, carriedPcs: true },
      });
      // what the papers cut on each in its window
      leftover = carryFromReplaced(older.map((o) => ({
        lines: withPapers(feed, { ...o, replacedBy }, olderLines.filter((l) => l.cutPlanId === o.id)),
        credited: credited.get(o.id),
      })));
    }
    // the pieces Planning took off the plan itself (cut already, ADR 0071) are on their lines from the start
    const { carried, ahead } = carryPieces(lines, leftover);

    // brought in again: open again
    const data = {
      name: plan.name, title: plan.title ?? null, verdict: plan.check?.verdict ?? null, firstDay, lastDay, active: true, importedBy: by, importedAt: new Date(),
      plannerPlanId: acc.plan_id ?? null, replacedById: null, replacedAt: null,
    };
    const cp = before
      ? await tx.cutPlan.update({ where: { id: before.id }, data })
      : await tx.cutPlan.create({ data: { plannerPath: path, ...data } });
    if (older.length) {
      await tx.cutPlan.updateMany({ where: { id: { in: older.map((o) => o.id) } }, data: { active: false, replacedById: cp.id, replacedAt: new Date() } });
    }
    await tx.cutPlanLine.createMany({
      data: lines.map((l, i) => ({
        cutPlanId: cp.id, day: parseISODate(l.day)!, dayLabel: l.dayLabel, kind: l.kind, planMachine: l.planMachine,
        machineId: byCode.get(l.planMachine)?.active ? byCode.get(l.planMachine)!.id : null,
        model: l.model, mo: l.mo, item: l.item, part: l.part, partSize: l.partSize, material: l.material, thkMm: l.thkMm,
        sheetSize: l.sheetSize, units: l.units, qtyPcs: l.qtyPcs, sheets: l.sheets, note: l.note, carriedPcs: carried[i],
      })),
    });
    // the lines replaced as one (Material and Machine plan hold transformers only)
    await audited(tx, {
      entity: "CutPlanLine", id: cp.id, action: before ? "update" : "insert", subject: plan.name, line: "TR",
      before: before ? { lines: replacedLines } : null, after: { lines: lines.length }, changed: ["lines"],
      reason: before ? "Brought in again from Planning" : "Brought in from Planning",
    });
    return {
      id: cp.id, lines: lines.length, skipped, missing, inactive,
      replaced: older.map((o) => o.name), carriedPcs: carried.reduce((s, n) => s + n, 0), aheadPcs: ahead,
    };
  }, { timeout: 60_000 });
}

/** Take a plan off the machines while nothing is cut on it (no paper ticked
 *  a line, no record from before the papers): the plans it replaced open
 *  again (their carried pieces were never cut here). Gives the names of
 *  those plans. */
export async function removeMachinePlan(id: number): Promise<string[]> {
  const cp = await prisma.cutPlan.findUnique({
    where: { id },
    select: { firstDay: true, importedAt: true, replacedBy: { select: { firstDay: true, importedAt: true } }, lines: { select: { id: true, day: true, planMachine: true, model: true, mo: true, item: true, part: true, units: true, qtyPcs: true, carriedPcs: true } } },
  });
  if (!cp) return [];
  const papers = withPapers(await paperFeed(), cp, cp.lines).reduce((n, l) => n + l.cutPcs, 0);
  if (papers > 0) throw new UserError(`The cutting papers cut ${papers} piece(s) on its lines — it stays; the next plan brought in replaces it.`);
  return prisma.$transaction(async (tx) => {
    const cuts = await tx.partRecord.count({ where: { cutPlanLine: { cutPlanId: id } } });
    if (cuts > 0) throw new UserError(`${cuts} cut(s) are recorded on it — it stays; the next plan brought in replaces it.`);
    const back = await tx.cutPlan.findMany({ where: { replacedById: id }, select: { name: true } });
    await tx.cutPlan.updateMany({ where: { replacedById: id }, data: { active: true, replacedById: null, replacedAt: null } });
    await tx.cutPlan.deleteMany({ where: { id } });
    return back.map((p) => p.name);
  });
}

/** Put the lines of a plan whose machine was set up after it came in on
 *  that machine (by plan code). */
export async function rematchMachines(cutPlanId: number): Promise<number> {
  const machines = await prisma.machine.findMany({ where: { planCode: { not: null }, active: true }, select: { id: true, planCode: true } });
  return prisma.$transaction(async (tx) => {
    let n = 0;
    for (const m of machines) {
      const r = await tx.cutPlanLine.updateMany({ where: { cutPlanId, machineId: null, planMachine: planMachineCode(m.planCode!) }, data: { machineId: m.id } });
      n += r.count;
    }
    if (n > 0) {
      const plan = await tx.cutPlan.findUnique({ where: { id: cutPlanId }, select: { name: true } });
      await audited(tx, { entity: "CutPlanLine", id: cutPlanId, action: "update", subject: plan?.name, line: "TR", changed: ["onMachines"], after: { onMachines: n }, reason: "Put on the machines set up since" });
    }
    return n;
  });
}

// ---------------------------------------------------------------- the papers' cuts

/** The day from which the cutting papers count toward a plan: its first day,
 *  or the day it came in when cutting started before that. */
export function planWindowStart(p: { firstDay: Date; importedAt: Date }): Date {
  const imported = parseISODate(toISODate(p.importedAt))!;
  return imported < p.firstDay ? imported : p.firstDay;
}

/** A plan as its window reads it: from its window start; a plan a newer one replaced, until the day before that one's. */
type PlanWindow = { firstDay: Date; importedAt: Date; replacedBy: { firstDay: Date; importedAt: Date } | null };
const daySerial = (d: Date): number => serialOf(toISODate(d)) ?? 0;
const windowOf = (p: PlanWindow) => ({ from: daySerial(planWindowStart(p)), to: p.replacedBy ? daySerial(planWindowStart(p.replacedBy)) - 1 : null });

/** What the engine gives the ticks: its valid transformer Cutting rows, its parts map, each MO's BOM on the Plan
 *  Tracker and the plan code of a machine a paper names, with the inputs they were read from (the laser times read
 *  their attendance, lib/server/laserTimes.ts). Null when the app has no inputs yet. */
export interface PaperFeed {
  rows: CutLogRow[];
  ctx: Omit<LineCutsCtx, "from" | "to">;
  /** The Plan Tracker's Fab of an MO's item to date; null when it is not a TR order there. */
  trackerCut: (mo: string, item: string) => number | null;
  inp: TrackInputs;
}
export async function paperFeed(): Promise<PaperFeed | null> {
  const [rep, t, machines] = await Promise.all([
    reportFor(),
    engineTracker(),
    prisma.machine.findMany({ where: { planCode: { not: null } }, select: { code: true, name: true, planCode: true } }),
  ]);
  if (!rep || !t) return null;
  const orders = new Map(t.tr.map((r) => [r.mo.toLowerCase(), r]));
  // a paper names the machine "Bodor 1 (B4-09)": its code (Plant setup) gives the plan code, else its name read as the planner's
  const planCodeOf = (m: string): string | null => {
    const s = m.trim().toLowerCase();
    if (!s) return null;
    const hit = machines.find((x) => s.includes(`(${x.code.toLowerCase()})`) || s === x.code.toLowerCase() || s === x.name.toLowerCase());
    return hit ? planMachineCode(hit.planCode!) : planMachineCode(m.replace(/\(.*?\)/g, ""));
  };
  return {
    rows: cutLogRows(rep.inp, rep.out),
    ctx: { planCodeOf, partNames: partNamesOf(rep.inp.pmap ?? []), bomOfMo: (mo) => orders.get(mo)?.bom ?? null },
    trackerCut: trackerCutOf(t.tr),
    inp: rep.inp,
  };
}

/** Each line's pieces cut on a plan from the cutting papers (lib/tracking/cutPlanFeed.ts), by line id, and the pieces
 *  of the plan's components no line took. Nothing cut when the app has no inputs. */
function papersOn(feed: PaperFeed | null, plan: PlanWindow, lines: readonly CutLine[]): { cut: Map<number, number>; unmatched: number } {
  if (!feed) return { cut: new Map(), unmatched: 0 };
  return lineCuts(lines, feed.rows, { ...feed.ctx, ...windowOf(plan) });
}

type StoredLine = { id: number; day: Date; planMachine: string; model: string; mo: string; item: string; part: string; units: number; qtyPcs: number; carriedPcs: number };
const cutLineOf = (l: StoredLine): CutLine => ({
  id: l.id, day: toISODate(l.day), planMachine: l.planMachine, model: l.model, mo: l.mo, item: l.item, part: l.part, units: l.units, qtyPcs: l.qtyPcs, carriedPcs: l.carriedPcs,
});
/** A plan's stored lines with their pieces cut from the papers (ProgressLine for completeUnits). */
const withPapers = <L extends StoredLine>(feed: PaperFeed | null, plan: PlanWindow, lines: readonly L[]): (L & { cutPcs: number })[] => {
  const { cut } = papersOn(feed, plan, lines.map(cutLineOf));
  return lines.map((l) => ({ ...l, cutPcs: cut.get(l.id) ?? 0 }));
};

// ---------------------------------------------------------------- reading

export interface MachinePlanLine {
  id: number;
  day: string;
  dayLabel: string;
  kind: string;
  planMachine: string;
  machineId: number | null;
  model: string;
  mo: string;
  item: string;
  part: string;
  partSize: string;
  material: string;
  thkMm: number | null;
  sheetSize: string;
  units: number;
  qtyPcs: number;
  sheets: number | null;
  note: string | null;
  /** Pieces cut, from the cutting papers in the plan's window. */
  cutPcs: number;
  /** Pieces carried from a plan this one replaced (they count as cut). */
  carriedPcs: number;
}

export interface MachinePlanOrder {
  key: string;
  model: string;
  mo: string;
  item: string;
  planned: number;
  complete: number;
  /** The Plan Tracker's Fab of the order's item to date (every day, not only this plan's); null when not a TR order there. */
  tracker: number | null;
}

export interface MachinePlanData {
  plans: {
    id: number; name: string; title: string | null; firstDay: string; lastDay: string; active: boolean; importedAt: string; importedBy: string | null;
    actualsSentAt: string | null; actualsSentBy: string | null;
    /** The newer plan that took over its days, and when. */
    replacedBy: string | null; replacedAt: string | null;
  }[];
  plan: MachinePlanData["plans"][number] | null;
  machines: { id: number; code: string; name: string; planCode: string | null }[];
  lines: MachinePlanLine[];
  orders: MachinePlanOrder[];
  days: { day: string; label: string }[];
  today: string;
  /** The papers: read = the app has inputs; unmatched = pieces of the plan's components cut in its window that no line
   *  took (another MO, more than a line asks, a part the parts map does not name). */
  papers: { read: boolean; unmatched: number };
}

/** The plan Machine plan opens on: the asked one; else the active one whose days hold today; else the newest active. */
function pickPlan<P extends { id: number; active: boolean; firstDay: string; lastDay: string }>(plans: readonly P[], planId: number | null | undefined, today: string): P | null {
  return (planId ? plans.find((p) => p.id === planId) : null) ??
    plans.find((p) => p.active && p.firstDay <= today && today <= p.lastDay) ??
    plans.find((p) => p.active) ??
    plans[0] ??
    null;
}

/** What a Machine plan asks of each order's component (completeUnits' planned, no papers read) and the last day it
 *  cuts it: the week plans' comparison (#527). The plan is picked as Machine plan picks it; null when there is none. */
export async function machinePlanUnits(planId?: number | null): Promise<{ plan: { id: number; name: string; firstDay: string; lastDay: string; active: boolean }; orders: PlanOrderUnits[] } | null> {
  const today = toISODate((await getRecordingSlot()).date);
  const plans = (await prisma.cutPlan.findMany({ orderBy: [{ active: "desc" }, { firstDay: "desc" }], take: 30, select: { id: true, name: true, firstDay: true, lastDay: true, active: true } }))
    .map((p) => ({ ...p, firstDay: toISODate(p.firstDay), lastDay: toISODate(p.lastDay) }));
  const plan = pickPlan(plans, planId, today);
  if (!plan) return null;
  const lines = await prisma.cutPlanLine.findMany({ where: { cutPlanId: plan.id }, select: { day: true, model: true, mo: true, item: true, part: true, units: true, qtyPcs: true } });
  const lastCut = new Map<string, string>();
  for (const l of lines) { const k = unitKey(l), d = toISODate(l.day); if ((lastCut.get(k) ?? "") < d) lastCut.set(k, d); }
  const orders = [...completeUnits(lines.map((l) => ({ ...l, cutPcs: 0 })))].map(([k, o]) => ({ model: o.model, mo: o.mo, item: o.item, planned: o.planned, lastDay: lastCut.get(k) ?? "" }));
  return { plan, orders };
}

/** An MO's item cut to date on the Plan Tracker (its Fab), from the tracker's TR rows; null when not a TR order there. */
export function trackerCutOf(tr: readonly MasterTrackerRow[]): (mo: string, item: string) => number | null {
  const orders = new Map(tr.map((r) => [r.mo.toLowerCase(), r]));
  return (mo, item) => {
    const it = item.toUpperCase();
    const o = orders.get(mo.toLowerCase());
    return o && isItem(it) ? o.items[it].cut : null;
  };
}

export async function getMachinePlan(planId?: number | null): Promise<MachinePlanData> {
  const today = toISODate((await getRecordingSlot()).date);
  const all = await prisma.cutPlan.findMany({
    orderBy: [{ active: "desc" }, { firstDay: "desc" }], take: 30,
    include: { replacedBy: { select: { name: true, firstDay: true, importedAt: true } } },
  });
  const plans = all.map((p) => ({
    id: p.id, name: p.name, title: p.title, firstDay: toISODate(p.firstDay), lastDay: toISODate(p.lastDay), active: p.active,
    importedAt: p.importedAt.toISOString(), importedBy: p.importedBy, actualsSentAt: p.actualsSentAt?.toISOString() ?? null, actualsSentBy: p.actualsSentBy,
    replacedBy: p.replacedBy?.name ?? null, replacedAt: p.replacedAt?.toISOString() ?? null,
  }));
  const pick = pickPlan(plans, planId, today);
  const machines = await prisma.machine.findMany({
    where: { OR: [{ planCode: { not: null } }, { dept: "Cut" }] },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: { id: true, code: true, name: true, planCode: true },
  });
  if (!pick) return { plans, plan: null, machines, lines: [], orders: [], days: [], today, papers: { read: false, unmatched: 0 } };

  const [rows, feed] = await Promise.all([
    prisma.cutPlanLine.findMany({ where: { cutPlanId: pick.id }, orderBy: [{ day: "asc" }, { planMachine: "asc" }, { mo: "asc" }, { item: "asc" }, { part: "asc" }, { id: "asc" }] }),
    paperFeed(),
  ]);
  const ticks = papersOn(feed, all.find((p) => p.id === pick.id)!, rows.map(cutLineOf));
  const lines: MachinePlanLine[] = rows.map((l) => ({
    id: l.id, day: toISODate(l.day), dayLabel: l.dayLabel, kind: l.kind, planMachine: l.planMachine, machineId: l.machineId, model: l.model, mo: l.mo,
    item: l.item, part: l.part, partSize: l.partSize, material: l.material, thkMm: l.thkMm, sheetSize: l.sheetSize, units: l.units, qtyPcs: l.qtyPcs,
    sheets: l.sheets, note: l.note, cutPcs: ticks.cut.get(l.id) ?? 0, carriedPcs: l.carriedPcs,
  }));
  const days: { day: string; label: string }[] = [];
  for (const l of lines) if (!days.some((d) => d.day === l.day)) days.push({ day: l.day, label: l.dayLabel });

  const orders = [...completeUnits(lines)].map(([key, o]) => ({ key, ...o, tracker: o.mo && feed ? feed.trackerCut(o.mo, o.item) : null }));
  orders.sort((a, b) => a.model.localeCompare(b.model) || a.mo.localeCompare(b.mo) || a.item.localeCompare(b.item));
  return { plans, plan: pick, machines, lines, orders, days, today, papers: { read: !!feed, unmatched: ticks.unmatched } };
}

// ---------------------------------------------------------------- back to Planning

export interface PlanUnits {
  onMachines: boolean;
  /** Each order's item: `order` (its MO, or BOM:<model>) and `assy` as the planner keys its rows. */
  units: { order: string; model: string; mo: string; assy: string; planned: number; complete: number }[];
}

/** What each plan's own lines make complete, per order's item, by the
 *  planner's plan ids (one call for every plan it asks about): the planner takes
 *  it as the plan's actual cuts whenever it builds (its backlog = planned less
 *  this) — no Send (spec #124, decision 18). Only the papers in this plan's
 *  window count, on its own lines (audit H4), and an order not on the Plan
 *  Tracker counts as well (audit H3).
 *  `orders` (ADR 0032, Beda 10-12: everything cut for the MO counts, inside or
 *  outside a plan's window): each order's item's complete units across all
 *  these plans' lines, the papers from the earliest plan's window start with no
 *  end, each paper once; pieces carried onto a plan from one of these plans are
 *  not counted again (that plan's own papers count). The planner shares them
 *  out, oldest plan first.
 *  `pieces` (ADR 0071, #463): of those same lines and papers, each part's
 *  pieces cut beyond its item's complete units (sheet and profile lines): the
 *  planner takes them off the next plan of that order's item, so a unit short
 *  of one part is planned again for that part only. */
export async function planUnitsDone(plannerPlanIds: readonly string[]): Promise<{ plans: Record<string, PlanUnits>; orders: OrderUnits[]; pieces: LeftoverPart[] }> {
  const plans = await prisma.cutPlan.findMany({
    where: { plannerPlanId: { in: [...plannerPlanIds] } },
    select: {
      id: true, plannerPlanId: true, firstDay: true, importedAt: true, replacedById: true, replacedBy: { select: { firstDay: true, importedAt: true } },
      lines: { select: { id: true, day: true, kind: true, planMachine: true, model: true, mo: true, item: true, part: true, units: true, qtyPcs: true, carriedPcs: true } },
    },
  });
  const out: Record<string, PlanUnits> = Object.fromEntries(plannerPlanIds.map((id) => [id, { onMachines: false, units: [] }]));
  const feed = plans.length ? await paperFeed() : null;
  const unitsOf = (lines: readonly ProgressLine[]) =>
    [...completeUnits(lines).values()].map((u) => ({ order: orderKey(u), model: u.model, mo: u.mo, assy: u.item.toUpperCase(), planned: u.planned, complete: u.complete }));
  if (!plans.length) return { plans: out, orders: [], pieces: [] };
  // pieces carried onto a plan from a plan also counted with it are that plan's papers: not counted again
  type Plan = (typeof plans)[number];
  const linesOf = (group: readonly Plan[], p: Plan) => {
    const counted = group.some((g) => g.replacedById === p.id);
    return p.lines.map((l) => ({ ...l, carriedPcs: counted ? 0 : l.carriedPcs }));
  };
  // a planner plan brought onto the machines more than once (its preview, then its nestings day by day, ADR 0046):
  // every import in its own window
  for (const id of plannerPlanIds) {
    const own = plans.filter((p) => p.plannerPlanId === id);
    if (own.length) out[id] = { onMachines: true, units: unitsOf(own.flatMap((p) => withPapers(feed, p, linesOf(own, p)))) };
  }
  // each line from its own plan's start (a later plan's workbook already took off what was cut before it); a paper for
  // an MO on none of these plans stays out
  const all = plans.flatMap((p) => {
    const from = daySerial(planWindowStart(p));
    return linesOf(plans, p).map((l) => ({ ...l, from }));
  });
  const from = Math.min(...all.map((l) => l.from));
  const { cut } = feed
    ? lineCuts(all.map((l) => ({ ...cutLineOf(l), from: l.from })), feed.rows, { ...feed.ctx, from, to: null, ownMoOnly: true })
    : { cut: new Map<number, number>() };
  const done = all.map((l) => ({ ...l, cutPcs: cut.get(l.id) ?? 0 }));
  const orders = unitsOf(done).map(({ order, assy, complete }) => ({ order, assy, complete }));
  // the pieces beyond the same complete units as `orders` (ADR 0071)
  return { plans: out, orders, pieces: leftoverParts(done) };
}

/** An order's item's complete units across the plans the planner asked about (planUnitsDone). */
export interface OrderUnits { order: string; assy: string; complete: number }
