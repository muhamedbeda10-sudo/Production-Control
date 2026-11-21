import "server-only";
import { prisma } from "@/lib/db";
import { WORKER_SECTIONS } from "@/lib/domain/workerSections";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, factoryDayStart } from "@/lib/domain/dates";
import { consumablesStats, type ItemStat } from "@/lib/domain/consumablesStats";
import { DELIVERY_SOURCE, NOT_LINKED, departmentLabel, factoryDateTimeLabel, groupLabel } from "@/lib/domain/consumables";
import { getAllWorkers } from "./workers";
import { LIVE_ISSUES } from "./consumableLimits";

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

