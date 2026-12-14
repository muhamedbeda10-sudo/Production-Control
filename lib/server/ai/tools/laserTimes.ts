import "server-only";
import { formatFigure } from "@/lib/domain/format";
import { MIN_DAYS } from "@/lib/domain/laserTimes";
import { round1 as r1 } from "@/lib/domain/shifts";
import { laserTimes, saveLaserFigures, type LaserTimes } from "@/lib/server/laserTimes";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// How long the lasers really take (#526, ADR 0068): the cutting papers set against the hours each laser worked, and the
// Plant setup figures the planner's time rule needs (speed setting, handling per sheet). Read here; the figures go into
// Plant setup only on an approved card, and only the figures the papers gave (never one the model makes up).

const DATE = { type: "string", format: "date" } as const;
interface Period { from?: string; to?: string }
const PERIOD = { from: { ...DATE, description: "First day (default: 60 days before `to`)." }, to: { ...DATE, description: "Last day (default: today)." } };

const pct = (v: number | null) => (v === null ? "none (100 %)" : `${formatFigure(v, 1)} %`);
const min = (v: number | null) => (v === null ? "none" : `${formatFigure(v, 1)} min a sheet`);

const laserOf = (l: LaserTimes) => ({
  laser: l.code, machine: `${l.machine.name} (${l.machine.code})`, plantSetup: { speedPct: l.now.speedPct, handlingMin: l.now.handlingMin },
  days: l.fit.days, usedDays: l.fit.used, leftOut: l.fit.left,
  handlingAtTheSetting: l.fit.handling && { min: r1(l.fit.handling.min), se: r1(l.fit.handling.se), dayLow: r1(l.fit.handling.low), dayHigh: r1(l.fit.handling.high) },
  bothFitted: l.fit.both && { speedPct: r1(l.fit.both.speedPct), seSpeedPct: r1(l.fit.both.seSpeedPct), handlingMin: r1(l.fit.both.handlingMin), seHandlingMin: r1(l.fit.both.seHandlingMin) },
  propose: l.fit.propose, why: l.fit.why,
  use: l.use && { days: l.use.days, workMin: l.use.workMin, stopMin: r1(l.use.stopMin), busyMin: r1(l.use.busyMin), availabilityPct: r1(l.use.availability * 100), utilisationPct: r1(l.use.utilisation * 100) },
  perDay: l.days.map((d) => ({ day: d.day, shifts: d.shifts, workMin: d.workMin, stopMin: r1(d.stopMin), cutMinAt100: r1(d.cutMin), pierceMin: r1(d.pierceMin), sheets: r1(d.sheets), rows: d.rows, untimed: d.untimed, noAttendance: d.noAttendance })),
});

const getLaserTimes: ReadTool<Period> = {
  kind: "read", cacheable: true, name: "get_laser_times", title: "Reading how long the lasers really take",
  access: "laserTimes.read",
  description:
    "How long the lasers really take (#526): each TR laser's cutting papers, day by day, timed by the planner's one rule (cut length at the laser parameters' speed, pierces; the pieces' 1220 x 2440 sheets at the learned nest utilization) against the minutes it worked (its shifts in Plant setup, with the overtime when the lasers' attendance paper has overtime, less its stops). From them: the handling minutes per sheet with the speed setting held at Plant setup's (handlingAtTheSetting, its standard error and the days' own low / high), both fitted together where the days allow (bothFitted), and `propose` = the figures to put in Plant setup, or null with `why`. `use` = the laser's availability (worked minutes less stops, over worked minutes) and utilisation (minutes busy cutting, piercing and handling at Plant setup's figures, over the minutes up) on the usable days. " +
    `A day is left out when a shift has no attendance paper, more than 10 % of its paper rows could not be timed (no library part / parts map name), or it made nothing timed (leftOut says which). A proposal needs ${MIN_DAYS} usable days and figures that agree. ` +
    "It rests on: the papers' pieces (a paper written for pieces cut the day before moves time between days), the shift hours in Plant setup, the stops on Shifts; idle time with no stop recorded reads as handling. Say so with the figures. To put a proposal in Plant setup: propose_laser_times. Transformers only (the LV / MB lasers have no laser parameters yet).",
  schema: { type: "object", additionalProperties: false, properties: PERIOD },
  run: guarded(async (i, ctx) => {
    const v = await laserTimes(i, ctx.signal);
    if (typeof v === "string") return { ok: false, text: v };
    return json({ from: v.from, to: v.to, lasers: v.lasers.map(laserOf), readFromANeighbourRow: v.estimated, lines: "TR only" }, [{ label: "Plant setup", href: "/admin/plant" }]);
  }, "read the lasers' times"),
};

interface ProposeIn extends Period { laser: string }

const proposeLaserTimes: ActionDef<ProposeIn> = {
  name: "propose_laser_times", title: "Put a laser's real times in Plant setup", access: "plant.lasers", line: () => "TR", screens: ["/admin/plant", "/planning"],
  description:
    "PROPOSE putting what the papers say of one laser (get_laser_times `propose`, over the same period) into Plant setup: its cutting speed setting and its handling minutes per 1220 x 2440 sheet, which the planner's time rule reads for every plan after. The figures are the papers' own, worked out again here: none is typed by the assistant; a laser with no proposal is refused with the reason. It changes nothing by itself: it shows the person an approval card with each figure before → after and what it rests on; saved only when they tap Approve, as them, while the machine stays as it was read.",
  schema: { type: "object", additionalProperties: false, required: ["laser"], properties: { laser: { type: "string", description: "The laser's plan code (BOD1, BOD2), as get_laser_times names it." }, ...PERIOD } },
  async prepare(i, ctx) {
    const v = await laserTimes(i, ctx.signal);
    if (typeof v === "string") return v;
    const l = v.lasers.find((x) => x.code.toLowerCase() === i.laser.trim().toLowerCase());
    if (!l) return `${i.laser} is not a laser of Plant setup with laser parameters: ${v.lasers.map((x) => x.code).join(", ")}.`;
    const to = l.fit.propose;
    if (!to) return `Nothing to propose for ${l.code}: ${l.fit.why}`;
    const h = l.fit.handling!;
    return {
      title: `Put ${l.machine.name}'s real times in Plant setup`,
      summary: `From ${l.fit.used} of ${l.fit.days} days of cutting papers (${v.from} to ${v.to}) set against the hours ${l.code} worked: ${l.fit.why} Handling at the setting: ${r1(h.min)} ± ${r1(h.se)} min a sheet (the days ${r1(h.low)} to ${r1(h.high)}). The planner times every plan after with them; saved in Plant setup by the person through the assistant.`,
      changes: [
        ...(to.speedPct !== l.now.speedPct ? [{ label: "Cutting speed (%)", before: pct(l.now.speedPct), after: pct(to.speedPct) }] : []),
        { label: "Handling (min / sheet)", before: min(l.now.handlingMin), after: min(to.handlingMin) },
      ],
      risk: "low",
      snapshot: { id: l.machine.id, updatedAt: l.machine.updatedAt, to },
    };
  },
  async execute(_i, by, snapshot) {
    const to = snapshot.to as LaserTimes["now"];
    await saveLaserFigures(snapshot.id as number, to, snapshot.updatedAt as string);
    return `Plant setup: cutting speed ${pct(to.speedPct)}, handling ${min(to.handlingMin)}, by ${by.name} through the assistant.`;
  },
};

export const LASER_TIME_TOOLS = [getLaserTimes, proposeTool(proposeLaserTimes)] as const;
