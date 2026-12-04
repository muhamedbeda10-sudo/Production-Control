import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError, userMessage } from "@/lib/server/errors";
import { planner, plannerAccepted } from "@/lib/server/plannerApi";
import { checkOutputChain, lockOrders } from "@/lib/server/outputGuard";
import { takeBackRecorded } from "@/lib/server/takeBack";
import { getRecordingSlot } from "@/lib/server/recordingSlot";
import { getPlanWindows, getSettings } from "@/lib/server/data";
import { findPlanForDate } from "@/lib/domain/findPlan";
import { isItem, stageItemError } from "@/lib/domain/constants";
import { isOnHold } from "@/lib/domain/hold";
import { parseISODate, toISODate } from "@/lib/domain/dates";
import {
  carryPieces, completeUnits, creditedUnits, dailyLogDelta, donePcs, leftoverPieces, planLines, planMachineCode, type PlannerPlan,
} from "@/lib/domain/cutPlan";

// The machine plan (lib/domain/cutPlan.ts): the planner's accepted plans
// brought in line by line onto the plant's machines (Machine.planCode), the
// pieces each machine cuts recorded against its lines, the complete units
// they make written once to the Daily log (Fabrication), and the actual cuts
// sent back to Planning for the backlog. One record of what was cut — the
// Daily log — read by the Plan Tracker, the Floor, Planning and the
// productivity alike.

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

export interface ImportResult {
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
 *  plan older than an open plan on the machines for its days is refused. */
export async function importPlannerPlan(path: string, by: string | null): Promise<ImportResult> {
  const acc = await planner<{ accepted?: boolean }>(`/api/plan/actuals?path=${encodeURIComponent(path)}`);
  if (!acc?.accepted) throw new UserError("Only a plan accepted in Planning comes onto the machines — accept it there first.");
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
  const credited = new Map<number, Map<string, number> | null>();
  for (const p of open) {
    const a = await planner<{ accepted?: boolean; rows?: { model: string; mo: string; assy: string; cut_units: number }[] }>(
      `/api/plan/actuals?path=${encodeURIComponent(p.plannerPath)}`,
    ).catch(() => null);
    credited.set(p.id, a?.accepted && a.rows ? creditedUnits(a.rows) : null);
  }

  return prisma.$transaction(async (tx) => {
    const before = await tx.cutPlan.findUnique({ where: { plannerPath: path }, select: { id: true } });
    if (before) {
      const recorded = await tx.partRecord.count({ where: { cutPlanLine: { cutPlanId: before.id } } });
      if (recorded > 0) throw new UserError(`${recorded} cut(s) are already recorded on this plan — it is not brought in again.`);
      await tx.cutPlanLine.deleteMany({ where: { cutPlanId: before.id } });
    }
    // the plans it replaces, locked: a cut recorded on one meanwhile waits for this and then finds it closed (recordPlanCut)
    const ids = open.map((p) => p.id);
    const older = ids.length
      ? await tx.$queryRaw<{ id: number; name: string; carriedLogged: Record<string, number> | null }[]>`SELECT id, name, "carriedLogged" FROM "CutPlan" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`
      : [];
    const olderIds = older.map((o) => o.id);
    const olderLines = olderIds.length
      ? await tx.cutPlanLine.findMany({
          where: { cutPlanId: { in: olderIds } },
          select: { cutPlanId: true, model: true, mo: true, item: true, part: true, units: true, qtyPcs: true, cutPcs: true, carriedPcs: true },
        })
      : [];
    const logged = olderIds.length
      ? await tx.handoverEntry.findMany({
          where: { dept: "Cut", source: "cutplan", mo: { in: [...new Set(olderLines.map((l) => l.mo).filter(Boolean))] } },
          select: { mo: true, item: true, qty: true, note: true },
        })
      : [];
    const leftover = new Map<string, number>();
    const carriedLogged: Record<string, number> = {};
    for (const { id, carriedLogged: prior } of older) {
      const mine = olderLines.filter((l) => l.cutPlanId === id);
      const counted = credited.get(id) ?? null;
      for (const [k, n] of leftoverPieces(mine, counted ?? undefined)) leftover.set(k, (leftover.get(k) ?? 0) + n);
      if (!counted) continue;
      // the units it put on the Daily log beyond Planning's count: their pieces come here, and so does their Daily log
      for (const [k, u] of completeUnits(mine)) {
        if (!u.mo) continue;
        // its own rows, and what it counted as written for the plans it replaced in turn
        const wrote = logged.filter((r) => r.mo === u.mo && r.item === u.item.toUpperCase() && planOfRow(r.note) === id).reduce((n, r) => n + r.qty, 0)
          + (Number(prior?.[`${u.mo}|${u.item}`]) || 0);
        const extra = Math.max(0, Math.min(wrote, u.complete) - (counted.get(k) ?? 0));
        if (extra > 0) carriedLogged[`${u.mo}|${u.item}`] = (carriedLogged[`${u.mo}|${u.item}`] ?? 0) + extra;
      }
    }
    const { carried, ahead } = carryPieces(lines, leftover);

    // brought in again: open again, its earlier send forgotten
    const data = {
      name: plan.name, title: plan.title ?? null, verdict: plan.check?.verdict ?? null, firstDay, lastDay, active: true, importedBy: by, importedAt: new Date(),
      actualsSentAt: null, actualsSentBy: null, replacedById: null, replacedAt: null, carriedLogged,
    };
    const cp = before
      ? await tx.cutPlan.update({ where: { id: before.id }, data })
      : await tx.cutPlan.create({ data: { plannerPath: path, ...data } });
    if (olderIds.length) {
      await tx.cutPlan.updateMany({ where: { id: { in: olderIds } }, data: { active: false, replacedById: cp.id, replacedAt: new Date() } });
    }
    await tx.cutPlanLine.createMany({
      data: lines.map((l, i) => ({
        cutPlanId: cp.id, day: parseISODate(l.day)!, dayLabel: l.dayLabel, kind: l.kind, planMachine: l.planMachine,
        machineId: byCode.get(l.planMachine)?.active ? byCode.get(l.planMachine)!.id : null,
        model: l.model, mo: l.mo, item: l.item, part: l.part, partSize: l.partSize, material: l.material, thkMm: l.thkMm,
        sheetSize: l.sheetSize, units: l.units, qtyPcs: l.qtyPcs, sheets: l.sheets, note: l.note, carriedPcs: carried[i],
      })),
    });
    return {
      id: cp.id, lines: lines.length, skipped, missing, inactive,
      replaced: older.map((o) => o.name), carriedPcs: carried.reduce((s, n) => s + n, 0), aheadPcs: ahead,
    };
  }, { timeout: 60_000 });
}

/** Take a plan off the machines while nothing is recorded on it: the plans
 *  it replaced open again (their carried pieces were never cut here). Gives
 *  the names of those plans. */
export async function removeMachinePlan(id: number): Promise<string[]> {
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
  let n = 0;
  for (const m of machines) {
    const r = await prisma.cutPlanLine.updateMany({ where: { cutPlanId, machineId: null, planMachine: planMachineCode(m.planCode!) }, data: { machineId: m.id } });
    n += r.count;
  }
  return n;
}

// ---------------------------------------------------------------- reading

/** The day from which the Daily log's Fabrication rows count toward a plan:
 *  its first day, or the day it came in when cutting started before that. */
export function planWindowStart(p: { firstDay: Date; importedAt: Date }): Date {
  const imported = parseISODate(toISODate(p.importedAt))!;
  return imported < p.firstDay ? imported : p.firstDay;
}

/** The earliest window of these plans (see planWindowStart). */
const earliestWindow = (plans: { firstDay: Date; importedAt: Date }[]): Date => plans.map(planWindowStart).reduce((a, b) => (b < a ? b : a));

/** An item the Daily log's Fabrication counts (CF, TC, TN, CB…). */
const cutLogsItem = (item: string): boolean => isItem(item.toUpperCase()) && !stageItemError("Cut", item.toUpperCase());

type Db = Prisma.TransactionClient | typeof prisma;

/** The Daily log's Fabrication total for each MO × item since a day. */
async function recordedSince(mos: string[], since: Date): Promise<Map<string, number>> {
  if (mos.length === 0) return new Map();
  const rows = await prisma.handoverEntry.groupBy({ by: ["mo", "item"], where: { dept: "Cut", mo: { in: mos }, date: { gte: since } }, _sum: { qty: true } });
  return new Map(rows.map((r) => [`${r.mo}|${r.item}`, r._sum.qty ?? 0]));
}

/** Where each order's item stands for the Daily log, as its write counts it:
 *  the units complete over every active plan carrying it, and the Daily
 *  log's Fabrication (all sources) since the earliest window of those plans
 *  — less the rows a replaced plan wrote (the units Planning counted for it
 *  are its own), plus those of its units the newer plan carries
 *  (CutPlan.carriedLogged; decision 13).
 *  One reading for the page and for the write, so the two never disagree. */
async function dailyLogStanding(db: Db, mos: string[]): Promise<Map<string, { complete: number; recorded: number }>> {
  const out = new Map<string, { complete: number; recorded: number }>();
  if (mos.length === 0) return out;
  const lines = await db.cutPlanLine.findMany({
    where: { mo: { in: mos }, cutPlan: { active: true } },
    select: { model: true, mo: true, item: true, part: true, units: true, qtyPcs: true, cutPcs: true, carriedPcs: true, cutPlanId: true, cutPlan: { select: { firstDay: true, importedAt: true, carriedLogged: true } } },
  });
  if (lines.length === 0) return out;
  const complete = completeUnits(lines);
  const since = new Map<string, Date>();
  for (const l of lines) {
    const k = `${l.mo}|${l.item}`;
    const w = planWindowStart(l.cutPlan);
    if (!since.has(k) || w < since.get(k)!) since.set(k, w);
  }
  const open = new Set(lines.map((l) => l.cutPlanId));
  const rows = await db.handoverEntry.findMany({
    where: { dept: "Cut", mo: { in: mos }, date: { gte: earliestWindow(lines.map((l) => l.cutPlan)) } },
    select: { mo: true, item: true, date: true, qty: true, source: true, note: true },
  });
  const days = rows.filter((r) => {
    const plan = r.source === "cutplan" ? planOfRow(r.note) : null;
    return plan === null || open.has(plan);
  });
  // what the plans they replaced wrote beyond Planning's count, once per open plan
  const inherited = new Map<string, number>();
  for (const id of open) {
    const c = lines.find((l) => l.cutPlanId === id)!.cutPlan.carriedLogged as Record<string, number> | null;
    for (const [k, n] of Object.entries(c ?? {})) inherited.set(k, (inherited.get(k) ?? 0) + (Number(n) || 0));
  }
  for (const [k, from] of since) {
    const [mo, item] = k.split("|");
    const recorded =
      days.filter((d) => d.mo === mo && d.item === item.toUpperCase() && d.date >= from).reduce((n, d) => n + d.qty, 0) + (inherited.get(k) ?? 0);
    out.set(k, { complete: complete.get(k)?.complete ?? 0, recorded });
  }
  return out;
}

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
  /** The Daily log's Fabrication since the plan's window, all sources. */
  recorded: number;
  /** Complete units the Daily log is to take and does not hold yet. */
  waiting: number;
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
}


export async function getMachinePlan(planId?: number | null): Promise<MachinePlanData> {
  const today = toISODate((await getRecordingSlot()).date);
  const all = await prisma.cutPlan.findMany({ orderBy: [{ active: "desc" }, { firstDay: "desc" }], take: 30, include: { replacedBy: { select: { name: true } } } });
  const plans = all.map((p) => ({
    id: p.id, name: p.name, title: p.title, firstDay: toISODate(p.firstDay), lastDay: toISODate(p.lastDay), active: p.active,
    importedAt: p.importedAt.toISOString(), importedBy: p.importedBy, actualsSentAt: p.actualsSentAt?.toISOString() ?? null, actualsSentBy: p.actualsSentBy,
    replacedBy: p.replacedBy?.name ?? null, replacedAt: p.replacedAt?.toISOString() ?? null,
  }));
  // the asked plan; else the active one whose days hold today; else the newest active
  const pick =
    (planId ? plans.find((p) => p.id === planId) : null) ??
    plans.find((p) => p.active && p.firstDay <= today && today <= p.lastDay) ??
    plans.find((p) => p.active) ??
    plans[0] ??
    null;
  const machines = await prisma.machine.findMany({
    where: { OR: [{ planCode: { not: null } }, { dept: "Cut" }] },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: { id: true, code: true, name: true, planCode: true },
  });
  if (!pick) return { plans, plan: null, machines, lines: [], orders: [], days: [], today };

  const rows = await prisma.cutPlanLine.findMany({ where: { cutPlanId: pick.id }, orderBy: [{ day: "asc" }, { planMachine: "asc" }, { mo: "asc" }, { item: "asc" }, { part: "asc" }, { id: "asc" }] });
  const lines: MachinePlanLine[] = rows.map((l) => ({
    id: l.id, day: toISODate(l.day), dayLabel: l.dayLabel, kind: l.kind, planMachine: l.planMachine, machineId: l.machineId, model: l.model, mo: l.mo,
    item: l.item, part: l.part, partSize: l.partSize, material: l.material, thkMm: l.thkMm, sheetSize: l.sheetSize, units: l.units, qtyPcs: l.qtyPcs,
    sheets: l.sheets, note: l.note, cutPcs: l.cutPcs, carriedPcs: l.carriedPcs,
  }));
  const days: { day: string; label: string }[] = [];
  for (const l of lines) if (!days.some((d) => d.day === l.day)) days.push({ day: l.day, label: l.dayLabel });

  const cp = all.find((p) => p.id === pick.id)!;
  const mos = [...new Set(lines.map((l) => l.mo).filter(Boolean))];
  // an active plan reads as the Daily log write counts it; a closed one, its own window
  const [standing, closedRecorded, registry] = await Promise.all([
    cp.active ? dailyLogStanding(prisma, mos) : Promise.resolve(new Map<string, { complete: number; recorded: number }>()),
    cp.active ? Promise.resolve(new Map<string, number>()) : recordedSince(mos, planWindowStart(cp)),
    prisma.masterOrder.findMany({ where: { mo: { in: mos } }, select: { mo: true, line: true, holdAt: true } }),
  ]);
  const reg = new Map(registry.map((r) => [r.mo, r]));
  const orders = [...completeUnits(lines)].map(([key, o]) => {
    const k = `${o.mo}|${o.item}`;
    const st = standing.get(k);
    const rec = !o.mo ? 0 : cp.active ? st?.recorded ?? 0 : closedRecorded.get(`${o.mo}|${o.item.toUpperCase()}`) ?? 0;
    const r = reg.get(o.mo);
    // the units the Daily log is to take and does not hold yet (an order on hold waits; LV is not written from here)
    const loggable = cp.active && !!r && r.line !== "LV" && !isOnHold(r) && cutLogsItem(o.item);
    return { key, ...o, recorded: rec, waiting: loggable && st ? dailyLogDelta(st.complete, st.recorded, o.item.toUpperCase(), o.mo) : 0 };
  });
  orders.sort((a, b) => a.model.localeCompare(b.model) || a.mo.localeCompare(b.mo) || a.item.localeCompare(b.item));
  return { plans, plan: pick, machines, lines, orders, days, today };
}

// ---------------------------------------------------------------- recording

export interface PlanCutResult {
  cutPcs: number;
  /** Units written to the Daily log by this record (0 when none; below 0
   *  when a minus took units back off it). */
  logged: number;
  /** Why the Daily log was not written (or not all taken back), when so. */
  logNote?: string;
}

/** The plan number a Daily log row of `date` counts on (as the Floor's). */
async function planNoFor(date: Date): Promise<number> {
  const [windows, settings] = await Promise.all([getPlanWindows(), getSettings()]);
  const planNo = findPlanForDate(windows, date, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
  await prisma.plan.upsert({ where: { planNo }, create: { planNo, startDate: date }, update: {} });
  return planNo;
}


/** The note on a Daily log row the machine plan wrote — it names the plan,
 *  so a correction takes back only that plan's own rows. */
const planRowNote = (p: { id: number; name: string }) => `complete units from the machine plan ${p.name} (#${p.id})`;
const planRowTag = (id: number) => `(#${id})`;

/** The machine plan that wrote a Daily log row, read off its note (planRowNote). */
function planOfRow(note: string | null): number | null {
  const m = /\(#(\d+)\)/.exec(note ?? "");
  return m ? Number(m[1]) : null;
}

/** A closed plan takes no records: a newer plan took over its days. */
const CLOSED = "This plan is closed — a newer plan took over its days; record on that one.";

/** One order's item on the Daily log (Fabrication) after a change on the
 *  active machine plans: units complete and not on the Daily log yet are
 *  written (one row, source "cutplan", on the machine given). After a minus
 *  (`corrected`: the line moved back), the complete units it undid are taken
 *  back off the rows this plan wrote, newest first — never a row recorded by
 *  hand or by another plan; a later stage that took them stops the minus. */
async function syncDailyLog(
  tx: Prisma.TransactionClient,
  o: {
    mo: string; item: string; machineId: number | null; plan: { id: number; name: string }; by: string | null;
    slot: { date: Date; shift?: string | null }; planNo: number; corrected?: { lineId: number; cutPcsBefore: number };
  },
): Promise<{ logged: number; logNote?: string }> {
  const item = o.item.toUpperCase();
  if (!o.mo || !cutLogsItem(item)) return { logged: 0 };
  const order = await tx.masterOrder.findUnique({ where: { mo: o.mo }, select: { bom: true, line: true, holdAt: true } });
  if (!order) return { logged: 0, logNote: `${o.mo} is not in the Orders Registry — the Daily log is not written for it.` };
  // LV is not written from the machine plan: its panels are recorded stage by stage on the LV sheet
  if (order.line === "LV") return { logged: 0, logNote: `${o.mo} is an LV order — the Daily log is not written from the machine plan.` };
  const st = (await dailyLogStanding(tx, [o.mo])).get(`${o.mo}|${o.item}`);
  if (!st) return { logged: 0 };

  if (o.corrected) {
    // the units this minus undid: complete with the line as it was, less as it is now
    const fix = o.corrected;
    const sib = await tx.cutPlanLine.findMany({
      where: { mo: o.mo, item: o.item, cutPlan: { active: true } },
      select: { id: true, model: true, mo: true, item: true, part: true, units: true, qtyPcs: true, cutPcs: true, carriedPcs: true },
    });
    const before = completeUnits(sib.map((s) => (s.id === fix.lineId ? { ...s, cutPcs: fix.cutPcsBefore } : s))).get(`${o.mo}|${o.item}`)?.complete ?? 0;
    const undone = Math.floor(before) - Math.floor(st.complete);
    // never more than the Daily log holds beyond what is still complete, nor than this plan's own rows hold
    const mine = { source: "cutplan", note: { contains: planRowTag(o.plan.id) } };
    const ours = (await tx.handoverEntry.aggregate({ where: { dept: "Cut", mo: o.mo, item, qty: { gt: 0 }, ...mine }, _sum: { qty: true } }))._sum.qty ?? 0;
    const take = Math.min(undone, Math.floor(ours), Math.max(0, Math.floor(st.recorded) - Math.floor(st.complete)));
    if (take <= 0) return { logged: 0 };
    const chain = await checkOutputChain({ dept: "Cut", bom: order.bom, mo: o.mo, item, qty: -take }, tx);
    if (chain) throw new UserError(`The Daily log cannot take these units back: ${chain} Correct the later stage first.`);
    await takeBackRecorded(tx, { dept: "Cut", mo: o.mo, item, qty: take, by: o.by, on: `the machine plan ${o.plan.name}`, only: mine });
    return { logged: -take };
  }

  const delta = dailyLogDelta(st.complete, st.recorded, item, o.mo);
  if (delta <= 0) return { logged: 0 };
  if (isOnHold(order)) return { logged: 0, logNote: `${o.mo} is on hold — its ${delta} complete unit(s) wait; once it is released, bring them to the Daily log from the Orders panel.` };
  const chain = await checkOutputChain({ dept: "Cut", bom: order.bom, mo: o.mo, item, qty: delta }, tx);
  if (chain) return { logged: 0, logNote: `Not written to the Daily log: ${chain}` };
  await tx.handoverEntry.create({
    data: {
      date: o.slot.date, shift: o.slot.shift ?? null, dept: "Cut", bom: order.bom, mo: o.mo, item, qty: delta, planNo: o.planNo, machineId: o.machineId,
      source: "cutplan", note: planRowNote(o.plan), createdBy: o.by,
    },
  });
  return { logged: delta };
}

/** Record pieces cut on a plan line (a minus corrects): the line's figure
 *  moves, the record is kept with its machine and day, and the Daily log
 *  follows the units the order's item now has complete (syncDailyLog), on
 *  the same machine. */
export async function recordPlanCut(opts: { lineId: number; qty: number; sheets?: number | null; base: number; by: string | null }): Promise<PlanCutResult> {
  const { lineId, qty, by } = opts;
  if (!Number.isInteger(qty) || qty === 0) throw new UserError("Enter the pieces cut — a whole number (a minus corrects).");
  const line = await prisma.cutPlanLine.findUnique({ where: { id: lineId }, include: { cutPlan: true } });
  if (!line) throw new UserError("That line is no longer in the plan — reload the page.");
  if (!line.cutPlan.active) throw new UserError(CLOSED);
  if (line.cutPcs !== opts.base) throw new UserError(`Someone recorded on this line meanwhile — it now stands at ${line.cutPcs}. Reload and try again.`);
  const after = line.cutPcs + qty;
  if (after < 0) throw new UserError(`Only ${line.cutPcs} recorded on this line — it cannot go below 0.`);
  const has = donePcs(line);
  if (after + line.carriedPcs > line.qtyPcs) {
    const from = line.carriedPcs ? ` (${line.carriedPcs} carried from the plan it replaced)` : "";
    throw new UserError(`The line asks ${line.qtyPcs} pieces; ${has} already cut${from} — at most ${Math.max(0, line.qtyPcs - has)} more.`);
  }
  const slot = await getRecordingSlot();
  const item = line.item.toUpperCase();
  const planNo = qty > 0 && line.mo && cutLogsItem(item) ? await planNoFor(slot.date) : 0;

  return prisma.$transaction(async (tx) => {
    // a newer plan being brought in holds its older plans locked: this waits, then finds the plan closed (importPlannerPlan)
    const [plan] = await tx.$queryRaw<{ active: boolean }[]>`SELECT active FROM "CutPlan" WHERE id = ${line.cutPlanId} FOR SHARE`;
    if (!plan?.active) throw new UserError(CLOSED);
    if (line.mo) await lockOrders(tx, [line.mo]);
    const moved = await tx.cutPlanLine.updateMany({ where: { id: lineId, cutPcs: line.cutPcs }, data: { cutPcs: after } });
    if (moved.count !== 1) throw new UserError("Someone recorded on this line meanwhile — reload and try again.");
    const order = line.mo ? await tx.masterOrder.findUnique({ where: { mo: line.mo }, select: { line: true } }) : null;
    await tx.partRecord.create({
      data: {
        date: slot.date, stage: "Cut", line: order?.line ?? "TR", machineId: line.machineId, model: line.model, mo: line.mo, item: line.item, part: line.part,
        qty, kind: "good", source: "planLine", cutPlanLineId: lineId, note: opts.sheets ? `${opts.sheets} sheet(s)` : null, createdBy: by,
      },
    });
    const log = await syncDailyLog(tx, {
      mo: line.mo, item: line.item, machineId: line.machineId, plan: line.cutPlan, by, slot, planNo,
      corrected: qty < 0 ? { lineId, cutPcsBefore: line.cutPcs } : undefined,
    });
    return { cutPcs: after, ...log };
  }, { timeout: 30_000 });
}

/** Write the plan's complete units the Daily log does not hold yet — units
 *  that waited (an order on hold since released, a chain check since
 *  passed). Only adds; each order's item on its own, so one that still
 *  cannot go is said and the rest go. */
export async function syncPlanDailyLog(cutPlanId: number, by: string | null): Promise<{ logged: number; notes: string[] }> {
  const data = await getMachinePlan(cutPlanId);
  const plan = data.plan?.id === cutPlanId ? data.plan : null;
  if (!plan) throw new UserError("That plan is no longer here — reload the page.");
  if (!plan.active) throw new UserError(CLOSED);
  const waiting = data.orders.filter((o) => o.waiting > 0);
  if (waiting.length === 0) return { logged: 0, notes: [] };
  // the machine each order's item was finished on: its last record in this plan
  const recs = await prisma.partRecord.findMany({
    where: { cutPlanLine: { cutPlanId }, mo: { in: waiting.map((o) => o.mo) }, stage: "Cut", qty: { gt: 0 } },
    orderBy: { id: "desc" },
    select: { machineId: true, mo: true, item: true },
  });
  const lastMachine = new Map<string, number | null>();
  for (const r of recs) if (!lastMachine.has(`${r.mo}|${r.item}`)) lastMachine.set(`${r.mo}|${r.item}`, r.machineId);
  const slot = await getRecordingSlot();
  const planNo = await planNoFor(slot.date);
  let logged = 0;
  const notes: string[] = [];
  for (const o of waiting) {
    try {
      const r = await prisma.$transaction(async (tx) => {
        await lockOrders(tx, [o.mo]);
        return syncDailyLog(tx, { mo: o.mo, item: o.item, machineId: lastMachine.get(`${o.mo}|${o.item}`) ?? null, plan, by, slot, planNo });
      }, { timeout: 30_000 });
      logged += r.logged;
      if (r.logNote) notes.push(r.logNote);
    } catch (e) {
      notes.push(`${o.mo} ${o.item}: ${userMessage(e, "bring its units to the Daily log")}`);
    }
  }
  return { logged, notes };
}

// ---------------------------------------------------------------- back to Planning

/** What a plan's own lines make complete, per order's item: the planner takes
 *  it as the plan's actual cuts whenever it builds (its backlog = planned less
 *  this) — no Send (spec #124, decision 18). Only this plan's records count,
 *  never another plan's on the same order (audit H4), and an order missing
 *  from the Orders Registry counts as well (audit H3). */
export async function planUnitsDone(plannerPath: string): Promise<{ onMachines: boolean; units: { model: string; mo: string; item: string; planned: number; complete: number }[] }> {
  const cp = await prisma.cutPlan.findUnique({ where: { plannerPath }, select: { id: true } });
  if (!cp) return { onMachines: false, units: [] };
  const lines = await prisma.cutPlanLine.findMany({
    where: { cutPlanId: cp.id },
    select: { model: true, mo: true, item: true, part: true, units: true, qtyPcs: true, cutPcs: true, carriedPcs: true },
  });
  return { onMachines: true, units: [...completeUnits(lines).values()] };
}
