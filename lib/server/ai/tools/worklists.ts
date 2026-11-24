import "server-only";
import { getCutSheet } from "@/lib/server/execution";
import { getFabFloorList } from "@/lib/server/floorList";
import type { CascadeRow, CutTranche } from "@/lib/domain/execution";
import { type ReadTool } from "./types";

/** A worklist line as the tools name it — the MO (else the BOM) and the component. */
export const lineName = (l: { bom: string; mo?: string | null; item: string }) => `${l.mo || l.bom} ${l.item}`;

// --------------------------------------------------------- the Cut sheet

const trancheOf = (r: CutTranche) => ({
  line: lineName(r), bom: r.bom, mo: r.mo, item: r.item, delivery: r.deliveryISO, cutDue: r.cutDueISO, qty: r.qty, remaining: r.remaining,
  // the date the line was first due, before any re-date on the worklist page
  origISO: r.overrideOrigISO ?? r.deliveryISO,
  ...(r.overrideOrigISO !== undefined ? { redated: true } : {}),
});
const poolOf = (r: CascadeRow) => ({ line: lineName(r), bom: r.bom, mo: r.mo, item: r.item, pool: r.available, ...(r.remark ? { remark: r.remark } : {}) });
/** The most rows one list of a worklist read carries. */
export const LIST_MAX = 150;
export const capped = <T, U>(rows: readonly T[], f: (r: T) => U) => ({ rows: rows.slice(0, LIST_MAX).map(f), ...(rows.length > LIST_MAX ? { more: rows.length - LIST_MAX } : {}) });

export const getCutWorklistTool: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "get_cut_worklist",
  title: "Reading the fabrication worklist",
  description:
    "The fabrication (Cut) worklist as it stands today. `lines` is Floor → Fabrication as the page reads: every line the weekly plans ask of Fabrication by today and it has not cut — a promise is due leadDays before its delivery day; lateDays 0 is the day's plan, more is backlog (dueSince = the day its oldest promise was due) — a BOM's component over its open orders (mos), the orders' in-house quantity, what is cut, what is still to cut by today and what was recorded today, the latest first. The page stands in three tables (section): due today, the backlog, and the rest of the open orders no plan asks by today (section other — what is cut ahead of the plan is recorded there). Fabrication records there alone: the Plan Tracker only reads. Then the older planning lists: the tranches due today, the overdue ones (each under its promised delivery date) and the ones an admin postponed — each with its origISO (its original plan date, or \"\" for a part an admin scheduled out of a date-less line); the date-less lines with their open pool (pushed from the tracker, remarked this week, and the rest); the ⭐ priority lines, the ⏸ held orders and the lines an admin took off the list.",
  schema: { type: "object", properties: {}, additionalProperties: false },
  tabs: ["worklist.cut"],
  status: () => "Reading the fabrication worklist",
  async run(_i, ctx) {
    const [s, floor] = await Promise.all([getCutSheet(), getFabFloorList(ctx.todayISO)]);
    return {
      ok: true,
      text: JSON.stringify({
        today: ctx.todayISO,
        leadDays: floor.plan?.leadDays,
        lines: capped(floor.lines, (l) => ({
          bom: l.bom, item: l.item, name: l.itemLabel, description: l.description, mos: l.rows.map((r) => r.mo),
          section: l.section ?? "today", orderQty: l.received, cut: l.done, toCut: l.waiting, cutToday: l.today, dueSince: l.sinceISO, lateDays: l.ageDays,
          ...(l.urgent ? { urgent: true } : {}), ...(l.held ? { ordersOnHold: l.held } : {}),
        })),
        dueToday: capped(s.dueNow, trancheOf),
        overdue: capped(s.overdue, trancheOf),
        postponed: capped(s.postponed, trancheOf),
        pushed: capped(s.pushed, poolOf),
        remarked: capped(s.remarked, poolOf),
        notDated: capped(s.unscheduled, poolOf),
        priority: s.priority.slice(0, LIST_MAX).map((p) => ({ line: lineName(p), bom: p.bom, mo: p.mo, item: p.item, remaining: p.remaining })),
        held: s.held.map((h) => ({ mo: h.mo, bom: h.bom })),
        hidden: s.hidden.map((h) => ({ line: lineName(h), bom: h.bom, mo: h.mo, item: h.item })),
      }),
    };
  },
};

export const WORKLIST_TOOLS = [getCutWorklistTool] as const;
