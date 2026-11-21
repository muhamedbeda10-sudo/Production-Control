import "server-only";
import { prisma } from "@/lib/db";
import { orderHref } from "@/lib/domain/links";
import { toISODate } from "@/lib/domain/dates";
import { addDaysISO, daysBetweenISO } from "@/lib/domain/dateSlicer";
import { downtimeByCause, downtimeLabel, stopsByMachine, withCumulative } from "@/lib/domain/downtime";
import { downtimeHoursInRange, downtimeWindowWhere } from "@/lib/domain/downtimePeriods";
import { round1 as r1 } from "@/lib/domain/shifts";
import type { ReadTool } from "./types";

// The machine stops' Pareto for the assistant: the lost time over a period
// ranked by cause, the machines that lost the most, and the orders on hold —
// read off the shift log's machine stops. Read only.

const orderLinks = (mos: readonly string[]) => [...new Set(mos)].slice(0, 15).map((mo) => ({ label: mo, href: orderHref({ mo, line: "TR" }) }));

/** The machine-hours lost to stops in a window (factory days), each with its department and machine. */
async function stopsIn(fromISO: string, toISO: string, now: Date) {
  const rows = await prisma.machineDowntime.findMany({
    where: downtimeWindowWhere(fromISO, toISO),
    select: { date: true, hours: true, startTime: true, endTime: true, endsNextDay: true, isOpen: true, endDate: true, reasonCode: true, reason: true, customDept: true, customName: true, machine: { select: { dept: true, code: true } } },
  });
  return rows.map((r) => ({
    dept: r.machine?.dept ?? r.customDept ?? "",
    reasonCode: r.reasonCode,
    reason: r.reason,
    hours: downtimeHoursInRange(r, fromISO, toISO, now),
    machine: r.machine?.code ?? r.customName ?? "Unlisted",
  })).filter((r) => r.hours > 0);
}

interface ParetoInput { from?: string; to?: string; dept?: "Cut" | "Welding" | "ShotBlast" | "Painting" | "all" }

export const getDelayParetoTool: ReadTool<ParetoInput> = {
  kind: "read", name: "get_delay_pareto", title: "Ranking the causes of lost time", tabs: ["shifts"], cacheable: true,
  description:
    "The Pareto of lost time over a period (default the last 30 days; at most a year): machine stops by reason code with hours, stops, share and cumulative share — the vital few to 80% flagged — planned maintenance kept apart and outside the shares, the machines that lost most, and the orders on hold now with their reason (the order-level delays the app records). " +
    "Give dept for one department (Cut, Welding, ShotBlast, Painting). Read it for the monthly review of delay causes and where to start an improvement.",
  schema: { type: "object", additionalProperties: false, properties: {
    from: { type: "string", format: "date" }, to: { type: "string", format: "date" },
    dept: { type: "string", enum: ["Cut", "Welding", "ShotBlast", "Painting", "all"] },
  } },
  async run(i, ctx) {
    const toISO = i.to ?? ctx.todayISO;
    const fromISO = i.from ?? addDaysISO(toISO, -29);
    if (fromISO > toISO) return { ok: false, text: "from must not be after to (to is today when left out)." };
    if (daysBetweenISO(fromISO, toISO) > 366) return { ok: false, text: "At most a year at a time." };
    const dept = i.dept && i.dept !== "all" ? i.dept : null;
    const [stops, holds] = await Promise.all([
      stopsIn(fromISO, toISO, ctx.now),
      prisma.masterOrder.findMany({ where: { status: "open", holdAt: { not: null }, line: "TR" }, select: { mo: true, holdNote: true, holdAt: true }, orderBy: { holdAt: "asc" }, take: 30 }),
    ]);
    const rows = stops.filter((s) => !dept || s.dept === dept);
    const { causes, unplannedH, plannedH } = downtimeByCause(rows);
    const brief = ({ code, label, hours, stops: n }: (typeof causes)[number]) => ({ code, label, hours, stops: n });
    const unplanned = withCumulative(causes.filter((c) => !c.planned).map(brief));
    return {
      ok: true,
      text: JSON.stringify({
        scope: { fromISO, toISO, dept: dept ?? "all", line: "machine stops of every department; holds of TR orders" },
        inputs_used: { stopsRead: rows.length },
        formulas: { share: "cause hours ÷ all unplanned hours", cumShare: "running total of the shares, most hours first", vital: "the causes reaching 80% of the hours" },
        unplannedH, plannedMaintenanceH: plannedH,
        pareto: unplanned,
        planned: causes.filter((c) => c.planned).map(brief),
        topMachines: stopsByMachine(rows.map((r) => ({ machine: r.machine, dept: r.dept, hours: r.hours, reasonCode: r.reasonCode }))),
        uncodedExamples: rows.filter((r) => !r.reasonCode).slice(0, 5).map((r) => ({ machine: r.machine, reason: downtimeLabel(r.reasonCode, r.reason), hours: r1(r.hours) })),
        ordersOnHold: holds.map((h) => ({ mo: h.mo, since: h.holdAt ? toISODate(h.holdAt) : null, reason: h.holdNote })),
        assumptions: ["Hours are the stops' machine-hours inside the window (an open stop counts until now).", "Order delays other than holds have no reason code in the app yet — only machine stops and holds can be ranked."],
      }),
      links: [{ label: "Shifts — machine stops", href: "/shifts" }, ...orderLinks(holds.map((h) => h.mo))],
    };
  },
};

export const MACHINE_STOP_TOOLS = [getDelayParetoTool] as const;
