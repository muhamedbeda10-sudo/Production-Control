import "server-only";
import { prisma } from "@/lib/db";
import { WORKER_SECTIONS } from "@/lib/domain/workerSections";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, factoryDayStart, parseISODate } from "@/lib/domain/dates";
import { consumablesStats, previousPeriod, type ItemStat } from "@/lib/domain/consumablesStats";
import { buildConsumablesDecisions, usesSpan, type ConsumablesDecisions, type DecisionFilters } from "@/lib/domain/consumablesDecisions";
import { isPowderDepartment, POWDER_DEPARTMENTS } from "@/lib/domain/powderScrap";
import { DELIVERY_SOURCE, NOT_LINKED, departmentLabel, factoryDateTimeLabel, groupLabel } from "@/lib/domain/consumables";
import { formatDateTime } from "@/lib/domain/format";
import { getAllWorkers } from "./workers";
import { LIVE_ISSUES, departmentsUsed, groupName, loadRawRules, loadUses } from "./consumableLimits";
import { loadHeadcount } from "./consumableHeadcount";
import { round3 } from "@/lib/domain/consumableLimits";

// The CONSUMABLES tab's reads: the hand-outs kept on the log; nothing on it
// is typed or corrected on the app. What the tab writes is the catalogue and
// its limits (app/consumables/catalogueActions.ts) and powder scrap.

export interface ConsumableIssueView {
  id: number;
  item: string;
  qty: number;
  department: string;
  departmentLabel: string;
  /** The one worker it went to — null for a group hand-out. */
  worker: { id: number; empId: string; name: string; active: boolean } | null;
  /** A hand-out to several workers or a whole department: its label and the
   *  workers it was for. */
  group: { scope: "workers" | "department"; label: string; workers: { id: number; empId: string; name: string }[] } | null;
  notes: string | null;
  issuedAtLabel: string;
  issuedAtISO: string;
  recordedBy: string;
  /** The catalogue item; null for an item not in the catalogue. */
  itemId: number | null;
  uom: string | null;
  /** Over a limit: the reason given (rows recorded on the app) and the breach as it read. */
  overLimit: { reason: string | null; note: string | null } | null;
  /** A hand-out entered from the store's delivery vouchers: its reference and the
   *  name it went to. Null for a row recorded on the app. */
  delivery: { ref: string; recipient: string } | null;
}

export interface ConsumableWorkerOption {
  id: number;
  empId: string;
  name: string;
  sections: string[];
}

const RECIPIENTS_SELECT = {
  select: { worker: { select: { id: true, empId: true, name: true } } },
  orderBy: { worker: { name: "asc" as const } },
};

function groupOf(r: { workerId: number | null; recipientScope: string; department: string; recipients: { worker: { id: number; empId: string; name: string } }[] }): ConsumableIssueView["group"] {
  if (r.workerId !== null) return null;
  const scope = r.recipientScope === "department" ? "department" : "workers";
  const workers = r.recipients.map((x) => x.worker);
  return { scope, label: groupLabel(scope, r.department, workers), workers };
}

export interface ConsumablesPageData {
  entries: ConsumableIssueView[];
  /** The worker sections (in the workers page's order), then the departments
   *  hand-outs went to that are not sections — what a limit can cover. */
  departments: { sections: { code: string; label: string; group: string }[]; custom: string[] };
  /** The active workers. */
  workers: ConsumableWorkerOption[];
}

const SECTION_CODES = WORKER_SECTIONS.map((s) => s.code as string);

/** The departments live hand-outs went to that are not worker sections. */
export async function getCustomDepartments(): Promise<string[]> {
  // groupBy: Prisma's `distinct` dedupes in memory after fetching every row
  const rows = await prisma.consumableIssue.groupBy({
    by: ["department"],
    // the hand-outs not linked to a worker sit under a department of their own, never offered
    where: { ...LIVE_ISSUES, department: { notIn: [...SECTION_CODES, NOT_LINKED] } },
    orderBy: { department: "asc" },
  });
  return rows.map((r) => r.department);
}

function periodBounds(fromISO: string, toISO: string): { gte: Date; lt: Date } {
  const gte = factoryDayStart(fromISO);
  const lt = factoryDayStart(addDaysISO(toISO, 1));
  if (!gte || !lt) throw new Error(`Bad consumables period ${fromISO}..${toISO}`);
  return { gte, lt };
}

/** The log for factory days from..to, both included, newest first. */
export async function getConsumablesData(fromISO: string, toISO: string): Promise<ConsumablesPageData> {
  const { gte, lt } = periodBounds(fromISO, toISO);

  const [rows, custom, workers] = await Promise.all([
    prisma.consumableIssue.findMany({
      where: { ...LIVE_ISSUES, issuedAt: { gte, lt } },
      orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
      include: {
        worker: { select: { id: true, empId: true, name: true, active: true } },
        recipients: RECIPIENTS_SELECT,
        catalog: { select: { uom: true } },
      },
    }),
    getCustomDepartments(),
    getAllWorkers(),
  ]);

  return {
    entries: rows.map((r) => ({
      id: r.id,
      item: r.item,
      qty: r.qty.toNumber(),
      department: r.department,
      departmentLabel: departmentLabel(r.department),
      worker: r.worker,
      group: groupOf(r),
      notes: r.notes,
      issuedAtLabel: factoryDateTimeLabel(r.issuedAt),
      issuedAtISO: r.issuedAt.toISOString(),
      recordedBy: r.recordedBy,
      itemId: r.itemId,
      uom: r.catalog?.uom ?? null,
      overLimit: r.overLimit ? { reason: r.overLimitReason, note: r.overLimitNote } : null,
      delivery: r.source === DELIVERY_SOURCE ? { ref: r.deliveryRef ?? "", recipient: r.deliveryRecipient ?? "" } : null,
    })),
    departments: {
      sections: WORKER_SECTIONS.map((s) => ({ code: s.code, label: s.label, group: s.group })),
      custom,
    },
    workers: workers
      .filter((w) => w.active)
      .map((w) => ({ id: w.id, empId: w.empId, name: w.name, sections: [...w.sections] })),
  };
}

/** What went out of each item in factory days from..to, by the month it went
 *  out in — what an item's trend is drawn from. */
export async function getItemUsesByMonth(fromISO: string, toISO: string): Promise<{ itemId: number | null; item: string; qty: number; month: string }[]> {
  const { gte, lt } = periodBounds(fromISO, toISO);
  const rows = await prisma.consumableIssue.findMany({
    where: { ...LIVE_ISSUES, issuedAt: { gte, lt } },
    select: { itemId: true, item: true, qty: true, issuedAt: true },
  });
  return rows.map((r) => ({ itemId: r.itemId, item: r.item, qty: r.qty.toNumber(), month: factoryDayISO(r.issuedAt).slice(0, 7) }));
}

/** Factory days from..to item by item — the AI's consumables_summary sheet.
 *  Every row counts under its department (an older row's worker is not read). */
export async function getConsumablesDashboard(fromISO: string, toISO: string): Promise<ItemStat[]> {
  const { gte, lt } = periodBounds(fromISO, toISO);
  const rows = await prisma.consumableIssue.findMany({
    where: { ...LIVE_ISSUES, issuedAt: { gte, lt } },
    select: { item: true, qty: true, department: true },
  });
  return consumablesStats(rows.map((r) => ({ item: r.item, qty: r.qty.toNumber(), department: r.department })));
}

/** What the dashboard's browser parts read — the rows, cards and charts;
 *  the decisions list and the strip are drawn on the server. */
export type ConsumablesDecisionsClient = Pick<ConsumablesDecisions, "fromISO" | "toISO" | "endsToday" | "filters" | "kpis" | "rows" | "trend" | "items" | "units" | "quality">;

export interface ConsumablesDecisionsView extends ConsumablesDecisions {
  /** The catalogue's active items and their limits. */
  catalogue: { items: number; limits: number };
  /** The first day on the log; null when nothing was ever handed out. */
  logStart: string | null;
  /** The latest hand-out on the log, and when the page read it. */
  lastIssueLabel: string | null;
  readAtLabel: string;
  /** Powder scrap weighed in the period (every painting section, or the one
   *  filtered) — kg as weighed, never a rate here. "other": the department
   *  filtered is not a painting section. */
  powder: { scope: "painting" | "other"; kg: number; weighings: number; sections: { department: string; label: string; kg: number }[] };
}

const CAIRO_HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", hour: "2-digit", hourCycle: "h23" });

/**
 * The dashboard as decisions, for factory days from..to: every live hand-out
 * of the period (deleted ones are out), each against the limits as they are
 * set, counted in the window that holds the period's last day — with the
 * period before for the comparison, when the log covers all of it. The
 * filters are applied by lib/domain/consumablesDecisions.ts, so the cards,
 * the charts, the table and the Excel read the same rows.
 */
export async function getConsumablesDecisions(fromISO: string, toISO: string, todayISO: string, filters: DecisionFilters): Promise<ConsumablesDecisionsView> {
  const { gte, lt } = periodBounds(fromISO, toISO);
  const prev = previousPeriod(fromISO, toISO);
  const prevBounds = periodBounds(prev.fromISO, prev.toISO);
  const [[rules, uses], seen, headcount, catalogue, rows, prevRows, first, last, scraps] = await Promise.all([
    // the limits, then the hand-outs they count — every window the page reads
    loadRawRules().then(async (r) => {
      const span = usesSpan(r, toISO, todayISO);
      return [r, span ? await loadUses(span.from, span.to) : []] as const;
    }),
    departmentsUsed(),
    loadHeadcount(),
    prisma.consumableItem.findMany({ select: { id: true, code: true, name: true, uom: true, active: true } }),
    prisma.consumableIssue.findMany({
      where: { ...LIVE_ISSUES, issuedAt: { gte, lt } },
      orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
      select: {
        id: true, item: true, itemId: true, qty: true, department: true, issuedAt: true, workerId: true, recipientScope: true, recipientCount: true,
        overLimit: true, overLimitReason: true, recordedBy: true, worker: { select: { name: true, empId: true } },
      },
    }),
    // a limit status is never compared with the period before
    filters.status ? null : prisma.consumableIssue.findMany({
      where: { ...LIVE_ISSUES, issuedAt: { gte: prevBounds.gte, lt: prevBounds.lt } },
      select: { item: true, itemId: true, department: true, issuedAt: true },
    }),
    prisma.consumableIssue.findFirst({ where: { ...LIVE_ISSUES }, orderBy: { issuedAt: "asc" }, select: { issuedAt: true } }),
    prisma.consumableIssue.findFirst({ where: { ...LIVE_ISSUES }, orderBy: { issuedAt: "desc" }, select: { issuedAt: true } }),
    prisma.powderScrap.findMany({
      where: { deletedAt: null, day: { gte: parseISODate(fromISO)!, lte: parseISODate(toISO)! } },
      select: { department: true, kg: true },
    }),
  ]);
  const hourOf = (at: Date) => Number(CAIRO_HOUR.format(at)) % 24;
  // the period before is a comparison only if the log already ran for all of it
  const comparable = first !== null && factoryDayISO(first.issuedAt) <= prev.fromISO;

  const decisions = buildConsumablesDecisions({
    fromISO, toISO, todayISO,
    issues: rows.map((r) => ({
      id: r.id, dayISO: factoryDayISO(r.issuedAt), hour: hourOf(r.issuedAt), item: r.item, itemId: r.itemId, qty: r.qty.toNumber(), department: r.department,
      // a group is the group — never one known worker
      recipient: r.worker && r.workerId !== null
        ? { kind: "worker" as const, name: r.worker.name, empId: r.worker.empId }
        : { kind: "group" as const, label: groupName(r.recipientScope, r.department, r.recipientCount), count: r.recipientCount },
      overLimit: r.overLimit, overLimitReason: r.overLimitReason, recordedBy: r.recordedBy,
    })),
    previous: comparable && prevRows ? prevRows.map((r) => ({ item: r.item, itemId: r.itemId, department: r.department, dayISO: factoryDayISO(r.issuedAt), hour: hourOf(r.issuedAt) })) : null,
    catalogue, rules, uses, seen,
    headcountOf: headcount.headcountOf, headcountSourceOf: headcount.sourceOf,
  }, filters);

  // powder scrap: the painting sections' weighings, the department filter applied
  const scope = filters.department && !isPowderDepartment(filters.department) ? "other" : "painting";
  const sections = scope === "other" ? [] : POWDER_DEPARTMENTS
    .filter((d) => !filters.department || d === filters.department)
    .map((d) => ({ department: d, label: departmentLabel(d), kg: round3(scraps.filter((s) => s.department === d).reduce((n, s) => n + s.kg.toNumber(), 0)) }))
    .filter((s) => s.kg > 0);
  const weighings = scope === "other" ? 0 : scraps.filter((s) => !filters.department || s.department === filters.department).length;

  return {
    ...decisions,
    catalogue: { items: catalogue.filter((c) => c.active).length, limits: rules.length },
    logStart: first ? factoryDayISO(first.issuedAt) : null,
    lastIssueLabel: last ? formatDateTime(last.issuedAt) : null,
    readAtLabel: formatDateTime(new Date()),
    powder: { scope, kg: round3(sections.reduce((n, s) => n + s.kg, 0)), weighings, sections },
  };
}
