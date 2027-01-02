import "server-only";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { lineParam, PRODUCT_LINES } from "@/lib/domain/lines";
import { type Job, type ResourcePlan } from "@/lib/domain/machinePlan";
import { amountWords, crewWords, doWord } from "@/lib/domain/machineWords";
import { approveSchema, crewSchema, moveSchema, queueSchema } from "@/lib/schemas/machinePlan";
import { actorOf } from "@/lib/server/access";
import { approveDay, arrangeQueue, machineDay, machinePlan, moveJob, setCrew, takeBackDay, type MachinePlanFeed } from "@/lib/server/machinePlan";
import { FIGURE_SCREENS } from "@/lib/server/refresh";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// The plan of the machines (ADR 0153) as Plans › Machines shows and changes it: the same read and the same writes
// (lib/server/machinePlan.ts).

const APPROVAL = " It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.";
/** The jobs one read gives. */
const JOBS_READ = 200;
const HREF = "/plans?view=machines";
const MACHINE = { type: "string", maxLength: 80, description: "The machine or station, as get_machine_plan names it." } as const;
const DAY = { type: "string", format: "date", description: "YYYY-MM-DD." } as const;
const NO_DATA = "The tracking data is not loaded yet.";

const jobOut = (feed: MachinePlanFeed) => (j: Job, i: number) => ({
  turn: i + 1, work: j.work, line: j.line, bom: j.bom, mo: j.mo, component: componentName(j.component), stage: j.stage, parts: j.partNames, left: j.amount, unit: j.unit === "pcs" ? "pieces" : "units", on_the_way: j.coming,
  days: j.noSpeed ? null : Object.fromEntries(feed.plan.days.map((d, n) => [d, j.days[n]])), after: j.later, days_late: j.daysLate, due: j.due, urgent: j.urgent, by_hand: j.byHand, may_go_to: j.may.filter((m) => m !== j.resource),
});

const getPlan: ReadTool<{ machine?: string; line?: string; approved_day?: string }> = {
  kind: "read", name: "get_machine_plan", title: "Reading the plan of the machines", access: "tracker.read", line: (i) => lineParam(i.line),
  description: "What each machine and station works on for the next working days (Plans › Machines, ADR 0153): per machine how full each day is, its usual day, its crew, since when it stands still, and its jobs in their turn, each with its `work` (the id the changes take), what is left, how much on each day, and the machines it may go to. days null = its speed is not known. Without machine or line it gives the machines and their load only. approved_day = an approved day beside what its papers say was made. Transformer bending is counted with cutting; no sheet or steel is looked at.",
  schema: { type: "object", additionalProperties: false, properties: { machine: MACHINE, line: { type: "string", enum: [...PRODUCT_LINES], description: "The jobs of one line." }, approved_day: { ...DAY, description: "An approved day, to read how it went." } } },
  run: guarded(async (i) => {
    if (i.approved_day) {
      const d = await machineDay(i.approved_day);
      return json(d ?? { found: 0, note: "That day was not approved." }, [{ label: "The machines' plan", href: `${HREF}&went=${i.approved_day}` }]);
    }
    const feed = await machinePlan();
    if (!feed) return json({ found: 0, note: NO_DATA }, []);
    const line = lineParam(i.line), wanted = feed.plan.resources.filter((r) => !i.machine || r.key.toLowerCase() === i.machine.toLowerCase()), lists = !!i.machine || !!line;
    let room = JOBS_READ;
    return json({
      today: feed.today, papersTo: feed.papersTo, days: feed.plan.days, approved: feed.approved, waits_for_approval: feed.next && { day: feed.next.day, jobs: feed.next.jobs }, no_work: feed.idle, standing_still: feed.still, last_approved_day_read: feed.last, no_machine_for: feed.plan.nowhere.length,
      machines: wanted.flatMap((r) => {
        const jobs = r.jobs.filter((j) => !line || j.line === line);
        if (!jobs.length && !i.machine) return [];
        const shown = lists ? r.jobs.map(jobOut(feed)).filter((j) => !line || j.line === line).slice(0, Math.max(0, room)) : undefined;
        room -= shown?.length ?? 0;
        return [{ machine: r.key, centre: r.centre, full: r.load.map((x) => Math.round(x * 100) / 100), usual_day: r.speed, days_of_work: r.daysToClear === null ? null : Math.round(r.daysToClear * 10) / 10, crew: r.crew, stopped_since: r.stopped, in_hand_order: r.byHand, jobs_found: jobs.length, ...(shown && { jobs: shown }) }];
      }),
    }, [{ label: "The machines' plan", href: HREF }]);
  }, "read the plan of the machines"),
};

const resource = (feed: MachinePlanFeed, name: string): ResourcePlan | undefined => feed.plan.resources.find((r) => r.key.toLowerCase() === name.trim().toLowerCase());
const unknown = (feed: MachinePlanFeed, name: string) => `No machine is named ${name}: ${feed.plan.resources.filter((r) => r.jobs.length).map((r) => r.key).join(", ")}.`;
const jobWords = (j: Job) => `${doWord(j)} ${componentName(j.component)} of ${j.bom || j.mo}, ${amountWords(j.amount, j.unit)}`;

const queueCard: ActionDef<{ machine: string; first: string[] }> = {
  name: "propose_machine_queue", title: "Order a machine's jobs", access: "plans.machines", screens: FIGURE_SCREENS,
  description: `PROPOSE the turn of a machine's jobs: first = the \`work\` of the jobs to do first, in their order (get_machine_plan); what was put in order by hand before stays behind them, the rest follows the app's own order. An empty list gives the whole queue back to the app.${APPROVAL}`,
  schema: { type: "object", additionalProperties: false, required: ["machine", "first"], properties: { machine: MACHINE, first: { type: "array", maxItems: 60, items: { type: "string", maxLength: 300 }, description: "The jobs to do first, by their work." } } },
  async prepare(i) {
    const feed = await machinePlan(), r = feed && resource(feed, i.machine);
    if (!feed) return NO_DATA;
    if (!r) return unknown(feed, i.machine);
    const jobs = i.first.map((w) => r.jobs.find((j) => j.work === w)), gone = i.first.filter((_, n) => !jobs[n]);
    if (gone.length) return `Not on ${r.key} now: ${gone.join("; ")}. Read get_machine_plan again.`;
    if (!i.first.length && !r.byHand) return `${r.key} follows the app's own order already.`;
    const head = (list: readonly (Job | undefined)[]) => list.slice(0, 3).map((j) => j!.bom || j!.mo).join(", "), first = new Set(i.first);
    return {
      title: i.first.length ? `${r.key}: ${formatFigure(i.first.length)} first` : `${r.key}: back to the app's order`, summary: i.first.length ? jobs.map((j, n) => `${n + 1}. ${jobWords(j!)}`).join("\n").slice(0, 900) : `${formatFigure(r.byHand)} jobs were in your order.`,
      changes: [{ label: `${r.key}, its first jobs`, before: head(r.jobs), after: i.first.length ? head(jobs) : "the app's own order" }], risk: "low",
      snapshot: { machine: r.key, version: feed.versions[r.key] ?? 0, jobs: i.first.length ? [...jobs, ...r.jobs.filter((j) => j.byHand && !first.has(j.work))].map((j) => ({ work: j!.work, parts: j!.parts })) : [] },
    };
  },
  async execute(_i, by, snapshot) {
    const q = queueSchema.parse(snapshot);
    await arrangeQueue(q, actorOf(by));
    return `${q.machine} is in its new order, by ${by.name} through the API.`;
  },
};

const moveCard: ActionDef<{ work: string; from: string; to: string }> = {
  name: "propose_machine_move", title: "Move a job to another machine", access: "plans.machines", screens: FIGURE_SCREENS,
  description: `PROPOSE giving a job to another machine of its route (may_go_to in get_machine_plan); it stands first there.${APPROVAL}`,
  schema: { type: "object", additionalProperties: false, required: ["work", "from", "to"], properties: { work: { type: "string", maxLength: 300, description: "The job's work." }, from: MACHINE, to: MACHINE } },
  async prepare(i) {
    const feed = await machinePlan(), from = feed && resource(feed, i.from);
    if (!feed) return NO_DATA;
    if (!from) return unknown(feed, i.from);
    const j = from.jobs.find((x) => x.work === i.work);
    if (!j) return `That job is not on ${from.key} now. Read get_machine_plan again.`;
    const to = j.may.find((m) => m !== from.key && m.toLowerCase() === i.to.trim().toLowerCase()), still = feed.still.find((s) => s.machine === to);
    if (!to) return `${i.to} is not on the route of this work. It may go to: ${j.may.filter((m) => m !== from.key).join(", ") || "no other machine"}.`;
    if (still) return `${to} stands still since ${formatDayShort(still.since)}.`;
    return { title: `${j.bom || j.mo} to ${to}`, summary: `${jobWords(j)}. First on ${to}.`, changes: [{ label: `${doWord(j)} ${componentName(j.component)} of ${j.bom || j.mo}`, before: from.key, after: to }], risk: "low", snapshot: { job: { work: j.work, parts: j.parts }, from: from.key, to } };
  },
  async execute(_i, by, snapshot) {
    const m = moveSchema.parse(snapshot);
    await moveJob(m, actorOf(by));
    return `The job is first on ${m.to}, by ${by.name} through the API.`;
  },
};

const crewCard: ActionDef<{ machine: string; day?: number; night?: number }> = {
  name: "propose_machine_crew", title: "Crew of a machine", access: "plans.machines", screens: FIGURE_SCREENS,
  description: `PROPOSE how many people a machine or a station takes, by day and by night; a shift left out is emptied. The plan shows it, and no figure is counted from it.${APPROVAL}`,
  schema: { type: "object", additionalProperties: false, required: ["machine"], properties: { machine: MACHINE, day: { type: "integer", minimum: 0, maximum: 99, description: "People by day." }, night: { type: "integer", minimum: 0, maximum: 99, description: "People by night." } } },
  async prepare(i) {
    const feed = await machinePlan(), r = feed && resource(feed, i.machine), crew = { day: i.day ?? null, night: i.night ?? null };
    if (!feed) return NO_DATA;
    if (!r) return unknown(feed, i.machine);
    if (r.crew.day === crew.day && r.crew.night === crew.night) return `${r.key} has that crew already.`;
    return { title: `Crew of ${r.key}`, summary: "Shown over the machine in the plan.", changes: [{ label: r.key, before: crewWords(r.crew) || "not set", after: crewWords(crew) || "not set" }], risk: "low", snapshot: { machine: r.key, ...crew } };
  },
  async execute(_i, by, snapshot) {
    const c = crewSchema.parse(snapshot);
    await setCrew(c, actorOf(by));
    return `The crew of ${c.machine} is kept, by ${by.name} through the API.`;
  },
};

const dayCard: ActionDef<{ day: string; as: "approve" | "take_back" }> = {
  name: "propose_machine_day", title: "Approve a day of the machines", access: "plans.machines", screens: FIGURE_SCREENS,
  description: `PROPOSE approving the next day of the machines' plan as it stands, or taking an approval back while none of its papers are in. An approved day does not move by itself; the days are approved in their order.${APPROVAL}`,
  schema: { type: "object", additionalProperties: false, required: ["day", "as"], properties: { day: DAY, as: { type: "string", enum: ["approve", "take_back"], description: "What to do with the day." } } },
  async prepare(i) {
    const feed = await machinePlan(), day = formatDayShort(i.day);
    if (!feed) return NO_DATA;
    if (i.as === "take_back") {
      const a = feed.approved.find((x) => x.day === i.day);
      if (!a) return `${day} is not approved, or its papers are in.`;
      return { title: `Take back ${day}`, summary: `${a.by ? `${a.by} approved it. ` : ""}The day is planned again from what is left now.`, changes: [{ label: day, before: "approved", after: "proposed" }], risk: "low", snapshot: { day: i.day, stamp: "" } };
    }
    if (!feed.next || feed.next.day !== i.day) return feed.next ? `${formatDayShort(feed.next.day)} is the day that waits for its approval.` : "Every day of the plan is approved.";
    const still = feed.still.map((s) => s.machine);
    return { title: `Approve ${day}`, summary: `${formatFigure(feed.next.jobs)} jobs stay as they stand now.${still.length ? ` Standing still: ${still.join(", ")}.` : ""}`, changes: [{ label: day, before: "proposed", after: "approved" }], risk: "low", snapshot: { day: i.day, stamp: feed.next.stamp } };
  },
  async execute(i, by, snapshot) {
    if (i.as === "take_back") { await takeBackDay(i.day); return `${formatDayShort(i.day)} is planned again, by ${by.name} through the API.`; }
    const r = await approveDay(approveSchema.parse(snapshot), actorOf(by));
    return `${formatDayShort(i.day)} is approved: ${formatFigure(r.jobs)} jobs on ${formatFigure(r.machines)} machines, by ${by.name} through the API.`;
  },
};

export const MACHINE_PLAN_TOOLS = [getPlan, proposeTool(queueCard), proposeTool(moveCard), proposeTool(crewCard), proposeTool(dayCard)] as const;
