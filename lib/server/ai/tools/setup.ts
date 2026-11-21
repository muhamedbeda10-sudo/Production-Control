import "server-only";
import { prisma } from "@/lib/db";
import { CAL_STAGES, getCalibration } from "@/lib/server/calibration";
import { getStdData } from "@/lib/server/standardTimes";
import { type ReadTool } from "./types";

// The plant's set-up for the assistant: the standard times (the hours a KVA
// class's tank takes at each stage, the FG codes that point at a class, the
// LV panels' hours), each stage's capacity and the calibration that rescales
// them, and the plant's settings (the shift hours,
// the two master switches). Every figure the app plans with is built on
// these, so each change waits for an approval click and says what it moves.
//
// Through each screen's own action as the person: the standard times and the
// settings are an admin's. Each
// is undone by putting the rows back exactly as they were — a row that was
// not there is removed again (lib/server/rowSnapshots.ts).

const STD_TABS = ["standard-times"] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

// ------------------------------------------------------------------ read

export const getStandardTimesTool: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "get_standard_times",
  title: "Reading the standard times",
  description:
    "The standard times as Admin → Standard times shows them: each KVA class's man-hours per tank at each stage, the hours a piece typed by hand per work centre (typedCentreHours: kva → item → centre → hours; each replaces that centre's estimate everywhere), each stage's capacity (man-hours a working day), and the calibration — per stage, the hours the roster says were worked against the hours the output earned over the recent window, the factor that would rescale the stage, and whether it is ready to apply. The FG map and the LV panels' hours are in \"StdFgMap\" and \"LvStdTime\" (query_database).",
  schema: { type: "object", properties: {}, additionalProperties: false },
  tabs: STD_TABS,
  async run() {
    const [{ stages }, tiers, capacity, fgCount, lvCount, std] = await Promise.all([
      getCalibration(),
      prisma.stdTime.findMany({ orderBy: { kva: "asc" } }),
      prisma.stageCapacity.findMany(),
      prisma.stdFgMap.count(),
      prisma.lvStdTime.count(),
      getStdData(),
    ]);
    return {
      ok: true,
      text: JSON.stringify({
        classes: tiers.map((t) => ({ kva: t.kva, cutMh: t.cutMh, weldMh: t.weldMh, shbMh: t.shbMh, paintMh: t.paintMh })),
        typedCentreHours: std.centre ?? {},
        capacityMhPerDay: Object.fromEntries(CAL_STAGES.map((d) => [d, capacity.find((c) => c.dept === d)?.mhPerDay ?? null])),
        calibration: stages.map((s) => ({
          stage: s.dept, days: s.days, actualH: round2(s.actualH), earnedH: round2(s.earnedH),
          efficiency: s.efficiency === null ? null : round2(s.efficiency), factor: s.factor === null ? null : Math.round(s.factor * 1000) / 1000, ready: s.ready, reason: s.reason,
        })),
        fgCodesMapped: fgCount,
        lvPanels: lvCount,
      }),
    };
  },
};

export const SETUP_TOOLS = [getStandardTimesTool] as const;
