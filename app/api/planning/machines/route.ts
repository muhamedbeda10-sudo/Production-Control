import { prisma } from "@/lib/db";
import { planningKeyOk } from "@/lib/server/planningKey";
import { parsePlantLines } from "@/lib/domain/plant";
import { machineHoursPerDay } from "@/lib/domain/capacity";

// The plant's machines as the planner reads them (Plant setup is the one
// list): each machine with a plan code — the key the plan puts work on it
// by — its name, where it stands, the thicknesses it cuts, its cutting speed setting (%, null = 100; #493) and the
// lines it works for, and its capacity: its hours a day (machineHoursPerDay: the row's alike machines, 0 when stopped, as the Capacity tab counts them) and its
// rate as the plant states it (ADR 0043: Plant setup is the one capacity source). Behind the planner's key
// (lib/server/planningKey.ts).

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!planningKeyOk(request.headers.get("x-planning-key"))) return Response.json({ error: "Not allowed." }, { status: 401 });
  const machines = await prisma.machine.findMany({
    where: { planCode: { not: null } },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    include: { workCenter: { select: { code: true, name: true, site: { select: { code: true, name: true } } } } },
  });
  return Response.json(
    machines.map((m) => ({
      planCode: m.planCode, code: m.code, name: m.name, dept: m.dept, center: m.center,
      thkMinMm: m.thkMinMm, thkMaxMm: m.thkMaxMm, cutSpeedPct: m.cutSpeedPct, handlingMinPerSheet: m.handlingMinPerSheet, lines: parsePlantLines(m.productLines), active: m.active,
      workCenter: m.workCenter ? { code: m.workCenter.code, name: m.workCenter.name } : null,
      site: m.workCenter?.site ? { code: m.workCenter.site.code, name: m.workCenter.site.name } : null,
      hoursPerDay: machineHoursPerDay(m), rate: m.rate, rateUnit: m.rateUnit, rateSource: m.rateSource, rateConfidence: m.rateConfidence,
    })),
    { headers: { "Cache-Control": "no-store" } },
  );
}
