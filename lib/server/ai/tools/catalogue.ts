import "server-only";
import { getConsumablesData } from "@/lib/server/consumables";
import { consumablesStats } from "@/lib/domain/consumablesStats";
import { getCatalogue, getCurrentStandings, type CatalogueItemDTO, type LimitStandingView } from "@/lib/server/consumableLimits";
import { foldItemName } from "@/lib/domain/consumables";
import { ALL_DEPARTMENTS, PERIOD_LABEL, round3, type LimitBasis, type LimitPeriod } from "@/lib/domain/consumableLimits";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { type ReadTool } from "./types";
import { capped } from "./worklists";

// The CONSUMABLES catalogue, its limits and the powder scrap for the
// assistant — the Limits and Powder views of the Consumables tab, through
// their own actions as the person. The catalogue and the limits are kept by
// whoever records hand-outs (consumables.edit) and every change of theirs is
// in the catalogue's history; a weighing is corrected by its recorder or an
// admin, and taken off (or brought back) by an admin. The limits are read
// with get_consumable_limits (each with its id and where it stands now), so
// one is changed by what the person calls it ("raise the gloves' limit to
// 30"); the weighings are found with query_database ("PowderScrap").

const TABS = ["consumables"] as const;

const BASIS_TEXT: Record<LimitBasis, string> = { each: "each department its own", pool: "shared by the departments", person: "per worker" };

/** A limit as one line, its departments already named. */
const limitLine = (qty: number, period: string, label: string, basis: string, uom: string) =>
  `${qty} ${uom} ${PERIOD_LABEL[period as LimitPeriod] ?? period} — ${label}, ${BASIS_TEXT[basis as LimitBasis] ?? basis}`;

// ------------------------------------------------------------------ reading the limits

interface LimitsReadInput {
  item?: string;
  overOnly?: boolean;
  includeRetired?: boolean;
}

/** Where a limit stands in its window: a shared one as one figure, an
 *  each-department or per-worker one department by department. */
function standingOf(st: LimitStandingView | undefined) {
  if (!st) return {};
  if (!st.departments.length) return { window: st.windowLabel, used: st.used, of: st.limit, left: round3(st.limit - st.used), ...(st.over ? { isOver: true } : {}) };
  return {
    window: st.windowLabel,
    ...(st.over ? { departmentsOver: st.over } : {}),
    byDepartment: st.departments.map((d) => ({ department: d.label, used: d.used, of: d.limit, left: round3(d.limit - d.used), ...(d.workers !== null ? { workers: d.workers } : {}) })),
  };
}

/** One item's limits as the assistant reads them: the id to change it by,
 *  how it reads, and where it stands in its current window — a shared limit
 *  as one figure, an each-department or per-worker one department by
 *  department (never added up: 24 of 20 in one and 5 of 20 in another is
 *  not "11 left"). */
export function limitsView(items: readonly CatalogueItemDTO[], standings: Record<number, LimitStandingView>, i: LimitsReadInput) {
  const q = i.item ? foldItemName(i.item) : "";
  return items
    .filter((it) => (i.includeRetired || it.active) && (!q || foldItemName(it.name).includes(q) || (it.code !== null && foldItemName(it.code).includes(q))))
    .filter((it) => !i.overOnly || it.limits.some((l) => standings[l.id]?.over))
    .map((it) => ({
      itemId: it.id,
      item: it.name,
      code: it.code,
      uom: it.uom,
      ...(it.active ? {} : { retired: true }),
      limits: it.limits.map((l) => ({
        id: l.id,
        reads: limitLine(l.qty, l.period, l.departmentsLabel, l.basis, it.uom),
        departments: l.departments === ALL_DEPARTMENTS ? ["*"] : l.departments,
        basis: l.basis,
        period: l.period,
        qty: l.qty,
        ...standingOf(standings[l.id]),
      })),
    }));
}

export const getConsumableLimitsTool: ReadTool<LimitsReadInput> = {
  kind: "read",
  name: "get_consumable_limits",
  title: "Reading the consumables limits",
  description:
    "The consumables catalogue's limits (Material → Consumables, the pencil on an item's row): every item with each of its limits — its id, how it reads (quantity, period, departments, basis), and where it stands in its own current window (a month, or the months of a longer limit): a shared limit as used / of / left (isOver when past it); an each-department or per-worker limit department by department in byDepartment (departmentsOver counts those past theirs) — never add those up into one figure. " +
    "Read it before changing or removing a limit with save_consumable_limit / delete_consumable_limit — the ids are these. item narrows to the items whose name or code contains it; overOnly to the items past a limit now.",
  tabs: TABS,
  cacheable: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      item: { type: "string", minLength: 1, maxLength: 120, description: "Part of an item's name or code (gloves, C-CON-GLV)." },
      overOnly: { type: "boolean", description: "Only the items past a limit now." },
      includeRetired: { type: "boolean", description: "Also the retired items (their limits count nothing)." },
    },
  },
  status: () => "Reading the consumables limits",
  async run(i, ctx) {
    const [items, standings] = await Promise.all([getCatalogue(), getCurrentStandings(ctx.todayISO)]);
    const rows = limitsView(items, standings, i);
    if (!rows.length) return { ok: true, text: i.item ? `No catalogue item${i.overOnly ? " past a limit" : ""} matches "${i.item}".` : i.overOnly ? "No item is past a limit now." : "The consumables catalogue is empty." };
    const { rows: shown, more } = capped(rows, (r) => r);
    return { ok: true, text: JSON.stringify({ items: shown, ...(more ? { more, narrow: "by item" } : {}) }) };
  },
};

// ------------------------------------------------------------------ the hand-outs

interface HandoutsInput {
  from?: string;
  to?: string;
  item?: string;
  department?: string;
  problemsOnly?: boolean;
}

const HANDOUTS_MAX_DAYS = 400;

/** The Consumables tab's log as its page reads it: what went out of each
 *  item, the hand-outs kept on the log (never typed here), and the ones that
 *  took a limit over. */
export const getConsumablesTool: ReadTool<HandoutsInput> = {
  kind: "read",
  name: "get_consumables",
  title: "Reading the consumables hand-outs",
  description:
    "The Consumables tab (Material → Consumables) for factory days from..to (this month so far by default): each item's total out (qty, hand-outs, workers), and the hand-outs kept on the log — newest first, each with its item, qty, department, the worker (or group), the delivery it was read from (ref, recipient) and whether it took a limit over. " +
    "overLimit lists the hand-outs past a limit (get_consumable_limits says where each limit stands; a limit set wrong is changed with save_consumable_limit, otherwise it is the department's to explain). " +
    "The hand-outs are never typed or corrected in the app. item / department narrow the hand-outs and the totals (part of the item's name; a section code or department name); problemsOnly leaves out the totals and the hand-outs.",
  tabs: TABS,
  cacheable: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      from: { type: "string", format: "date", description: "First factory day (default: the 1st of this month)." },
      to: { type: "string", format: "date", description: "Last factory day (default: today)." },
      item: { type: "string", minLength: 1, maxLength: 120, description: "Only hand-outs of items whose name contains this." },
      department: { type: "string", minLength: 1, maxLength: 80, description: "Only this department's hand-outs (a section code such as WeldingTX, or the department's name)." },
      problemsOnly: { type: "boolean", description: "Only the hand-outs over a limit." },
    },
  },
  status: () => "Reading the consumables hand-outs",
  async run(i, ctx) {
    const to = i.to ?? ctx.todayISO;
    const from = i.from ?? `${to.slice(0, 8)}01`;
    if (from > to) return { ok: false, text: "from is after to." };
    if (from < addDaysISO(to, -HANDOUTS_MAX_DAYS)) return { ok: false, text: `At most ${HANDOUTS_MAX_DAYS} days at once.` };
    const data = await getConsumablesData(from, to);
    const itemQ = i.item ? foldItemName(i.item) : null;
    const deptQ = i.department?.trim().toLowerCase() ?? null;
    const rows = data.entries.filter((e) =>
      (!itemQ || foldItemName(e.item).includes(itemQ)) &&
      (!deptQ || e.department.toLowerCase() === deptQ || e.departmentLabel.toLowerCase().includes(deptQ)));
    const overLimit = rows.filter((r) => r.overLimit).map((r) => ({ id: r.id, item: r.item, qty: r.qty, department: r.department, at: r.issuedAtISO, note: r.overLimit!.note ?? r.overLimit!.reason }));
    const handouts = capped(rows, (e) => ({
      id: e.id, at: e.issuedAtISO, item: e.item, qty: e.qty, uom: e.uom ?? undefined, department: e.departmentLabel,
      worker: e.worker ? `${e.worker.empId} ${e.worker.name}${e.worker.active ? "" : " (deactivated)"}` : undefined,
      group: e.group ? e.group.label : undefined,
      delivery: e.delivery ? { ref: e.delivery.ref, recipient: e.delivery.recipient } : undefined,
      overLimit: e.overLimit ? (e.overLimit.note ?? e.overLimit.reason ?? true) : undefined,
      notes: e.notes ?? undefined,
    }));
    return {
      ok: true,
      text: JSON.stringify({
        from, to,
        overLimit,
        // the totals of the hand-outs listed — narrowed as they are
        ...(i.problemsOnly ? {} : { items: consumablesStats(rows), handouts }),
      }),
      links: [{ label: "Consumables", href: "/consumables" }],
    };
  },
};

export const CATALOGUE_TOOLS = [getConsumablesTool, getConsumableLimitsTool] as const;
