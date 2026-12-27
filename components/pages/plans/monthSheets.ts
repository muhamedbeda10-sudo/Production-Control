import { LINE_NAME } from "@/lib/domain/lines";
import type { PlansOverview } from "@/lib/server/plansPage";
import { STATE } from "./roadState";

/** The page as a file: the lines, the types and the queues, a sheet each. */
export function monthSheets(plan: PlansOverview): { name: string; rows: Record<string, string | number>[] }[] {
  return [
    { name: "Month plans", rows: plan.roads.map((r) => ({ Line: LINE_NAME[r.line], "Month plan": r.month, Planned: r.planned, Made: r.done, Left: r.left, "Needs a working day": r.needs === null ? "" : Math.round(r.needs * 10) / 10, "Makes a working day": r.pace === null ? "" : Math.round(r.pace * 10) / 10, "By the month's end": r.end === null ? "" : Math.round(r.end), "Finishes at this pace": r.ends ?? "", State: STATE[r.state].word, Orders: r.plan?.changes ?? "" })) },
    { name: "By type", rows: plan.types.flatMap((t) => t.rows.map((r) => ({ Line: LINE_NAME[t.line], Type: r.kind, Orders: r.orders, Planned: r.planned, Made: r.made, Left: r.left, Late: r.late }))) },
    { name: "Queues", rows: plan.map.flatMap((m) => m.stops.filter((s) => s.state !== "with").map((s) => ({ Line: LINE_NAME[m.line], Station: s.name, "Working days to clear": s.days ?? "", "Days with papers": s.paperDays ?? "", "Of recorded days": s.ofDays ?? "", Component: s.part, "Its units waiting": s.units, "Components waiting there": s.ready, "Others, days not known": s.unknown }))) },
  ];
}
