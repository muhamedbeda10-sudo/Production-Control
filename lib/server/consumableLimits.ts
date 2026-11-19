import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, factoryDayStart } from "@/lib/domain/dates";
import { departmentLabel, departmentWorkers } from "@/lib/domain/consumables";
import { getAllWorkers } from "./workers";
import {
  ALL_DEPARTMENTS, checkAgainstLimits, expandPerWorker, coversDepartment, departmentsLabel, isLimitBasis, isLimitPeriod,
  issueUses, parseDepartments, standings, windowsSpan, type LimitBasis, type LimitBreach, type LimitPeriod, type LimitRule, type LimitUse,
} from "@/lib/domain/consumableLimits";

// The CONSUMABLES catalogue and limits — the reads. The rules are pure in
// lib/domain/consumableLimits.ts; this file turns rows into them and counts
// the hand-outs in the windows they need.

/** The database, or the transaction a check runs in (see checkIssueLimits). */
type Db = Prisma.TransactionClient;

/** From this moment the app's own record form was no longer the record of
 *  the hand-outs (6 Nov 2026): a row recorded on it since is not counted. */
export const APP_RECORDING_ENDED_AT = factoryDayStart("2026-11-06")!;

/** The hand-outs that count, everywhere they are read: not deleted, and not
 *  an app row recorded after the record form was retired (the same hand-out
 *  was entered from the store's delivery vouchers). */
export const LIVE_ISSUES = {
  deletedAt: null,
  NOT: { source: "app", issuedAt: { gte: APP_RECORDING_ENDED_AT } },
} satisfies Prisma.ConsumableIssueWhereInput;

export interface LimitDTO {
  id: number;
  departments: typeof ALL_DEPARTMENTS | string[];
  departmentsLabel: string;
  basis: LimitBasis;
  period: LimitPeriod;
  qty: number;
}

export interface CatalogueItemDTO {
  id: number;
  code: string | null;
  name: string;
  uom: string;
  remark: string | null;
  active: boolean;
  limits: LimitDTO[];
}

type LimitRow = { id: number; itemId: number; departments: string; basis: string; period: string; qty: { toNumber(): number } };

export function toRule(l: LimitRow): LimitRule {
  return {
    id: l.id, itemId: l.itemId, departments: parseDepartments(l.departments),
    basis: isLimitBasis(l.basis) ? l.basis : "pool", period: isLimitPeriod(l.period) ? l.period : "month", qty: l.qty.toNumber(),
  };
}

function toLimitDTO(l: LimitRow): LimitDTO {
  const r = toRule(l);
  return { id: r.id, departments: r.departments === ALL_DEPARTMENTS ? ALL_DEPARTMENTS : [...r.departments], departmentsLabel: departmentsLabel(r.departments), basis: r.basis, period: r.period, qty: r.qty };
}

/** The whole catalogue (active first, then by name), each item with its limits. */
export async function getCatalogue(opts: { activeOnly?: boolean } = {}): Promise<CatalogueItemDTO[]> {
  const items = await prisma.consumableItem.findMany({
    where: opts.activeOnly ? { active: true } : undefined,
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { limits: { orderBy: { id: "asc" } } },
  });
  return items.map((i) => ({ id: i.id, code: i.code, name: i.name, uom: i.uom, remark: i.remark, active: i.active, limits: i.limits.map(toLimitDTO) }));
}

/** The limit rules of active items (all of them, or the items given), as
 *  they are counted: an "each department" or per-worker rule turned into
 *  each department's own limit — the number, or the number times the
 *  department's workers. An "every department" rule covers the sections with
 *  workers, every department hand-outs already went to (a section with no
 *  one on the list, or a typed one), and `alsoCovers` — the department a
 *  hand-out is being checked for, which may be its first. */
export async function loadRules(itemIds?: number[], alsoCovers: readonly string[] = [], db: Db = prisma): Promise<LimitRule[]> {
  const [raw, workers, seen] = await Promise.all([loadRawRules(itemIds, db), getAllWorkers(), departmentsUsed(db)]);
  return expandPerWorker(raw, departmentWorkers(workers), [...seen, ...alsoCovers]);
}

/** The limits of active items as they are set — not yet made each department's. */
export async function loadRawRules(itemIds?: number[], db: Db = prisma): Promise<LimitRule[]> {
  const rows = await db.consumableLimit.findMany({ where: { item: { active: true }, ...(itemIds ? { itemId: { in: itemIds } } : {}) } });
  return rows.map(toRule);
}

/** Every department a live hand-out went to. */
export async function departmentsUsed(db: Db = prisma): Promise<string[]> {
  const rows = await db.consumableIssue.groupBy({ by: ["department"], where: LIVE_ISSUES });
  return rows.map((r) => r.department);
}

const CAIRO_DAY = (d: Date) => factoryDayISO(d);

/** Catalogue hand-outs in factory days from..to, as the limits count them —
 *  a group hand-out as an equal share for each of its workers. */
export async function loadUses(fromISO: string, toISO: string, opts: { itemIds?: number[]; excludeIssueId?: number } = {}, db: Db = prisma): Promise<LimitUse[]> {
  const gte = factoryDayStart(fromISO);
  const lt = factoryDayStart(addDaysISO(toISO, 1));
  if (!gte || !lt) return [];
  const rows = await db.consumableIssue.findMany({
    where: {
      ...LIVE_ISSUES,
      itemId: opts.itemIds ? { in: opts.itemIds } : { not: null },
      issuedAt: { gte, lt },
      ...(opts.excludeIssueId ? { id: { not: opts.excludeIssueId } } : {}),
    },
    select: { itemId: true, department: true, workerId: true, issuedAt: true, qty: true, recipients: { select: { workerId: true } } },
  });
  return rows.flatMap((r) => issueUses({
    itemId: r.itemId!, department: r.department, dayISO: CAIRO_DAY(r.issuedAt), qty: r.qty.toNumber(),
    workerId: r.workerId, recipientIds: r.recipients.map((x) => x.workerId),
  }));
}

/** Would this hand-out break a limit? Every rule of the item that covers the
 *  department — several may, and each must hold — counted in its own window
 *  around the day. `workerIds`: the one worker, or every worker of a group
 *  hand-out. `db`: the transaction the hand-out is written in, holding the
 *  item's lock (lockItemLimits), so two hand-outs at once cannot both pass
 *  on the same room. */
export async function checkIssueLimits(c: { itemId: number | null; department: string; workerIds: readonly number[]; qty: number; dayISO: string; excludeIssueId?: number }, db: Db = prisma): Promise<LimitBreach[]> {
  if (c.itemId === null) return [];
  const rules = (await loadRules([c.itemId], [c.department], db)).filter((r) => coversDepartment(r, c.department));
  const span = windowsSpan(rules, c.dayISO);
  if (!span) return [];
  const uses = await loadUses(span.from, span.to, { itemIds: [c.itemId], excludeIssueId: c.excludeIssueId }, db);
  return checkAgainstLimits(rules, uses, { itemId: c.itemId, department: c.department, workerIds: c.workerIds, dayISO: c.dayISO, qty: c.qty });
}

/** Arbitrary, fixed: the first key of the advisory locks a catalogue item's
 *  limit checks take (the second is the item's id). */
const LIMIT_LOCK = 41_207;

/** Hold the item's limits for the rest of the transaction: a second hand-out
 *  of the same item waits until this one is written (or refused), then
 *  counts it. Released when the transaction ends. */
export async function lockItemLimits(tx: Db, itemId: number | null): Promise<void> {
  if (itemId === null) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LIMIT_LOCK}::int, ${itemId}::int)`;
}

// ---------------------------------------------------------------- the dashboard

/** A group row's short name where its workers are not listed. */
export function groupName(scope: string, department: string, count: number): string {
  return scope === "department" ? `Whole ${departmentLabel(department)} (${count})` : `${count} workers`;
}

// ---------------------------------------------------------------- an item's limits (its popup on the log)

/** One department's own share of an "each" or per-worker limit, right now. */
export interface DepartmentStanding {
  department: string;
  label: string;
  used: number;
  limit: number;
  /** A per-worker limit: the workers the number is times (0 = no one on the list, counted as one). */
  workers: number | null;
}

/** Where a limit stands in its current window — the bar in an item's limits popup. */
export interface LimitStandingView {
  windowLabel: string;
  /** A shared limit: what its departments drew against the number. An
   *  "each" or per-worker limit: every department added up. */
  used: number;
  limit: number;
  /** The fullest department (or the pool): used / limit — what the alarm reads. */
  worstRatio: number;
  /** Departments (or the pool) past their number now. */
  over: number;
  /** An "each" or per-worker limit: every department's own, fullest first;
   *  empty for a shared one. */
  departments: DepartmentStanding[];
}

/** Where each limit stands in the windows holding a day — today, or a period's last day — keyed by the limit as set. */
export async function getCurrentStandings(todayISO: string): Promise<Record<number, LimitStandingView>> {
  const rules = await loadRules();
  const span = windowsSpan(rules, todayISO);
  if (!span) return {};
  const uses = await loadUses(span.from, span.to);
  const ruleOf = new Map(rules.map((r) => [r.id, r]));
  const out: Record<number, LimitStandingView> = {};
  for (const st of standings(rules, uses, todayISO)) {
    const rule = ruleOf.get(st.ruleId)!;
    const key = rule.sourceId ?? rule.id;
    const ratio = st.limit > 0 ? st.used / st.limit : 0;
    const isOver = st.used > st.limit + 1e-9 ? 1 : 0;
    const cur = out[key] ?? { windowLabel: st.windowLabel, used: 0, limit: 0, worstRatio: 0, over: 0, departments: [] };
    cur.used = Math.round((cur.used + st.used) * 1000) / 1000;
    cur.limit = Math.round((cur.limit + st.limit) * 1000) / 1000;
    cur.worstRatio = Math.max(cur.worstRatio, ratio);
    cur.over += isOver;
    if (rule.sourceId !== undefined && rule.departments !== ALL_DEPARTMENTS) {
      const department = rule.departments[0];
      cur.departments.push({ department, label: departmentLabel(department), used: st.used, limit: st.limit, workers: rule.perWorker?.workers ?? null });
    }
    out[key] = cur;
  }
  for (const v of Object.values(out)) {
    v.departments.sort((a, b) => b.used / b.limit - a.used / a.limit || b.used - a.used || a.label.localeCompare(b.label));
  }
  return out;
}
